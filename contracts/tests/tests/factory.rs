mod common;

use common::*;
use soroban_sdk::{testutils::Address as _, token, Address};

#[test]
fn factory_deploys_registered_tills() {
    let env = new_env();

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token_admin = token::StellarAssetClient::new(&env, &sac.address());
    let capital_id = env.register(
        capital::WASM,
        (admin.clone(), sac.address(), default_config()),
    );
    let capital = capital::Client::new(&env, &capital_id);

    let till_hash = env.deployer().upload_contract_wasm(till::WASM);
    let factory_id = env.register(
        factory::WASM,
        (
            admin.clone(),
            factory::FactoryConfig {
                till_wasm_hash: till_hash,
                token: sac.address(),
                capital: capital_id.clone(),
                pool: None,
                period_secs: PERIOD,
            },
        ),
    );
    capital.set_factory(&factory_id);
    let factory = factory::Client::new(&env, &factory_id);

    let merchant = Address::generate(&env);
    let till_id = factory.create_till(&merchant);
    assert_eq!(factory.till_of(&merchant), Some(till_id.clone()));
    assert_eq!(factory.till_count(), 1);
    assert!(capital.till_record(&till_id).is_some(), "registered with vault");

    let till = till::Client::new(&env, &till_id);
    assert_eq!(till.merchant(), merchant);
    assert_eq!(till.capital(), capital_id);

    // The deployed till works end to end.
    let buyer = Address::generate(&env);
    token_admin.mint(&buyer, &(10 * USDC));
    till.pay(&buyer, &1, &(3 * USDC));
    assert_eq!(till.balance(), 3 * USDC);

    // One till per merchant.
    let err = factory.try_create_till(&merchant).unwrap_err().unwrap();
    assert_eq!(err, factory::FactoryError::AlreadyHasTill.into());

    // Another merchant gets a different till.
    let other = Address::generate(&env);
    let till2 = factory.create_till(&other);
    assert_ne!(till2, till_id);
    assert_eq!(factory.till_count(), 2);
}

#[test]
fn only_factory_registered_tills_can_borrow() {
    // A till deployed outside the factory is unknown to the vault.
    let w = setup();
    let rogue = env_register_rogue_till(&w);
    assert_eq!(w.capital.limit(&rogue), 0);
}

fn env_register_rogue_till(w: &World) -> Address {
    w.env.register(
        till::WASM,
        (
            Address::generate(&w.env),
            w.token.address.clone(),
            w.capital.address.clone(),
            Option::<Address>::None,
            PERIOD,
        ),
    )
}
