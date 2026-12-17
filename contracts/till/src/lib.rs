//! # Till
//!
//! One Till contract is deployed per merchant (by the Factory). It:
//!
//! * accepts checkout payments through [`Till::pay`] / [`Till::pay_tip`]
//!   (order id, amount and tip recorded on-chain), and lets the merchant
//!   refund them ([`Till::refund`]),
//! * accounts for plain token transfers sent straight to the till, including
//!   transfers to per-order muxed addresses (Protocol 30), through [`Till::sync`],
//! * sends a fixed share of **every** incoming payment to the Capital vault
//!   while the merchant has an open cash advance,
//! * keeps a per-period sales history the Capital vault uses for underwriting,
//! * moves idle balance into a Blend lending pool to earn yield, and back out
//!   on withdrawal.
//!
//! Money accounting: `idle` is the token balance the till has already
//! accounted for. Anything above it (`balance - idle`) is new money that has
//! not been split yet; [`Till::sync`] processes it. Every path that moves money
//! out of the till calls `sync` first, so un-split money can never leave
//! without the repayment share being taken.
#![no_std]

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    vec, Address, Env, IntoVal, String, Symbol,
};
use tillfront_interfaces::{
    blend::{BlendPoolClient, Request, RATE_SCALAR, REQUEST_SUPPLY, REQUEST_WITHDRAW},
    CapitalClient, SalesStats, BPS,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_THRESHOLD: u32 = INSTANCE_BUMP - DAY_IN_LEDGERS;
const PERSISTENT_BUMP: u32 = 120 * DAY_IN_LEDGERS;
const PERSISTENT_THRESHOLD: u32 = PERSISTENT_BUMP - 7 * DAY_IN_LEDGERS;
/// Upper bound on the underwriting window to keep `sales_stats` cheap.
const MAX_WINDOW: u32 = 52;
/// Bumped when the till's interface changes, so apps can tell versions apart.
const VERSION: u32 = 2;
const MAX_NAME_LEN: u32 = 64;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TillError {
    InvalidAmount = 1,
    OrderAlreadyPaid = 2,
    InsufficientFunds = 3,
    NoYieldPool = 4,
    InvalidWindow = 5,
    InvalidConfig = 6,
    OrderNotFound = 7,
    OverRefund = 8,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Merchant,
    Token,
    Capital,
    Pool,
    PeriodSecs,
    Idle,
    KeepIdle,
    Sales(u64),
    Order(u64),
    Name,
}

/// A paid order, recorded by [`Till::pay`].
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub payer: Address,
    /// Price of the order, excluding the tip.
    pub amount: i128,
    pub tip: i128,
    /// Part of `amount + tip` that went to repaying the merchant's advance.
    pub repaid: i128,
    /// Total refunded so far (at most `amount + tip`).
    pub refunded: i128,
    pub timestamp: u64,
}

#[contractevent(topics = ["paid"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub order_id: u64,
    pub payer: Address,
    pub amount: i128,
    pub tip: i128,
    pub repaid: i128,
}

#[contractevent(topics = ["refunded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub order_id: u64,
    pub to: Address,
    pub amount: i128,
}

#[contractevent(topics = ["received"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Received {
    pub amount: i128,
    pub repaid: i128,
}

#[contractevent(topics = ["withdrawn"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent(topics = ["invested"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invested {
    pub amount: i128,
}

#[contractevent(topics = ["divested"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Divested {
    pub amount: i128,
}

#[contract]
pub struct Till;

#[contractimpl]
impl Till {
    /// `pool` is the Blend pool used for yield (or `None` to keep everything idle).
    /// `period_secs` is the length of one sales period used for underwriting
    /// (one week in production; the demo deployment uses a shorter period).
    pub fn __constructor(
        env: Env,
        merchant: Address,
        token: Address,
        capital: Address,
        pool: Option<Address>,
        period_secs: u64,
    ) {
        if period_secs == 0 {
            panic_with_error!(&env, TillError::InvalidConfig);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Merchant, &merchant);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Capital, &capital);
        if let Some(pool) = pool {
            s.set(&DataKey::Pool, &pool);
        }
        s.set(&DataKey::PeriodSecs, &period_secs);
        s.set(&DataKey::Idle, &0_i128);
        s.set(&DataKey::KeepIdle, &0_i128);
        bump_instance(&env);
    }

    // ---------------------------------------------------------------- payments

    /// Checkout: `payer` pays `amount` for `order_id`. Returns the part of the
    /// payment that went to repaying the merchant's advance.
    pub fn pay(env: Env, payer: Address, order_id: u64, amount: i128) -> i128 {
        Self::pay_tip(env, payer, order_id, amount, 0)
    }

    /// Checkout with a tip: `payer` pays `amount + tip` for `order_id`. The
    /// tip is recorded separately but is income like the rest, so the advance
    /// repayment share applies to the whole payment.
    pub fn pay_tip(env: Env, payer: Address, order_id: u64, amount: i128, tip: i128) -> i128 {
        payer.require_auth();
        if amount <= 0 || tip < 0 {
            panic_with_error!(&env, TillError::InvalidAmount);
        }
        let key = DataKey::Order(order_id);
        if env.storage().persistent().has(&key) {
            panic_with_error!(&env, TillError::OrderAlreadyPaid);
        }
        bump_instance(&env);

        // Account for anything that arrived outside `pay` first, so this
        // payment is split on its own.
        Self::sync(env.clone());

        let total = amount + tip;
        let this = env.current_contract_address();
        token_client(&env).transfer(&payer, &this, &total);
        let repaid = process_inflow(&env, total);

        let order = Order {
            payer: payer.clone(),
            amount,
            tip,
            repaid,
            refunded: 0,
            timestamp: env.ledger().timestamp(),
        };
        env.storage().persistent().set(&key, &order);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);

        Paid {
            order_id,
            payer,
            amount,
            tip,
            repaid,
        }
        .publish(&env);
        repaid
    }

    /// Merchant refunds `amount` of order `order_id` to the customer who paid
    /// it (partial refunds allowed, up to what was paid). The refund comes out
    /// of the merchant's balance (pulled from the yield pool if needed) and is
    /// taken off that period's sales, so refunded sales don't count towards an
    /// advance. Advance repayment already made from the order stays repaid.
    pub fn refund(env: Env, order_id: u64, amount: i128) {
        merchant(&env).require_auth();
        if amount <= 0 {
            panic_with_error!(&env, TillError::InvalidAmount);
        }
        let key = DataKey::Order(order_id);
        let mut order: Order = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, TillError::OrderNotFound));
        if order.refunded + amount > order.amount + order.tip {
            panic_with_error!(&env, TillError::OverRefund);
        }
        Self::sync(env.clone());
        take_out(&env, amount);
        token_client(&env).transfer(&env.current_contract_address(), &order.payer, &amount);

        let period = order.timestamp / period_secs(&env);
        let skey = DataKey::Sales(period);
        let sales: i128 = env.storage().persistent().get(&skey).unwrap_or(0);
        if sales > 0 {
            let left = if amount < sales { sales - amount } else { 0 };
            env.storage().persistent().set(&skey, &left);
        }

        order.refunded += amount;
        env.storage().persistent().set(&key, &order);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);
        Refunded {
            order_id,
            to: order.payer,
            amount,
        }
        .publish(&env);
    }

    /// Accounts for tokens sent straight to the till (wallet transfers,
    /// transfers to per-order muxed addresses). Anyone may call it. Returns
    /// the newly accounted amount.
    pub fn sync(env: Env) -> i128 {
        bump_instance(&env);
        let balance = token_client(&env).balance(&env.current_contract_address());
        let idle = get_idle(&env);
        let new_money = balance - idle;
        if new_money <= 0 {
            return 0;
        }
        let repaid = process_inflow(&env, new_money);
        Received {
            amount: new_money,
            repaid,
        }
        .publish(&env);
        new_money
    }

    // --------------------------------------------------------------- merchant

    /// Merchant withdraws `amount` to `to`, pulling from the yield pool if needed.
    pub fn withdraw(env: Env, to: Address, amount: i128) {
        merchant(&env).require_auth();
        if amount <= 0 {
            panic_with_error!(&env, TillError::InvalidAmount);
        }
        Self::sync(env.clone());
        take_out(&env, amount);
        token_client(&env).transfer(&env.current_contract_address(), &to, &amount);
        Withdrawn { to, amount }.publish(&env);
    }

    /// Merchant sets the shop name shown on payment pages and receipts.
    pub fn set_name(env: Env, name: String) {
        merchant(&env).require_auth();
        if name.len() > MAX_NAME_LEN {
            panic_with_error!(&env, TillError::InvalidConfig);
        }
        bump_instance(&env);
        env.storage().instance().set(&DataKey::Name, &name);
    }

    /// Merchant sets how much to keep liquid in the till; the rest of the idle
    /// balance is moved into the yield pool by [`Till::rebalance`].
    pub fn set_keep_idle(env: Env, keep_idle: i128) {
        merchant(&env).require_auth();
        if keep_idle < 0 {
            panic_with_error!(&env, TillError::InvalidAmount);
        }
        bump_instance(&env);
        env.storage().instance().set(&DataKey::KeepIdle, &keep_idle);
    }

    /// Moves idle balance above the merchant's `keep_idle` into the yield pool,
    /// or pulls from the pool to refill it. Anyone may call it (the keeper does).
    pub fn rebalance(env: Env) {
        Self::sync(env.clone());
        if pool(&env).is_none() {
            return;
        }
        let keep: i128 = env
            .storage()
            .instance()
            .get(&DataKey::KeepIdle)
            .unwrap_or(0);
        let idle = get_idle(&env);
        if idle > keep {
            invest(&env, idle - keep);
        } else if idle < keep {
            let want = keep - idle;
            let available = invested_value(&env);
            let amount = if want < available { want } else { available };
            if amount > 0 {
                divest(&env, amount);
            }
        }
    }

    // ------------------------------------------------------------------ views

    pub fn merchant(env: Env) -> Address {
        merchant(&env)
    }

    pub fn name(env: Env) -> Option<String> {
        env.storage().instance().get(&DataKey::Name)
    }

    /// Interface version (2: tips, refunds, shop name).
    pub fn version(_env: Env) -> u32 {
        VERSION
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn capital(env: Env) -> Address {
        capital(&env)
    }

    pub fn pool(env: Env) -> Option<Address> {
        pool(&env)
    }

    pub fn period_secs(env: Env) -> u64 {
        period_secs(&env)
    }

    /// Accounted, un-invested balance.
    pub fn idle(env: Env) -> i128 {
        get_idle(&env)
    }

    /// Current value of the till's position in the yield pool.
    pub fn invested(env: Env) -> i128 {
        invested_value(&env)
    }

    /// Total merchant balance: idle + invested. (New money not yet synced is
    /// excluded until `sync` splits it.)
    pub fn balance(env: Env) -> i128 {
        get_idle(&env) + invested_value(&env)
    }

    pub fn keep_idle(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::KeepIdle)
            .unwrap_or(0)
    }

    pub fn order(env: Env, order_id: u64) -> Option<Order> {
        env.storage().persistent().get(&DataKey::Order(order_id))
    }

    /// Sales in a given period.
    pub fn sales_in(env: Env, period: u64) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Sales(period))
            .unwrap_or(0)
    }

    /// Sales over the last `window` periods, including the current one.
    pub fn sales_stats(env: Env, window: u32) -> SalesStats {
        if window == 0 || window > MAX_WINDOW {
            panic_with_error!(&env, TillError::InvalidWindow);
        }
        let current = current_period(&env);
        let mut total = 0_i128;
        let mut active = 0_u32;
        for i in 0..window as u64 {
            if i > current {
                break;
            }
            let s: i128 = env
                .storage()
                .persistent()
                .get(&DataKey::Sales(current - i))
                .unwrap_or(0);
            if s > 0 {
                total += s;
                active += 1;
            }
        }
        SalesStats {
            total,
            active_periods: active,
            current_period: current,
        }
    }
}

// -------------------------------------------------------------------- helpers

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_THRESHOLD, INSTANCE_BUMP);
}

fn merchant(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Merchant).unwrap()
}

fn capital(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Capital).unwrap()
}

fn pool(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::Pool)
}

fn period_secs(env: &Env) -> u64 {
    env.storage().instance().get(&DataKey::PeriodSecs).unwrap()
}

fn current_period(env: &Env) -> u64 {
    env.ledger().timestamp() / period_secs(env)
}

fn token_client(env: &Env) -> token::Client<'_> {
    let token: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    token::Client::new(env, &token)
}

/// Reduces the idle balance by `amount` for a payout, pulling the shortfall
/// from the yield pool first. Panics if the merchant doesn't have it.
fn take_out(env: &Env, amount: i128) {
    let idle = get_idle(env);
    if idle < amount {
        let shortfall = amount - idle;
        if pool(env).is_none() || invested_value(env) < shortfall {
            panic_with_error!(env, TillError::InsufficientFunds);
        }
        divest(env, shortfall);
    }
    let idle = get_idle(env);
    if idle < amount {
        panic_with_error!(env, TillError::InsufficientFunds);
    }
    set_idle(env, idle - amount);
}

fn get_idle(env: &Env) -> i128 {
    env.storage().instance().get(&DataKey::Idle).unwrap_or(0)
}

fn set_idle(env: &Env, idle: i128) {
    env.storage().instance().set(&DataKey::Idle, &idle);
}

/// Splits `amount` of new money that is already in the till: records it as a
/// sale, sends the repayment share to the Capital vault, and adds the rest to
/// the idle balance. Returns the repaid amount.
fn process_inflow(env: &Env, amount: i128) -> i128 {
    let period = current_period(env);
    let key = DataKey::Sales(period);
    let sales: i128 = env.storage().persistent().get(&key).unwrap_or(0);
    env.storage().persistent().set(&key, &(sales + amount));
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);

    let capital_addr = capital(env);
    let capital = CapitalClient::new(env, &capital_addr);
    let owed = capital.owed(&env.current_contract_address());
    let mut repaid = 0_i128;
    if owed > 0 {
        let share = amount * capital.repay_bps() as i128 / BPS;
        repaid = if share < owed { share } else { owed };
        if repaid > 0 {
            let this = env.current_contract_address();
            token_client(env).transfer(&this, &capital_addr, &repaid);
            capital.record_repayment(&this, &repaid);
        }
    }
    set_idle(env, get_idle(env) + amount - repaid);
    repaid
}

/// Value of the till's supply position in the Blend pool, in underlying tokens.
fn invested_value(env: &Env) -> i128 {
    let Some(pool_addr) = pool(env) else {
        return 0;
    };
    let pool = BlendPoolClient::new(env, &pool_addr);
    let token: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    let reserve = pool.get_reserve(&token);
    let positions = pool.get_positions(&env.current_contract_address());
    let b_tokens = positions.supply.get(reserve.config.index).unwrap_or(0);
    b_tokens * reserve.data.b_rate / RATE_SCALAR
}

fn invest(env: &Env, amount: i128) {
    let pool_addr = pool(env).unwrap_or_else(|| panic_with_error!(env, TillError::NoYieldPool));
    let token: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    let this = env.current_contract_address();

    // The pool pulls the tokens with `token.transfer(spender, pool, amount)`,
    // a call the till does not make itself, so authorize it explicitly.
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token.clone(),
                fn_name: Symbol::new(env, "transfer"),
                args: (this.clone(), pool_addr.clone(), amount).into_val(env),
            },
            sub_invocations: vec![env],
        }),
    ]);
    BlendPoolClient::new(env, &pool_addr).submit(
        &this,
        &this,
        &this,
        &vec![
            env,
            Request {
                address: token,
                amount,
                request_type: REQUEST_SUPPLY,
            },
        ],
    );
    set_idle(env, get_idle(env) - amount);
    Invested { amount }.publish(env);
}

/// Withdraws `amount` of underlying from the pool back into the till.
fn divest(env: &Env, amount: i128) {
    let pool_addr = pool(env).unwrap_or_else(|| panic_with_error!(env, TillError::NoYieldPool));
    let token_addr: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    let this = env.current_contract_address();
    let token = token::Client::new(env, &token_addr);

    let before = token.balance(&this);
    BlendPoolClient::new(env, &pool_addr).submit(
        &this,
        &this,
        &this,
        &vec![
            env,
            Request {
                address: token_addr.clone(),
                amount,
                request_type: REQUEST_WITHDRAW,
            },
        ],
    );
    // Count what actually arrived (the pool may round), and treat it as
    // already-accounted money, not as a new sale.
    let received = token.balance(&this) - before;
    set_idle(env, get_idle(env) + received);
    Divested { amount: received }.publish(env);
}
