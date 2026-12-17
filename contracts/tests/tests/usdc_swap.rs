mod common;

use common::usdc_swap::SwapError;
use common::*;
use soroban_sdk::{testutils::Address as _, token, Address};

struct Swap<'a> {
    w: World<'a>,
    swap: usdc_swap::Client<'a>,
    cctp: token::Client<'a>,
    cctp_admin: token::StellarAssetClient<'a>,
}

/// A second token stands in for the USDC that CCTP mints; the swap holds
/// `reserve` of the till token.
fn setup_swap<'a>(reserve: i128) -> Swap<'a> {
    let w = setup();
    let sac = w.env.register_stellar_asset_contract_v2(w.admin.clone());
    let cctp = token::Client::new(&w.env, &sac.address());
    let cctp_admin = token::StellarAssetClient::new(&w.env, &sac.address());
    let id = w.env.register(
        usdc_swap::WASM,
        (w.admin.clone(), sac.address(), w.token.address.clone()),
    );
    let swap = usdc_swap::Client::new(&w.env, &id);
    w.token_admin.mint(&id, &reserve);
    Swap { w, swap, cctp, cctp_admin }
}

#[test]
fn swap_is_one_to_one() {
    let s = setup_swap(100 * USDC);
    let user = Address::generate(&s.w.env);
    s.cctp_admin.mint(&user, &(10 * USDC));

    s.swap.swap(&user, &(4 * USDC));

    assert_eq!(s.cctp.balance(&user), 6 * USDC);
    assert_eq!(s.w.token.balance(&user), 4 * USDC);
    assert_eq!(s.swap.reserve(), 96 * USDC);
    assert_eq!(s.cctp.balance(&s.swap.address), 4 * USDC);
}

#[test]
fn pay_swaps_and_pays_the_till_in_one_call() {
    let s = setup_swap(100 * USDC);
    let payer = Address::generate(&s.w.env);
    s.cctp_admin.mint(&payer, &(10 * USDC));

    let repaid = s.swap.pay(&payer, &s.w.till.address, &77, &(3 * USDC));
    assert_eq!(repaid, 0);

    let order = s.w.till.order(&77).expect("order recorded");
    assert_eq!(order.payer, payer, "the customer, not the swap, is the payer");
    assert_eq!(order.amount, 3 * USDC);
    assert_eq!(s.w.token.balance(&s.w.till.address), 3 * USDC);
    assert_eq!(s.w.token.balance(&payer), 0);
    assert_eq!(s.cctp.balance(&payer), 7 * USDC);
}

#[test]
fn pay_still_splits_advance_repayment() {
    let s = setup_swap(100 * USDC);
    s.w.lp(1_000 * USDC);
    let next = s.w.sell_history(4, 100 * USDC, 1);
    s.w.capital.request_advance(&s.w.till.address, &(50 * USDC));

    let payer = Address::generate(&s.w.env);
    s.cctp_admin.mint(&payer, &(20 * USDC));
    let repaid = s.swap.pay(&payer, &s.w.till.address, &next, &(20 * USDC));
    assert_eq!(repaid, 2 * USDC, "10% of the payment goes to the vault");
}

#[test]
fn deposit_swaps_and_funds_the_vault() {
    let s = setup_swap(100 * USDC);
    let lp = Address::generate(&s.w.env);
    s.cctp_admin.mint(&lp, &(30 * USDC));

    let shares = s.swap.deposit(&lp, &s.w.capital.address, &(30 * USDC));
    assert!(shares > 0);
    assert_eq!(s.w.capital.shares(&lp), shares);
    assert_eq!(s.w.token.balance(&lp), 0);
}

#[test]
fn refuses_more_than_the_reserve() {
    let s = setup_swap(5 * USDC);
    let user = Address::generate(&s.w.env);
    s.cctp_admin.mint(&user, &(10 * USDC));
    let err = s.swap.try_swap(&user, &(6 * USDC)).unwrap_err().unwrap();
    assert_eq!(err, SwapError::InsufficientReserve.into());
    assert_eq!(s.cctp.balance(&user), 10 * USDC, "nothing moved");
}

#[test]
fn refuses_zero() {
    let s = setup_swap(5 * USDC);
    let user = Address::generate(&s.w.env);
    let err = s.swap.try_swap(&user, &0).unwrap_err().unwrap();
    assert_eq!(err, SwapError::InvalidAmount.into());
}

#[test]
fn admin_can_take_tokens_out() {
    let s = setup_swap(5 * USDC);
    let to = Address::generate(&s.w.env);
    s.swap.withdraw(&s.w.token.address, &to, &(2 * USDC));
    assert_eq!(s.w.token.balance(&to), 2 * USDC);
    assert_eq!(s.swap.reserve(), 3 * USDC);
}

#[test]
fn pay_tip_swaps_amount_plus_tip() {
    let s = setup_swap(100 * USDC);
    let payer = Address::generate(&s.w.env);
    s.cctp_admin.mint(&payer, &(10 * USDC));
    s.swap.pay_tip(&payer, &s.w.till.address, &3, &(4 * USDC), &USDC);
    let o = s.w.till.order(&3).unwrap();
    assert_eq!((o.amount, o.tip), (4 * USDC, USDC));
    assert_eq!(s.cctp.balance(&payer), 5 * USDC);
    assert_eq!(s.w.token.balance(&s.w.till.address), 5 * USDC);
}
