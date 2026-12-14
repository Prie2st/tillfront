mod common;

use common::*;
use soroban_sdk::{testutils::Address as _, Address};
use common::capital::CapitalError;

#[test]
fn no_advance_without_history() {
    let w = setup();
    w.lp(1_000 * USDC);
    // One period of sales only: below min_active_periods = 2.
    w.sell_history(1, 100 * USDC, 1);
    assert_eq!(w.capital.limit(&w.till.address), 0);
    let err = w
        .capital
        .try_request_advance(&w.till.address, &USDC)
        .unwrap_err()
        .unwrap();
    assert_eq!(err, CapitalError::OverLimit.into());
}

#[test]
fn limit_is_share_of_window_sales_capped_by_cash_and_max() {
    let w = setup();
    w.lp(1_000 * USDC);
    w.sell_history(3, 200 * USDC, 1); // 600 USDC of sales in the window
    // 50% of 600 = 300, cash 1000, max 5000 -> 300
    assert_eq!(w.capital.limit(&w.till.address), 300 * USDC);

    // Cash cap: a vault with only 100 USDC can only lend 100.
    let w2 = setup();
    w2.lp(100 * USDC);
    w2.sell_history(3, 200 * USDC, 1);
    assert_eq!(w2.capital.limit(&w2.till.address), 100 * USDC);
}

#[test]
fn old_sales_fall_out_of_the_window() {
    let w = setup();
    w.lp(1_000 * USDC);
    w.sell_history(3, 200 * USDC, 1);
    // Jump 10 periods ahead with no sales: window of 4 is empty.
    set_time(&w.env, T0 + 12 * PERIOD);
    assert_eq!(w.capital.limit(&w.till.address), 0);
}

#[test]
fn full_advance_lifecycle_with_automatic_repayment() {
    let w = setup();
    let lp = w.lp(1_000 * USDC);
    let next_order = w.sell_history(3, 200 * USDC, 1);

    // Merchant draws 300 USDC.
    let adv = w.capital.request_advance(&w.till.address, &(300 * USDC));
    assert_eq!(adv.principal, 300 * USDC);
    assert_eq!(adv.fee, 18 * USDC); // 6%
    assert_eq!(w.token.balance(&w.merchant), 300 * USDC, "paid to merchant wallet");
    assert_eq!(w.capital.owed(&w.till.address), 318 * USDC);
    assert_eq!(w.capital.cash(), 700 * USDC);
    assert_eq!(w.capital.receivable(), 300 * USDC);
    assert_eq!(w.capital.total_assets(), 1_000 * USDC);

    // A second advance is refused while one is open.
    assert_eq!(w.capital.limit(&w.till.address), 0);
    assert_eq!(
        w.capital
            .try_request_advance(&w.till.address, &USDC)
            .unwrap_err()
            .unwrap(),
        CapitalError::AdvanceOpen.into()
    );

    // Each sale sends 10% to the vault.
    let buyer = w.customer(10_000 * USDC);
    let repaid = w.till.pay(&buyer, &next_order, &(50 * USDC));
    assert_eq!(repaid, 5 * USDC);
    assert_eq!(w.till.order(&next_order).unwrap().repaid, 5 * USDC);
    assert_eq!(w.capital.owed(&w.till.address), 313 * USDC);
    assert_eq!(w.capital.cash(), 705 * USDC);

    // Keep selling until the advance is cleared: 318 / 5 per sale ~ 64 sales.
    let mut order = next_order + 1;
    while w.capital.owed(&w.till.address) > 0 {
        w.till.pay(&buyer, &order, &(50 * USDC));
        order += 1;
    }
    assert!(w.capital.advance(&w.till.address).is_none());
    assert_eq!(w.capital.till_record(&w.till.address).unwrap().completed, 1);
    assert_eq!(w.capital.receivable(), 0);
    // Vault got principal + fee back.
    assert_eq!(w.capital.cash(), 1_018 * USDC);
    assert_eq!(w.capital.total_assets(), 1_018 * USDC);
    // LP owns all shares, so earned the whole fee.
    assert_eq!(w.capital.value_of(&lp), 1_018 * USDC);

    // After clearing, the last sale only repaid the remainder, never more.
    let total_repaid: i128 = (next_order..order)
        .map(|o| w.till.order(&o).unwrap().repaid)
        .sum();
    assert_eq!(total_repaid, 318 * USDC);

    // Sales after repayment are not split.
    assert_eq!(w.till.pay(&buyer, &order, &(50 * USDC)), 0);
}

#[test]
fn direct_transfers_are_split_too() {
    // Money sent straight to the till (bypassing `pay`) is still split once
    // it is synced, and withdrawing forces a sync first.
    let w = setup();
    w.lp(1_000 * USDC);
    w.sell_history(3, 200 * USDC, 1);
    w.capital.request_advance(&w.till.address, &(100 * USDC));
    let owed_before = w.capital.owed(&w.till.address);
    let idle_before = w.till.idle();

    let payer = w.customer(100 * USDC);
    w.token.transfer(&payer, &w.till.address, &(40 * USDC));

    // Merchant tries to withdraw the new money straight away.
    let dest = Address::generate(&w.env);
    w.till.withdraw(&dest, &(idle_before + 36 * USDC));
    assert_eq!(w.capital.owed(&w.till.address), owed_before - 4 * USDC);
    assert_eq!(w.till.idle(), 0);
    // Merchant could not take the repayment share.
    let err = w.till.try_withdraw(&dest, &1).unwrap_err().unwrap();
    assert_eq!(err, common::till::TillError::InsufficientFunds.into());
}

#[test]
fn merchant_can_repay_directly() {
    let w = setup();
    w.lp(1_000 * USDC);
    w.sell_history(3, 200 * USDC, 1);
    w.capital.request_advance(&w.till.address, &(100 * USDC));
    let owed = w.capital.owed(&w.till.address); // 106
    w.token_admin.mint(&w.merchant, &(10 * USDC));
    w.capital.repay(&w.merchant, &w.till.address, &owed);
    assert!(w.capital.advance(&w.till.address).is_none());
    assert_eq!(w.capital.total_assets(), 1_006 * USDC);

    // Overpaying is refused.
    w.sell_history(3, 200 * USDC, 100);
    w.capital.request_advance(&w.till.address, &(10 * USDC));
    let err = w
        .capital
        .try_repay(&w.merchant, &w.till.address, &(11 * USDC))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, CapitalError::Overpayment.into());
}

#[test]
fn lp_share_price_and_withdrawals() {
    let w = setup();
    let lp1 = w.lp(600 * USDC);
    let lp2 = w.lp(400 * USDC);
    assert_eq!(w.capital.shares(&lp1), 600 * USDC);
    assert_eq!(w.capital.shares(&lp2), 400 * USDC);

    w.sell_history(3, 200 * USDC, 1);
    w.capital.request_advance(&w.till.address, &(300 * USDC));

    // Only cash (700) can leave while the advance is out: lp1 takes 600,
    // leaving 100, so lp2's 400 must wait.
    assert_eq!(w.capital.withdraw(&lp1, &(600 * USDC)), 600 * USDC);
    let err = w
        .capital
        .try_withdraw(&lp2, &(400 * USDC))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, CapitalError::InsufficientLiquidity.into());

    // Repay fully; lp2 (now the only LP) earns the whole 18 USDC fee.
    w.token_admin.mint(&w.merchant, &(18 * USDC));
    let owed = w.capital.owed(&w.till.address);
    w.capital.repay(&w.merchant, &w.till.address, &owed);
    assert_eq!(w.capital.value_of(&lp2), 418 * USDC);

    // A new LP joining now pays the higher share price (418/400 = 1.045).
    let lp3 = w.lp(209 * USDC);
    assert_eq!(w.capital.shares(&lp3), 200 * USDC);
    assert_eq!(w.capital.withdraw(&lp2, &(400 * USDC)), 418 * USDC);
    assert_eq!(w.capital.value_of(&lp3), 209 * USDC);
}

#[test]
fn write_off_is_a_loss_for_lps_and_blocks_the_till() {
    let w = setup();
    let lp = w.lp(1_000 * USDC);
    w.sell_history(3, 200 * USDC, 1);
    w.capital.request_advance(&w.till.address, &(300 * USDC));

    // Some repayment happens, then the merchant stops selling.
    w.token_admin.mint(&w.merchant, &(106 * USDC));
    w.capital.repay(&w.merchant, &w.till.address, &(106 * USDC));
    // 106 of 318 repaid -> principal part = 106 * 300/318 = 100.
    assert_eq!(w.capital.receivable(), 200 * USDC);

    w.capital.write_off(&w.till.address);
    assert_eq!(w.capital.receivable(), 0);
    assert!(w.capital.advance(&w.till.address).is_none());
    // LP: 1000 - 300 lent + 106 back = 806.
    assert_eq!(w.capital.value_of(&lp), 806 * USDC);
    let rec = w.capital.till_record(&w.till.address).unwrap();
    assert!(rec.blocked);

    // Blocked till can't borrow again, and sales are no longer split.
    w.sell_history(3, 200 * USDC, 100);
    assert_eq!(w.capital.limit(&w.till.address), 0);
    assert_eq!(
        w.capital
            .try_request_advance(&w.till.address, &USDC)
            .unwrap_err()
            .unwrap(),
        CapitalError::Blocked.into()
    );
}

#[test]
fn only_registered_tills_can_record_repayments() {
    let w = setup();
    let rogue = Address::generate(&w.env);
    let err = w
        .capital
        .try_record_repayment(&rogue, &USDC)
        .unwrap_err()
        .unwrap();
    assert_eq!(err, CapitalError::NotRegistered.into());
}

#[test]
fn only_factory_can_register_tills() {
    let w = setup();
    let t = Address::generate(&w.env);
    w.capital.register_till(&t);
    let auths = w.env.auths();
    assert_eq!(auths[0].0, w.factory);
    // And never twice.
    let err = w.capital.try_register_till(&t).unwrap_err().unwrap();
    assert_eq!(err, CapitalError::AlreadyRegistered.into());
}
