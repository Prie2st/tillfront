//! USDC swap (testnet only).
//!
//! On Stellar testnet, Circle's CCTP mints Circle's test USDC
//! (`USDC:GBBD47…`), while the Blend testnet pool, and therefore our tills, use
//! Blend's own test USDC (`USDC:GATALT…`). On mainnet both are the same USDC and
//! this contract is not needed.
//!
//! It holds a reserve of the till token and swaps 1:1. `pay` and `deposit` swap
//! and then pay a till / fund the Capital vault in one call, so someone arriving
//! with CCTP USDC signs once.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, Address, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum SwapError {
    InvalidAmount = 1,
    InsufficientReserve = 2,
}

#[contracttype]
enum Key {
    Admin,
    From,
    To,
}

/// The till's payment entry point.
#[allow(dead_code)]
#[contractclient(name = "TillClient")]
trait TillPay {
    fn pay(env: Env, payer: Address, order_id: u64, amount: i128) -> i128;
    fn pay_tip(env: Env, payer: Address, order_id: u64, amount: i128, tip: i128) -> i128;
}

/// The Capital vault's deposit entry point.
#[allow(dead_code)]
#[contractclient(name = "CapitalClient")]
trait CapitalDeposit {
    fn deposit(env: Env, lp: Address, amount: i128) -> i128;
}

#[contractevent(topics = ["swapped"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Swapped {
    #[topic]
    pub user: Address,
    pub amount: i128,
}

#[contract]
pub struct UsdcSwap;

fn addr(env: &Env, k: Key) -> Address {
    env.storage().instance().get(&k).unwrap()
}

/// Takes `amount` of the CCTP token from `user` and gives the same amount of
/// the till token back.
fn do_swap(env: &Env, user: &Address, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, SwapError::InvalidAmount);
    }
    let me = env.current_contract_address();
    let to = token::Client::new(env, &addr(env, Key::To));
    if to.balance(&me) < amount {
        panic_with_error!(env, SwapError::InsufficientReserve);
    }
    token::Client::new(env, &addr(env, Key::From)).transfer(user, &me, &amount);
    to.transfer(&me, user, &amount);
    env.storage().instance().extend_ttl(100_000, 500_000);
    Swapped { user: user.clone(), amount }.publish(env);
}

#[contractimpl]
impl UsdcSwap {
    /// `from`: the token CCTP mints. `to`: the token the tills use.
    pub fn __constructor(env: Env, admin: Address, from: Address, to: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::From, &from);
        env.storage().instance().set(&Key::To, &to);
    }

    /// Swaps `amount` 1:1.
    pub fn swap(env: Env, user: Address, amount: i128) {
        user.require_auth();
        do_swap(&env, &user, amount);
    }

    /// Swaps `amount`, then pays order `order_id` at `till`. Returns what the
    /// till sent to the vault as advance repayment.
    pub fn pay(env: Env, payer: Address, till: Address, order_id: u64, amount: i128) -> i128 {
        payer.require_auth();
        do_swap(&env, &payer, amount);
        TillClient::new(&env, &till).pay(&payer, &order_id, &amount)
    }

    /// Swaps `amount + tip`, then pays order `order_id` with a tip (tills v2+).
    pub fn pay_tip(env: Env, payer: Address, till: Address, order_id: u64, amount: i128, tip: i128) -> i128 {
        payer.require_auth();
        do_swap(&env, &payer, amount + tip);
        TillClient::new(&env, &till).pay_tip(&payer, &order_id, &amount, &tip)
    }

    /// Swaps `amount`, then deposits it in the Capital vault. Returns shares.
    pub fn deposit(env: Env, lp: Address, capital: Address, amount: i128) -> i128 {
        lp.require_auth();
        do_swap(&env, &lp, amount);
        CapitalClient::new(&env, &capital).deposit(&lp, &amount)
    }

    /// Admin: takes tokens out of the contract (either token).
    pub fn withdraw(env: Env, token: Address, to: Address, amount: i128) {
        addr(&env, Key::Admin).require_auth();
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
    }

    pub fn from_token(env: Env) -> Address {
        addr(&env, Key::From)
    }
    pub fn to_token(env: Env) -> Address {
        addr(&env, Key::To)
    }
    /// Till tokens available to swap out.
    pub fn reserve(env: Env) -> i128 {
        token::Client::new(&env, &addr(&env, Key::To)).balance(&env.current_contract_address())
    }
}
