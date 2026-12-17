#![allow(dead_code)]
//! Shared test setup. Contracts are loaded from the compiled wasm in `/wasm`
//! (built by `scripts/build.sh`), so the tests exercise exactly what is deployed.

use soroban_sdk::{testutils::Address as _, testutils::Ledger, token, Address, Env};

pub mod till {
    soroban_sdk::contractimport!(file = "../../wasm/tillfront_till.wasm");
}
pub mod capital {
    soroban_sdk::contractimport!(file = "../../wasm/tillfront_capital.wasm");
}
pub mod factory {
    soroban_sdk::contractimport!(file = "../../wasm/tillfront_factory.wasm");
}
pub mod usdc_swap {
    soroban_sdk::contractimport!(file = "../../wasm/tillfront_usdc_swap.wasm");
}
pub mod mock_blend {
    soroban_sdk::contractimport!(file = "../../wasm/tillfront_mock_blend.wasm");
}

/// 1 USDC with 7 decimals.
pub const USDC: i128 = 10_000_000;
/// Sales period used in tests (1 hour).
pub const PERIOD: u64 = 3_600;
/// Start tests well past t=0 so period arithmetic is realistic.
pub const T0: u64 = 1_800_000_000;
/// Blend's b_rate scale (12 decimals).
pub const RATE_SCALAR: i128 = 1_000_000_000_000;

pub fn default_config() -> capital::Config {
    capital::Config {
        fee_bps: 600,          // 6% flat fee
        repay_bps: 1_000,      // 10% of each payment
        limit_bps: 5_000,      // up to 50% of window sales
        window_periods: 4,     // last 4 periods
        min_active_periods: 2, // at least 2 periods with sales
        max_advance: 5_000 * USDC,
    }
}

pub struct World<'a> {
    pub env: Env,
    pub admin: Address,
    pub token: token::Client<'a>,
    pub token_admin: token::StellarAssetClient<'a>,
    pub capital: capital::Client<'a>,
    pub pool: mock_blend::Client<'a>,
    pub till: till::Client<'a>,
    pub merchant: Address,
    pub factory: Address,
}

pub fn set_time(env: &Env, t: u64) {
    env.ledger().with_mut(|l| l.timestamp = t);
}

pub fn new_env() -> Env {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    set_time(&env, T0);
    env
}

/// Token, Capital vault, mock Blend pool and one registered Till.
pub fn setup<'a>() -> World<'a> {
    let env = new_env();

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = token::Client::new(&env, &sac.address());
    let token_admin = token::StellarAssetClient::new(&env, &sac.address());

    let capital_id = env.register(
        capital::WASM,
        (admin.clone(), sac.address(), default_config()),
    );
    let capital = capital::Client::new(&env, &capital_id);

    let pool_id = env.register(mock_blend::WASM, (admin.clone(), sac.address()));
    let pool = mock_blend::Client::new(&env, &pool_id);

    // A stand-in factory address registers the till directly.
    let factory = Address::generate(&env);
    capital.set_factory(&factory);

    let merchant = Address::generate(&env);
    let till_id = env.register(
        till::WASM,
        (
            merchant.clone(),
            sac.address(),
            capital_id.clone(),
            Some(pool_id.clone()),
            PERIOD,
        ),
    );
    capital.register_till(&till_id);
    let till = till::Client::new(&env, &till_id);

    World {
        env,
        admin,
        token,
        token_admin,
        capital,
        pool,
        till,
        merchant,
        factory,
    }
}

impl<'a> World<'a> {
    pub fn customer(&self, funds: i128) -> Address {
        let c = Address::generate(&self.env);
        self.token_admin.mint(&c, &funds);
        c
    }

    pub fn lp(&self, deposit: i128) -> Address {
        let lp = Address::generate(&self.env);
        self.token_admin.mint(&lp, &deposit);
        self.capital.deposit(&lp, &deposit);
        lp
    }

    /// Simulates `periods` periods of sales of `per_period` each, starting at
    /// the current time. Uses order ids from `first_order`; returns the next free id.
    pub fn sell_history(&self, periods: u64, per_period: i128, first_order: u64) -> u64 {
        let buyer = self.customer(per_period * periods as i128);
        let start = self.env.ledger().timestamp();
        let mut order = first_order;
        for p in 0..periods {
            set_time(&self.env, start + p * PERIOD);
            self.till.pay(&buyer, &order, &per_period);
            order += 1;
        }
        order
    }
}
