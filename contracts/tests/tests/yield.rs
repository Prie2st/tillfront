mod common;

use common::*;
use soroban_sdk::{testutils::Address as _, Address};

#[test]
fn rebalance_invests_above_keep_idle() {
    let w = setup();
    let buyer = w.customer(1_000 * USDC);
    w.till.pay(&buyer, &1, &(500 * USDC));

    w.till.set_keep_idle(&(100 * USDC));
    w.till.rebalance();
    assert_eq!(w.till.idle(), 100 * USDC);
    assert_eq!(w.till.invested(), 400 * USDC);
    assert_eq!(w.till.balance(), 500 * USDC);
    assert_eq!(w.token.balance(&w.pool.address), 400 * USDC);
}

#[test]
fn yield_accrues_and_withdraw_pulls_from_pool() {
    let w = setup();
    let buyer = w.customer(1_000 * USDC);
    w.till.pay(&buyer, &1, &(500 * USDC));
    w.till.rebalance(); // keep_idle = 0: invest everything
    assert_eq!(w.till.invested(), 500 * USDC);

    // Pool earns 2%: fund the pool with the interest and raise b_rate.
    w.token_admin.mint(&w.pool.address, &(10 * USDC));
    w.pool.set_b_rate(&(RATE_SCALAR * 102 / 100));
    assert_eq!(w.till.invested(), 510 * USDC);
    assert_eq!(w.till.balance(), 510 * USDC);

    // Yield is not a sale: it must not show up in sales stats.
    let sales_before = w.till.sales_stats(&4).total;

    let dest = Address::generate(&w.env);
    w.till.withdraw(&dest, &(300 * USDC));
    assert_eq!(w.token.balance(&dest), 300 * USDC);
    // Pool math rounds down by at most one stroop per operation.
    assert!((210 * USDC - w.till.balance()) <= 1);
    assert_eq!(w.till.sales_stats(&4).total, sales_before);

    // Withdraw the rest, interest included.
    let rest = w.till.balance();
    w.till.withdraw(&dest, &rest);
    assert!((510 * USDC - w.token.balance(&dest)) <= 1);
    assert!(w.till.balance() <= 1);
}

#[test]
fn rebalance_refills_idle_from_pool() {
    let w = setup();
    let buyer = w.customer(1_000 * USDC);
    w.till.pay(&buyer, &1, &(500 * USDC));
    w.till.rebalance();
    assert_eq!(w.till.idle(), 0);

    w.till.set_keep_idle(&(50 * USDC));
    w.till.rebalance();
    assert_eq!(w.till.idle(), 50 * USDC);
    assert_eq!(w.till.invested(), 450 * USDC);
}

#[test]
fn repayment_split_still_applies_with_yield_on() {
    let w = setup();
    w.lp(1_000 * USDC);
    let next = w.sell_history(3, 200 * USDC, 1);
    w.till.rebalance();
    w.capital.request_advance(&w.till.address, &(100 * USDC));

    let buyer = w.customer(100 * USDC);
    assert_eq!(w.till.pay(&buyer, &next, &(20 * USDC)), 2 * USDC);
    w.till.rebalance();
    assert_eq!(w.till.idle(), 0);
    assert_eq!(w.capital.owed(&w.till.address), 104 * USDC);
}
