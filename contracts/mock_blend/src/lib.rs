//! # Mock Blend pool
//!
//! A deliberately small stand-in for a Blend v2 lending pool. It implements
//! only what a Till uses (`submit` with Supply / Withdraw requests,
//! `get_positions`, `get_reserve`) with the same types and the same token
//! flow (the pool pulls tokens with `transfer(spender, pool, amount)`), so the
//! Till code path is identical against this mock and the real pool.
//!
//! Yield is simulated: the admin raises `b_rate`, and must fund the pool with
//! enough tokens to pay it. Used in tests and as a clearly-labelled fallback
//! on testnet if the real Blend pool is unavailable.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env,
    Map, Vec,
};
use tillfront_interfaces::blend::{
    Positions, Request, Reserve, ReserveConfig, ReserveData, RATE_SCALAR, REQUEST_SUPPLY,
    REQUEST_WITHDRAW,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum MockError {
    UnsupportedRequest = 1,
    UnknownAsset = 2,
    InvalidAmount = 3,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Asset,
    BRate,
    BSupply,
    Supply(Address),
}

#[contract]
pub struct MockBlend;

#[contractimpl]
impl MockBlend {
    pub fn __constructor(env: Env, admin: Address, asset: Address) {
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Asset, &asset);
        s.set(&DataKey::BRate, &RATE_SCALAR);
        s.set(&DataKey::BSupply, &0_i128);
    }

    /// Simulates interest: 1 b-token is now worth `b_rate / 1e12` underlying.
    pub fn set_b_rate(env: Env, b_rate: i128) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        if b_rate <= 0 {
            panic_with_error!(&env, MockError::InvalidAmount);
        }
        env.storage().instance().set(&DataKey::BRate, &b_rate);
    }

    pub fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Positions {
        from.require_auth();
        if spender != from {
            spender.require_auth();
        }
        let asset: Address = env.storage().instance().get(&DataKey::Asset).unwrap();
        let token = token::Client::new(&env, &asset);
        let pool = env.current_contract_address();
        let b_rate = b_rate(&env);
        let mut supply = supply_of(&env, &from);
        let mut b_supply: i128 = env.storage().instance().get(&DataKey::BSupply).unwrap();

        for req in requests.iter() {
            if req.address != asset {
                panic_with_error!(&env, MockError::UnknownAsset);
            }
            if req.amount <= 0 {
                panic_with_error!(&env, MockError::InvalidAmount);
            }
            match req.request_type {
                REQUEST_SUPPLY => {
                    token.transfer(&spender, &pool, &req.amount);
                    let b = req.amount * RATE_SCALAR / b_rate;
                    supply += b;
                    b_supply += b;
                }
                REQUEST_WITHDRAW => {
                    // Like Blend: asking for more than the position withdraws all of it.
                    let mut b = ceil_div(req.amount * RATE_SCALAR, b_rate);
                    if b > supply {
                        b = supply;
                    }
                    let out = b * b_rate / RATE_SCALAR;
                    supply -= b;
                    b_supply -= b;
                    token.transfer(&pool, &to, &out);
                }
                _ => panic_with_error!(&env, MockError::UnsupportedRequest),
            }
        }
        env.storage()
            .persistent()
            .set(&DataKey::Supply(from.clone()), &supply);
        env.storage().instance().set(&DataKey::BSupply, &b_supply);
        positions(&env, supply)
    }

    pub fn get_positions(env: Env, address: Address) -> Positions {
        positions(&env, supply_of(&env, &address))
    }

    pub fn get_reserve(env: Env, asset: Address) -> Reserve {
        let ours: Address = env.storage().instance().get(&DataKey::Asset).unwrap();
        if asset != ours {
            panic_with_error!(&env, MockError::UnknownAsset);
        }
        Reserve {
            asset,
            config: ReserveConfig {
                c_factor: 0,
                decimals: 7,
                enabled: true,
                index: 0,
                l_factor: 0,
                max_util: 0,
                r_base: 0,
                r_one: 0,
                r_three: 0,
                r_two: 0,
                reactivity: 0,
                supply_cap: i128::MAX,
                util: 0,
            },
            data: ReserveData {
                b_rate: b_rate(&env),
                b_supply: env.storage().instance().get(&DataKey::BSupply).unwrap(),
                backstop_credit: 0,
                d_rate: RATE_SCALAR,
                d_supply: 0,
                ir_mod: 0,
                last_time: env.ledger().timestamp(),
            },
            scalar: 10_000_000,
        }
    }
}

fn b_rate(env: &Env) -> i128 {
    env.storage().instance().get(&DataKey::BRate).unwrap()
}

fn supply_of(env: &Env, who: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::Supply(who.clone()))
        .unwrap_or(0)
}

fn positions(env: &Env, supply: i128) -> Positions {
    let mut s = Map::new(env);
    if supply > 0 {
        s.set(0_u32, supply);
    }
    Positions {
        collateral: Map::new(env),
        liabilities: Map::new(env),
        supply: s,
    }
}

fn ceil_div(a: i128, b: i128) -> i128 {
    (a + b - 1) / b
}
