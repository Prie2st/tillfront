//! # Capital vault
//!
//! Lenders (LPs) deposit stablecoins and receive vault shares. Merchants whose
//! Till shows enough sales history can take a cash advance. The advance plus
//! a flat fee is repaid automatically: each Till sends `repay_bps` of every
//! incoming payment here until the advance is cleared.
//!
//! ## LP accounting
//! `total_assets = cash held + outstanding principal of open advances`.
//! Each repayment is split pro-rata into principal and fee: the principal part
//! turns receivable back into cash (share price unchanged), the fee part is
//! new cash (share price goes up). A written-off advance removes its unpaid
//! principal from `total_assets`, so LPs bear the loss.
//!
//! Withdrawals are limited to cash actually in the vault.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env,
};
use tillfront_interfaces::{TillClient, BPS};

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_THRESHOLD: u32 = INSTANCE_BUMP - DAY_IN_LEDGERS;
const PERSISTENT_BUMP: u32 = 120 * DAY_IN_LEDGERS;
const PERSISTENT_THRESHOLD: u32 = PERSISTENT_BUMP - 7 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum CapitalError {
    InvalidAmount = 1,
    InvalidConfig = 2,
    NotRegistered = 3,
    AlreadyRegistered = 4,
    AdvanceOpen = 5,
    NoAdvance = 6,
    OverLimit = 7,
    InsufficientLiquidity = 8,
    InsufficientShares = 9,
    Blocked = 10,
    Overpayment = 11,
    FactoryNotSet = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Flat fee charged on an advance, in bps of the principal.
    pub fee_bps: u32,
    /// Share of each incoming till payment that goes to repayment, in bps.
    pub repay_bps: u32,
    /// Advance limit as a share of sales over `window_periods`, in bps.
    pub limit_bps: u32,
    /// Number of sales periods (including the current one) used for underwriting.
    pub window_periods: u32,
    /// Minimum number of periods with sales inside the window to qualify.
    pub min_active_periods: u32,
    /// Absolute cap on a single advance.
    pub max_advance: i128,
}

/// An open advance.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Advance {
    pub principal: i128,
    pub fee: i128,
    pub repaid: i128,
    pub started_at: u64,
}

/// Per-till record kept by the vault.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TillRecord {
    /// Advances repaid in full.
    pub completed: u32,
    /// Set when an advance was written off; blocks new advances.
    pub blocked: bool,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Token,
    Factory,
    Config,
    TotalShares,
    Receivable,
    Shares(Address),
    Till(Address),
    Advance(Address),
}

#[contractevent(topics = ["deposit"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub lp: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent(topics = ["withdraw"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrew {
    #[topic]
    pub lp: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent(topics = ["advance"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdvanceIssued {
    #[topic]
    pub till: Address,
    pub merchant: Address,
    pub principal: i128,
    pub fee: i128,
}

#[contractevent(topics = ["repayment"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Repayment {
    #[topic]
    pub till: Address,
    pub amount: i128,
    pub remaining: i128,
}

#[contractevent(topics = ["repaid_in_full"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RepaidInFull {
    #[topic]
    pub till: Address,
    pub principal: i128,
    pub fee: i128,
}

#[contractevent(topics = ["written_off"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WrittenOff {
    #[topic]
    pub till: Address,
    pub principal_lost: i128,
}

#[contract]
pub struct Capital;

#[contractimpl]
impl Capital {
    pub fn __constructor(env: Env, admin: Address, token: Address, config: Config) {
        validate_config(&env, &config);
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Config, &config);
        s.set(&DataKey::TotalShares, &0_i128);
        s.set(&DataKey::Receivable, &0_i128);
        bump_instance(&env);
    }

    // ------------------------------------------------------------------ admin

    /// One-time link to the Factory that deploys tills.
    pub fn set_factory(env: Env, factory: Address) {
        admin(&env).require_auth();
        bump_instance(&env);
        env.storage().instance().set(&DataKey::Factory, &factory);
    }

    pub fn set_config(env: Env, config: Config) {
        admin(&env).require_auth();
        validate_config(&env, &config);
        bump_instance(&env);
        env.storage().instance().set(&DataKey::Config, &config);
    }

    /// Writes off a till's open advance (e.g. after it stopped selling). The
    /// unpaid principal becomes a loss for LPs and the till is blocked from
    /// new advances.
    pub fn write_off(env: Env, till: Address) {
        admin(&env).require_auth();
        bump_instance(&env);
        let adv = get_advance(&env, &till)
            .unwrap_or_else(|| panic_with_error!(&env, CapitalError::NoAdvance));
        let lost = adv.principal - principal_repaid(&adv);
        set_receivable(&env, receivable(&env) - lost);
        env.storage().persistent().remove(&DataKey::Advance(till.clone()));
        let mut rec = till_record(&env, &till);
        rec.blocked = true;
        set_till_record(&env, &till, &rec);
        WrittenOff {
            till,
            principal_lost: lost,
        }
        .publish(&env);
    }

    // --------------------------------------------------------------------- LPs

    /// LP deposits `amount` of the vault token and receives shares.
    pub fn deposit(env: Env, lp: Address, amount: i128) -> i128 {
        lp.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, CapitalError::InvalidAmount);
        }
        bump_instance(&env);
        let total_shares = total_shares(&env);
        let assets = Self::total_assets(env.clone());
        let shares = if total_shares == 0 || assets == 0 {
            amount
        } else {
            amount * total_shares / assets
        };
        if shares <= 0 {
            panic_with_error!(&env, CapitalError::InvalidAmount);
        }
        token_client(&env).transfer(&lp, &env.current_contract_address(), &amount);
        set_shares(&env, &lp, shares_of(&env, &lp) + shares);
        env.storage()
            .instance()
            .set(&DataKey::TotalShares, &(total_shares + shares));
        Deposited { lp, amount, shares }.publish(&env);
        shares
    }

    /// LP burns `shares` and receives their value in tokens (cash only).
    pub fn withdraw(env: Env, lp: Address, shares: i128) -> i128 {
        lp.require_auth();
        if shares <= 0 {
            panic_with_error!(&env, CapitalError::InvalidAmount);
        }
        bump_instance(&env);
        let owned = shares_of(&env, &lp);
        if owned < shares {
            panic_with_error!(&env, CapitalError::InsufficientShares);
        }
        let total_shares = total_shares(&env);
        let amount = shares * Self::total_assets(env.clone()) / total_shares;
        if amount > cash(&env) {
            panic_with_error!(&env, CapitalError::InsufficientLiquidity);
        }
        set_shares(&env, &lp, owned - shares);
        env.storage()
            .instance()
            .set(&DataKey::TotalShares, &(total_shares - shares));
        token_client(&env).transfer(&env.current_contract_address(), &lp, &amount);
        Withdrew { lp, amount, shares }.publish(&env);
        amount
    }

    // --------------------------------------------------------------- merchants

    /// Called by the Factory for every till it deploys.
    pub fn register_till(env: Env, till: Address) {
        let factory: Address = env
            .storage()
            .instance()
            .get(&DataKey::Factory)
            .unwrap_or_else(|| panic_with_error!(&env, CapitalError::FactoryNotSet));
        factory.require_auth();
        bump_instance(&env);
        if env.storage().persistent().has(&DataKey::Till(till.clone())) {
            panic_with_error!(&env, CapitalError::AlreadyRegistered);
        }
        set_till_record(
            &env,
            &till,
            &TillRecord {
                completed: 0,
                blocked: false,
            },
        );
    }

    /// How much `till` can draw right now (0 if not eligible).
    pub fn limit(env: Env, till: Address) -> i128 {
        if !is_registered(&env, &till) {
            return 0;
        }
        let rec = till_record(&env, &till);
        if rec.blocked || get_advance(&env, &till).is_some() {
            return 0;
        }
        let cfg = config(&env);
        let stats = TillClient::new(&env, &till).sales_stats(&cfg.window_periods);
        if stats.active_periods < cfg.min_active_periods {
            return 0;
        }
        let mut limit = stats.total * cfg.limit_bps as i128 / BPS;
        if limit > cfg.max_advance {
            limit = cfg.max_advance;
        }
        let cash = cash(&env);
        if limit > cash {
            limit = cash;
        }
        limit
    }

    /// The merchant who owns `till` draws an advance of `amount`. Paid to the
    /// merchant's own address (not to the till, so it isn't counted as a sale).
    pub fn request_advance(env: Env, till: Address, amount: i128) -> Advance {
        let merchant = TillClient::new(&env, &till).merchant();
        merchant.require_auth();
        bump_instance(&env);
        if !is_registered(&env, &till) {
            panic_with_error!(&env, CapitalError::NotRegistered);
        }
        let rec = till_record(&env, &till);
        if rec.blocked {
            panic_with_error!(&env, CapitalError::Blocked);
        }
        if get_advance(&env, &till).is_some() {
            panic_with_error!(&env, CapitalError::AdvanceOpen);
        }
        if amount <= 0 {
            panic_with_error!(&env, CapitalError::InvalidAmount);
        }
        if amount > Self::limit(env.clone(), till.clone()) {
            panic_with_error!(&env, CapitalError::OverLimit);
        }

        let cfg = config(&env);
        let fee = amount * cfg.fee_bps as i128 / BPS;
        let adv = Advance {
            principal: amount,
            fee,
            repaid: 0,
            started_at: env.ledger().timestamp(),
        };
        set_advance(&env, &till, &adv);
        set_receivable(&env, receivable(&env) + amount);
        token_client(&env).transfer(&env.current_contract_address(), &merchant, &amount);
        AdvanceIssued {
            till,
            merchant,
            principal: amount,
            fee,
        }
        .publish(&env);
        adv
    }

    /// Remaining amount `till` owes (principal + fee - repaid), 0 if none.
    pub fn owed(env: Env, till: Address) -> i128 {
        match get_advance(&env, &till) {
            Some(a) => a.principal + a.fee - a.repaid,
            None => 0,
        }
    }

    pub fn repay_bps(env: Env) -> u32 {
        config(&env).repay_bps
    }

    /// Called by a registered till right after it transferred `amount` here.
    pub fn record_repayment(env: Env, till: Address, amount: i128) {
        till.require_auth();
        if !is_registered(&env, &till) {
            panic_with_error!(&env, CapitalError::NotRegistered);
        }
        apply_repayment(&env, &till, amount);
    }

    /// Anyone (usually the merchant) can pay down an advance directly.
    pub fn repay(env: Env, from: Address, till: Address, amount: i128) {
        from.require_auth();
        if !is_registered(&env, &till) {
            panic_with_error!(&env, CapitalError::NotRegistered);
        }
        if amount > Self::owed(env.clone(), till.clone()) {
            panic_with_error!(&env, CapitalError::Overpayment);
        }
        token_client(&env).transfer(&from, &env.current_contract_address(), &amount);
        apply_repayment(&env, &till, amount);
    }

    // ------------------------------------------------------------------ views

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn admin(env: Env) -> Address {
        admin(&env)
    }

    pub fn factory(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Factory)
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    /// Cash in the vault + outstanding principal of open advances.
    pub fn total_assets(env: Env) -> i128 {
        cash(&env) + receivable(&env)
    }

    pub fn cash(env: Env) -> i128 {
        cash(&env)
    }

    /// Outstanding principal across all open advances.
    pub fn receivable(env: Env) -> i128 {
        receivable(&env)
    }

    pub fn total_shares(env: Env) -> i128 {
        total_shares(&env)
    }

    pub fn shares(env: Env, lp: Address) -> i128 {
        shares_of(&env, &lp)
    }

    /// Token value of `lp`'s shares at the current share price.
    pub fn value_of(env: Env, lp: Address) -> i128 {
        let total = total_shares(&env);
        if total == 0 {
            return 0;
        }
        shares_of(&env, &lp) * Self::total_assets(env.clone()) / total
    }

    pub fn advance(env: Env, till: Address) -> Option<Advance> {
        get_advance(&env, &till)
    }

    pub fn till_record(env: Env, till: Address) -> Option<TillRecord> {
        env.storage().persistent().get(&DataKey::Till(till))
    }
}

// -------------------------------------------------------------------- helpers

fn validate_config(env: &Env, c: &Config) {
    let ok = c.fee_bps <= 5_000
        && c.repay_bps > 0
        && c.repay_bps <= BPS as u32
        && c.limit_bps <= BPS as u32
        && c.window_periods > 0
        && c.window_periods <= 52
        && c.min_active_periods <= c.window_periods
        && c.max_advance > 0;
    if !ok {
        panic_with_error!(env, CapitalError::InvalidConfig);
    }
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_THRESHOLD, INSTANCE_BUMP);
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);
}

fn admin(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Admin).unwrap()
}

fn config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn token_client(env: &Env) -> token::Client<'_> {
    let token: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    token::Client::new(env, &token)
}

fn cash(env: &Env) -> i128 {
    token_client(env).balance(&env.current_contract_address())
}

fn receivable(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::Receivable)
        .unwrap_or(0)
}

fn set_receivable(env: &Env, v: i128) {
    env.storage().instance().set(&DataKey::Receivable, &v);
}

fn total_shares(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::TotalShares)
        .unwrap_or(0)
}

fn shares_of(env: &Env, lp: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::Shares(lp.clone()))
        .unwrap_or(0)
}

fn set_shares(env: &Env, lp: &Address, shares: i128) {
    let key = DataKey::Shares(lp.clone());
    env.storage().persistent().set(&key, &shares);
    bump_persistent(env, &key);
}

fn is_registered(env: &Env, till: &Address) -> bool {
    env.storage()
        .persistent()
        .has(&DataKey::Till(till.clone()))
}

fn till_record(env: &Env, till: &Address) -> TillRecord {
    env.storage()
        .persistent()
        .get(&DataKey::Till(till.clone()))
        .unwrap_or_else(|| panic_with_error!(env, CapitalError::NotRegistered))
}

fn set_till_record(env: &Env, till: &Address, rec: &TillRecord) {
    let key = DataKey::Till(till.clone());
    env.storage().persistent().set(&key, rec);
    bump_persistent(env, &key);
}

fn get_advance(env: &Env, till: &Address) -> Option<Advance> {
    env.storage()
        .persistent()
        .get(&DataKey::Advance(till.clone()))
}

fn set_advance(env: &Env, till: &Address, adv: &Advance) {
    let key = DataKey::Advance(till.clone());
    env.storage().persistent().set(&key, adv);
    bump_persistent(env, &key);
}

/// Principal portion of what has been repaid so far (pro-rata, rounded down).
fn principal_repaid(adv: &Advance) -> i128 {
    let total = adv.principal + adv.fee;
    if total == 0 {
        return 0;
    }
    adv.repaid * adv.principal / total
}

fn apply_repayment(env: &Env, till: &Address, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, CapitalError::InvalidAmount);
    }
    bump_instance(env);
    let mut adv =
        get_advance(env, till).unwrap_or_else(|| panic_with_error!(env, CapitalError::NoAdvance));
    let owed = adv.principal + adv.fee - adv.repaid;
    if amount > owed {
        panic_with_error!(env, CapitalError::Overpayment);
    }
    let principal_before = principal_repaid(&adv);
    adv.repaid += amount;
    let remaining = owed - amount;

    if remaining == 0 {
        // All principal is back: clear whatever pro-rata rounding left over.
        set_receivable(env, receivable(env) - (adv.principal - principal_before));
        env.storage()
            .persistent()
            .remove(&DataKey::Advance(till.clone()));
        let mut rec = till_record(env, till);
        rec.completed += 1;
        set_till_record(env, till, &rec);
        RepaidInFull {
            till: till.clone(),
            principal: adv.principal,
            fee: adv.fee,
        }
        .publish(env);
    } else {
        let principal_after = principal_repaid(&adv);
        set_receivable(env, receivable(env) - (principal_after - principal_before));
        set_advance(env, till, &adv);
    }
    Repayment {
        till: till.clone(),
        amount,
        remaining,
    }
    .publish(env);
}
