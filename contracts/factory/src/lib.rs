//! # Factory
//!
//! Deploys one Till per merchant (deterministic address derived from the
//! merchant's address) and registers it with the Capital vault, so the vault
//! only ever lends to tills running the audited Till code.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, ContractExecutable,
    panic_with_error, xdr::ToXdr, Address, BytesN, Env,
};
use tillfront_interfaces::CapitalClient;

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_THRESHOLD: u32 = INSTANCE_BUMP - DAY_IN_LEDGERS;
const PERSISTENT_BUMP: u32 = 120 * DAY_IN_LEDGERS;
const PERSISTENT_THRESHOLD: u32 = PERSISTENT_BUMP - 7 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    AlreadyHasTill = 1,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FactoryConfig {
    pub till_wasm_hash: BytesN<32>,
    pub token: Address,
    pub capital: Address,
    pub pool: Option<Address>,
    pub period_secs: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Config,
    TillOf(Address),
    Count,
}

#[contractevent(topics = ["till_created"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TillCreated {
    #[topic]
    pub merchant: Address,
    pub till: Address,
}

#[contract]
pub struct Factory;

#[contractimpl]
impl Factory {
    pub fn __constructor(env: Env, admin: Address, config: FactoryConfig) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::Count, &0_u32);
        bump_instance(&env);
    }

    /// Deploys a Till for `merchant` and registers it with the Capital vault.
    pub fn create_till(env: Env, merchant: Address) -> Address {
        merchant.require_auth();
        bump_instance(&env);
        let key = DataKey::TillOf(merchant.clone());
        if env.storage().persistent().has(&key) {
            panic_with_error!(&env, FactoryError::AlreadyHasTill);
        }
        let cfg: FactoryConfig = env.storage().instance().get(&DataKey::Config).unwrap();
        let salt = env.crypto().sha256(&merchant.clone().to_xdr(&env));
        let till = env.deployer().with_current_contract(salt).deploy_contract(
            ContractExecutable::Wasm(cfg.till_wasm_hash),
            (
                merchant.clone(),
                cfg.token,
                cfg.capital.clone(),
                cfg.pool,
                cfg.period_secs,
            ),
        );
        CapitalClient::new(&env, &cfg.capital).register_till(&till);

        env.storage().persistent().set(&key, &till);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);
        let count: u32 = env.storage().instance().get(&DataKey::Count).unwrap_or(0);
        env.storage().instance().set(&DataKey::Count, &(count + 1));
        TillCreated {
            merchant,
            till: till.clone(),
        }
        .publish(&env);
        till
    }

    /// Admin can point new tills at a new Till version, pool or period length.
    /// Existing tills are not affected.
    pub fn set_config(env: Env, config: FactoryConfig) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        bump_instance(&env);
        env.storage().instance().set(&DataKey::Config, &config);
    }

    pub fn till_of(env: Env, merchant: Address) -> Option<Address> {
        env.storage().persistent().get(&DataKey::TillOf(merchant))
    }

    pub fn config(env: Env) -> FactoryConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    pub fn till_count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_THRESHOLD, INSTANCE_BUMP);
}
