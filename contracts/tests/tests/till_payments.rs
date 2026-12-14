mod common;

use common::*;
use soroban_sdk::{testutils::Address as _, Address};
use common::till::TillError;

#[test]
fn pay_records_order_and_sale() {
    let w = setup();
    let buyer = w.customer(10 * USDC);

    let repaid = w.till.pay(&buyer, &1042, &(4 * USDC + 5_000_000));
    assert_eq!(repaid, 0, "no advance open, nothing repaid");

    let order = w.till.order(&1042).expect("order recorded");
    assert_eq!(order.payer, buyer);
    assert_eq!(order.amount, 45_000_000);
    assert_eq!(order.repaid, 0);

    assert_eq!(w.till.idle(), 45_000_000);
    assert_eq!(w.token.balance(&w.till.address), 45_000_000);
    assert_eq!(w.token.balance(&buyer), 10 * USDC - 45_000_000);

    let stats = w.till.sales_stats(&4);
    assert_eq!(stats.total, 45_000_000);
    assert_eq!(stats.active_periods, 1);
}

#[test]
fn same_order_cannot_be_paid_twice() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &7, &USDC);
    let err = w.till.try_pay(&buyer, &7, &USDC).unwrap_err().unwrap();
    assert_eq!(err, TillError::OrderAlreadyPaid.into());
}

#[test]
fn zero_or_negative_payment_rejected() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    assert_eq!(
        w.till.try_pay(&buyer, &1, &0).unwrap_err().unwrap(),
        TillError::InvalidAmount.into()
    );
    assert_eq!(
        w.till.try_pay(&buyer, &1, &-5).unwrap_err().unwrap(),
        TillError::InvalidAmount.into()
    );
}

#[test]
fn direct_transfer_is_accounted_by_sync() {
    // A wallet that just "sends" to the till (e.g. to a per-order muxed
    // address) doesn't call the till; `sync` picks the money up.
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.token.transfer(&buyer, &w.till.address, &(3 * USDC));

    assert_eq!(w.till.idle(), 0, "not accounted until sync");
    assert_eq!(w.till.sync(), 3 * USDC);
    assert_eq!(w.till.idle(), 3 * USDC);
    assert_eq!(w.till.sales_stats(&1).total, 3 * USDC);

    // Second sync finds nothing new.
    assert_eq!(w.till.sync(), 0);
}

#[test]
fn sales_are_bucketed_by_period() {
    let w = setup();
    let buyer = w.customer(100 * USDC);
    w.till.pay(&buyer, &1, &(10 * USDC));
    set_time(&w.env, T0 + PERIOD);
    w.till.pay(&buyer, &2, &(20 * USDC));
    set_time(&w.env, T0 + 3 * PERIOD);
    w.till.pay(&buyer, &3, &(30 * USDC));

    let p0 = T0 / PERIOD;
    assert_eq!(w.till.sales_in(&p0), 10 * USDC);
    assert_eq!(w.till.sales_in(&(p0 + 1)), 20 * USDC);
    assert_eq!(w.till.sales_in(&(p0 + 2)), 0);
    assert_eq!(w.till.sales_in(&(p0 + 3)), 30 * USDC);

    // Window of 4 periods ending at p0+3 covers all three sales.
    let s = w.till.sales_stats(&4);
    assert_eq!(s.total, 60 * USDC);
    assert_eq!(s.active_periods, 3);
    assert_eq!(s.current_period, p0 + 3);

    // Window of 2 covers only p0+2 and p0+3.
    let s = w.till.sales_stats(&2);
    assert_eq!(s.total, 30 * USDC);
    assert_eq!(s.active_periods, 1);
}

#[test]
fn merchant_withdraws() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &(5 * USDC));
    let dest = Address::generate(&w.env);
    w.till.withdraw(&dest, &(2 * USDC));
    assert_eq!(w.token.balance(&dest), 2 * USDC);
    assert_eq!(w.till.idle(), 3 * USDC);
}

#[test]
fn withdraw_requires_merchant_auth() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &(5 * USDC));
    let dest = Address::generate(&w.env);
    w.till.withdraw(&dest, &USDC);
    let auths = w.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, w.merchant, "only the merchant authorized");
}

#[test]
fn cannot_withdraw_more_than_balance() {
    let w = setup();
    let buyer = w.customer(10 * USDC);
    w.till.pay(&buyer, &1, &(5 * USDC));
    let dest = Address::generate(&w.env);
    let err = w.till.try_withdraw(&dest, &(6 * USDC)).unwrap_err().unwrap();
    assert_eq!(err, TillError::InsufficientFunds.into());
}
