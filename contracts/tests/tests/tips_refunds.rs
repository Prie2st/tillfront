mod common;

use common::till::TillError;
use common::*;
use soroban_sdk::testutils::Ledger as _;
use soroban_sdk::{testutils::Address as _, Address, String};

#[test]
fn tip_is_recorded_and_counted_as_a_sale() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    let repaid = w.till.pay_tip(&buyer, &5, &(4 * USDC), &(USDC / 2));
    assert_eq!(repaid, 0);

    let o = w.till.order(&5).unwrap();
    assert_eq!(o.amount, 4 * USDC);
    assert_eq!(o.tip, USDC / 2);
    assert_eq!(o.refunded, 0);
    assert_eq!(w.token.balance(&buyer), 10 * USDC - 45_000_000);
    assert_eq!(w.till.idle(), 45_000_000);
    assert_eq!(w.till.sales_stats(&1).total, 45_000_000);
}

#[test]
fn plain_pay_has_no_tip() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &USDC);
    assert_eq!(w.till.order(&1).unwrap().tip, 0);
}

#[test]
fn negative_tip_rejected() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    let err = w.till.try_pay_tip(&buyer, &1, &USDC, &-1).unwrap_err().unwrap();
    assert_eq!(err, TillError::InvalidAmount.into());
}

#[test]
fn repayment_share_applies_to_the_tip_too() {
    let w = setup();
    w.lp(1_000 * USDC);
    let next = w.sell_history(4, 100 * USDC, 1);
    w.capital.request_advance(&w.till.address, &(50 * USDC));
    let buyer = w.customer(20 * USDC);
    let repaid = w.till.pay_tip(&buyer, &next, &(10 * USDC), &(10 * USDC));
    assert_eq!(repaid, 2 * USDC, "10% of amount + tip");
}

#[test]
fn partial_then_full_refund() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay_tip(&buyer, &9, &(6 * USDC), &USDC);

    w.till.refund(&9, &(2 * USDC));
    assert_eq!(w.token.balance(&buyer), 5 * USDC);
    assert_eq!(w.till.order(&9).unwrap().refunded, 2 * USDC);
    assert_eq!(w.till.idle(), 5 * USDC);
    assert_eq!(w.till.sales_stats(&1).total, 5 * USDC, "refunds come off the period's sales");

    w.till.refund(&9, &(5 * USDC));
    assert_eq!(w.token.balance(&buyer), 10 * USDC);
    assert_eq!(w.till.idle(), 0);
    assert_eq!(w.till.sales_stats(&1).total, 0);

    let err = w.till.try_refund(&9, &1).unwrap_err().unwrap();
    assert_eq!(err, TillError::OverRefund.into());
}

#[test]
fn cannot_refund_more_than_paid_or_unknown_orders() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &(3 * USDC));
    let err = w.till.try_refund(&1, &(3 * USDC + 1)).unwrap_err().unwrap();
    assert_eq!(err, TillError::OverRefund.into());
    let err = w.till.try_refund(&2, &USDC).unwrap_err().unwrap();
    assert_eq!(err, TillError::OrderNotFound.into());
    let err = w.till.try_refund(&1, &0).unwrap_err().unwrap();
    assert_eq!(err, TillError::InvalidAmount.into());
}

#[test]
fn refund_requires_merchant_auth() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &(3 * USDC));
    w.till.refund(&1, &USDC);
    let auths = w.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, w.merchant, "only the merchant authorized");
}

#[test]
fn refund_pulls_from_the_yield_pool() {
    let w = setup();
    let buyer = w.customer(100 * USDC);
    w.till.pay(&buyer, &1, &(50 * USDC));
    w.till.rebalance(); // everything into the pool
    assert_eq!(w.till.idle(), 0);

    w.till.refund(&1, &(20 * USDC));
    assert_eq!(w.token.balance(&buyer), 70 * USDC);
    assert_eq!(w.till.balance(), 30 * USDC);
}

#[test]
fn refund_is_limited_by_the_merchant_balance() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &(5 * USDC));
    w.till.withdraw(&Address::generate(&w.env), &(4 * USDC));
    let err = w.till.try_refund(&1, &(2 * USDC)).unwrap_err().unwrap();
    assert_eq!(err, TillError::InsufficientFunds.into());
}

#[test]
fn refunded_sales_do_not_count_towards_an_advance() {
    let w = setup();
    w.lp(1_000 * USDC);
    let buyer = w.customer(400 * USDC);
    let start = w.env.ledger().timestamp();
    for p in 0..4u64 {
        set_time(&w.env, start + p * PERIOD);
        w.till.pay(&buyer, &(p + 1), &(100 * USDC));
    }
    assert_eq!(w.capital.limit(&w.till.address), 200 * USDC);
    w.till.refund(&4, &(100 * USDC));
    w.till.refund(&3, &(100 * USDC));
    assert_eq!(w.capital.limit(&w.till.address), 100 * USDC);
}

#[test]
fn shop_name_and_version() {
    let w = setup();
    assert_eq!(w.till.name(), None);
    let name = String::from_str(&w.env, "Mia's Bakery");
    w.till.set_name(&name);
    assert_eq!(w.till.name(), Some(name));
    assert_eq!(w.till.version(), 2);

    let long = String::from_str(&w.env, &"x".repeat(65));
    let err = w.till.try_set_name(&long).unwrap_err().unwrap();
    assert_eq!(err, TillError::InvalidConfig.into());
}
