import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}






/**
 * A paid order, recorded by [`Till::pay`].
 */
export interface Order {
  /**
 * Price of the order, excluding the tip.
 */
amount: i128;
  payer: string;
  /**
 * Total refunded so far (at most `amount + tip`).
 */
refunded: i128;
  /**
 * Part of `amount + tip` that went to repaying the merchant's advance.
 */
repaid: i128;
  timestamp: u64;
  tip: i128;
}





export const TillError = {
  1: {message:"InvalidAmount"},
  2: {message:"OrderAlreadyPaid"},
  3: {message:"InsufficientFunds"},
  4: {message:"NoYieldPool"},
  5: {message:"InvalidWindow"},
  6: {message:"InvalidConfig"},
  7: {message:"OrderNotFound"},
  8: {message:"OverRefund"}
}



/**
 * Sales history a Till reports to the Capital vault for underwriting.
 */
export interface SalesStats {
  /**
 * Number of periods in the window that had at least one sale.
 */
active_periods: u32;
  /**
 * Index of the current period (`ledger timestamp / period length`).
 */
current_period: u64;
  /**
 * Sum of sales over the requested window of periods (including the current one).
 */
total: i128;
}

export interface Client {
  /**
   * Construct and simulate a pay transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Checkout: `payer` pays `amount` for `order_id`. Returns the part of the
   * payment that went to repaying the merchant's advance.
   */
  pay: ({payer, order_id, amount}: {payer: string, order_id: u64, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a idle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Accounted, un-invested balance.
   */
  idle: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a name transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  name: (options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a pool transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  pool: (options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a sync transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Accounts for tokens sent straight to the till (wallet transfers,
   * transfers to per-order muxed addresses). Anyone may call it. Returns
   * the newly accounted amount.
   */
  sync: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a order transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  order: ({order_id}: {order_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Order>>>

  /**
   * Construct and simulate a token transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  token: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a refund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Merchant refunds `amount` of order `order_id` to the customer who paid
   * it (partial refunds allowed, up to what was paid). The refund comes out
   * of the merchant's balance (pulled from the yield pool if needed) and is
   * taken off that period's sales, so refunded sales don't count towards an
   * advance. Advance repayment already made from the order stays repaid.
   */
  refund: ({order_id, amount}: {order_id: u64, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a balance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Total merchant balance: idle + invested. (New money not yet synced is
   * excluded until `sync` splits it.)
   */
  balance: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a capital transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  capital: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a pay_tip transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Checkout with a tip: `payer` pays `amount + tip` for `order_id`. The
   * tip is recorded separately but is income like the rest, so the advance
   * repayment share applies to the whole payment.
   */
  pay_tip: ({payer, order_id, amount, tip}: {payer: string, order_id: u64, amount: i128, tip: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a version transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Interface version (2: tips, refunds, shop name).
   */
  version: (options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a invested transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Current value of the till's position in the yield pool.
   */
  invested: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a merchant transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  merchant: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a sales_in transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Sales in a given period.
   */
  sales_in: ({period}: {period: u64}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a set_name transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Merchant sets the shop name shown on payment pages and receipts.
   */
  set_name: ({name}: {name: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a withdraw transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Merchant withdraws `amount` to `to`, pulling from the yield pool if needed.
   */
  withdraw: ({to, amount}: {to: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a keep_idle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  keep_idle: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a rebalance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Moves idle balance above the merchant's `keep_idle` into the yield pool,
   * or pulls from the pool to refill it. Anyone may call it (the keeper does).
   */
  rebalance: (options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a period_secs transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  period_secs: (options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a sales_stats transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Sales over the last `window` periods, including the current one.
   */
  sales_stats: ({window}: {window: u32}, options?: MethodOptions) => Promise<AssembledTransaction<SalesStats>>

  /**
   * Construct and simulate a set_keep_idle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Merchant sets how much to keep liquid in the till; the rest of the idle
   * balance is moved into the yield pool by [`Till::rebalance`].
   */
  set_keep_idle: ({keep_idle}: {keep_idle: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {merchant, token, capital, pool, period_secs}: {merchant: string, token: string, capital: string, pool: Option<string>, period_secs: u64},
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy({merchant, token, capital, pool, period_secs}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAABQAAAAAAAAAAAAAABFBhaWQAAAABAAAABHBhaWQAAAAFAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAABAAAAAAAAAAVwYXllcgAAAAAAABMAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAAAAAAN0aXAAAAAACwAAAAAAAAAAAAAABnJlcGFpZAAAAAAACwAAAAAAAAAC",
        "AAAAAQAAAChBIHBhaWQgb3JkZXIsIHJlY29yZGVkIGJ5IFtgVGlsbDo6cGF5YF0uAAAAAAAAAAVPcmRlcgAAAAAAAAYAAAAmUHJpY2Ugb2YgdGhlIG9yZGVyLCBleGNsdWRpbmcgdGhlIHRpcC4AAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABXBheWVyAAAAAAAAEwAAAC9Ub3RhbCByZWZ1bmRlZCBzbyBmYXIgKGF0IG1vc3QgYGFtb3VudCArIHRpcGApLgAAAAAIcmVmdW5kZWQAAAALAAAARFBhcnQgb2YgYGFtb3VudCArIHRpcGAgdGhhdCB3ZW50IHRvIHJlcGF5aW5nIHRoZSBtZXJjaGFudCdzIGFkdmFuY2UuAAAABnJlcGFpZAAAAAAACwAAAAAAAAAJdGltZXN0YW1wAAAAAAAABgAAAAAAAAADdGlwAAAAAAs=",
        "AAAABQAAAAAAAAAAAAAACERpdmVzdGVkAAAAAQAAAAhkaXZlc3RlZAAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACEludmVzdGVkAAAAAQAAAAhpbnZlc3RlZAAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACFJlY2VpdmVkAAAAAQAAAAhyZWNlaXZlZAAAAAIAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAAAAAABnJlcGFpZAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACFJlZnVuZGVkAAAAAQAAAAhyZWZ1bmRlZAAAAAMAAAAAAAAACG9yZGVyX2lkAAAABgAAAAEAAAAAAAAAAnRvAAAAAAATAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABAAAAAAAAAAAAAAACVRpbGxFcnJvcgAAAAAAAAgAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAABAAAAAAAAABBPcmRlckFscmVhZHlQYWlkAAAAAgAAAAAAAAARSW5zdWZmaWNpZW50RnVuZHMAAAAAAAADAAAAAAAAAAtOb1lpZWxkUG9vbAAAAAAEAAAAAAAAAA1JbnZhbGlkV2luZG93AAAAAAAABQAAAAAAAAANSW52YWxpZENvbmZpZwAAAAAAAAYAAAAAAAAADU9yZGVyTm90Rm91bmQAAAAAAAAHAAAAAAAAAApPdmVyUmVmdW5kAAAAAAAI",
        "AAAABQAAAAAAAAAAAAAACVdpdGhkcmF3bgAAAAAAAAEAAAAJd2l0aGRyYXduAAAAAAAAAgAAAAAAAAACdG8AAAAAABMAAAABAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==",
        "AAAAAAAAAH1DaGVja291dDogYHBheWVyYCBwYXlzIGBhbW91bnRgIGZvciBgb3JkZXJfaWRgLiBSZXR1cm5zIHRoZSBwYXJ0IG9mIHRoZQpwYXltZW50IHRoYXQgd2VudCB0byByZXBheWluZyB0aGUgbWVyY2hhbnQncyBhZHZhbmNlLgAAAAAAAANwYXkAAAAAAwAAAAAAAAAFcGF5ZXIAAAAAAAATAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAABmFtb3VudAAAAAAACwAAAAEAAAAL",
        "AAAAAAAAAB9BY2NvdW50ZWQsIHVuLWludmVzdGVkIGJhbGFuY2UuAAAAAARpZGxlAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAAEbmFtZQAAAAAAAAABAAAD6AAAABA=",
        "AAAAAAAAAAAAAAAEcG9vbAAAAAAAAAABAAAD6AAAABM=",
        "AAAAAAAAAKFBY2NvdW50cyBmb3IgdG9rZW5zIHNlbnQgc3RyYWlnaHQgdG8gdGhlIHRpbGwgKHdhbGxldCB0cmFuc2ZlcnMsCnRyYW5zZmVycyB0byBwZXItb3JkZXIgbXV4ZWQgYWRkcmVzc2VzKS4gQW55b25lIG1heSBjYWxsIGl0LiBSZXR1cm5zCnRoZSBuZXdseSBhY2NvdW50ZWQgYW1vdW50LgAAAAAAAARzeW5jAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAAFb3JkZXIAAAAAAAABAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAABAAAD6AAAB9AAAAAFT3JkZXIAAAA=",
        "AAAAAAAAAAAAAAAFdG9rZW4AAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAWNNZXJjaGFudCByZWZ1bmRzIGBhbW91bnRgIG9mIG9yZGVyIGBvcmRlcl9pZGAgdG8gdGhlIGN1c3RvbWVyIHdobyBwYWlkCml0IChwYXJ0aWFsIHJlZnVuZHMgYWxsb3dlZCwgdXAgdG8gd2hhdCB3YXMgcGFpZCkuIFRoZSByZWZ1bmQgY29tZXMgb3V0Cm9mIHRoZSBtZXJjaGFudCdzIGJhbGFuY2UgKHB1bGxlZCBmcm9tIHRoZSB5aWVsZCBwb29sIGlmIG5lZWRlZCkgYW5kIGlzCnRha2VuIG9mZiB0aGF0IHBlcmlvZCdzIHNhbGVzLCBzbyByZWZ1bmRlZCBzYWxlcyBkb24ndCBjb3VudCB0b3dhcmRzIGFuCmFkdmFuY2UuIEFkdmFuY2UgcmVwYXltZW50IGFscmVhZHkgbWFkZSBmcm9tIHRoZSBvcmRlciBzdGF5cyByZXBhaWQuAAAAAAZyZWZ1bmQAAAAAAAIAAAAAAAAACG9yZGVyX2lkAAAABgAAAAAAAAAGYW1vdW50AAAAAAALAAAAAA==",
        "AAAAAAAAAGdUb3RhbCBtZXJjaGFudCBiYWxhbmNlOiBpZGxlICsgaW52ZXN0ZWQuIChOZXcgbW9uZXkgbm90IHlldCBzeW5jZWQgaXMKZXhjbHVkZWQgdW50aWwgYHN5bmNgIHNwbGl0cyBpdC4pAAAAAAdiYWxhbmNlAAAAAAAAAAABAAAACw==",
        "AAAAAAAAAAAAAAAHY2FwaXRhbAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAALlDaGVja291dCB3aXRoIGEgdGlwOiBgcGF5ZXJgIHBheXMgYGFtb3VudCArIHRpcGAgZm9yIGBvcmRlcl9pZGAuIFRoZQp0aXAgaXMgcmVjb3JkZWQgc2VwYXJhdGVseSBidXQgaXMgaW5jb21lIGxpa2UgdGhlIHJlc3QsIHNvIHRoZSBhZHZhbmNlCnJlcGF5bWVudCBzaGFyZSBhcHBsaWVzIHRvIHRoZSB3aG9sZSBwYXltZW50LgAAAAAAAAdwYXlfdGlwAAAAAAQAAAAAAAAABXBheWVyAAAAAAAAEwAAAAAAAAAIb3JkZXJfaWQAAAAGAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAA3RpcAAAAAALAAAAAQAAAAs=",
        "AAAAAAAAADBJbnRlcmZhY2UgdmVyc2lvbiAoMjogdGlwcywgcmVmdW5kcywgc2hvcCBuYW1lKS4AAAAHdmVyc2lvbgAAAAAAAAAAAQAAAAQ=",
        "AAAAAAAAADdDdXJyZW50IHZhbHVlIG9mIHRoZSB0aWxsJ3MgcG9zaXRpb24gaW4gdGhlIHlpZWxkIHBvb2wuAAAAAAhpbnZlc3RlZAAAAAAAAAABAAAACw==",
        "AAAAAAAAAAAAAAAIbWVyY2hhbnQAAAAAAAAAAQAAABM=",
        "AAAAAAAAABhTYWxlcyBpbiBhIGdpdmVuIHBlcmlvZC4AAAAIc2FsZXNfaW4AAAABAAAAAAAAAAZwZXJpb2QAAAAAAAYAAAABAAAACw==",
        "AAAAAAAAAEBNZXJjaGFudCBzZXRzIHRoZSBzaG9wIG5hbWUgc2hvd24gb24gcGF5bWVudCBwYWdlcyBhbmQgcmVjZWlwdHMuAAAACHNldF9uYW1lAAAAAQAAAAAAAAAEbmFtZQAAABAAAAAA",
        "AAAAAAAAAEtNZXJjaGFudCB3aXRoZHJhd3MgYGFtb3VudGAgdG8gYHRvYCwgcHVsbGluZyBmcm9tIHRoZSB5aWVsZCBwb29sIGlmIG5lZWRlZC4AAAAACHdpdGhkcmF3AAAAAgAAAAAAAAACdG8AAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAA=",
        "AAAAAAAAAAAAAAAJa2VlcF9pZGxlAAAAAAAAAAAAAAEAAAAL",
        "AAAAAAAAAJNNb3ZlcyBpZGxlIGJhbGFuY2UgYWJvdmUgdGhlIG1lcmNoYW50J3MgYGtlZXBfaWRsZWAgaW50byB0aGUgeWllbGQgcG9vbCwKb3IgcHVsbHMgZnJvbSB0aGUgcG9vbCB0byByZWZpbGwgaXQuIEFueW9uZSBtYXkgY2FsbCBpdCAodGhlIGtlZXBlciBkb2VzKS4AAAAACXJlYmFsYW5jZQAAAAAAAAAAAAAA",
        "AAAAAAAAAAAAAAALcGVyaW9kX3NlY3MAAAAAAAAAAAEAAAAG",
        "AAAAAAAAAEBTYWxlcyBvdmVyIHRoZSBsYXN0IGB3aW5kb3dgIHBlcmlvZHMsIGluY2x1ZGluZyB0aGUgY3VycmVudCBvbmUuAAAAC3NhbGVzX3N0YXRzAAAAAAEAAAAAAAAABndpbmRvdwAAAAAABAAAAAEAAAfQAAAAClNhbGVzU3RhdHMAAA==",
        "AAAAAAAAANdgcG9vbGAgaXMgdGhlIEJsZW5kIHBvb2wgdXNlZCBmb3IgeWllbGQgKG9yIGBOb25lYCB0byBrZWVwIGV2ZXJ5dGhpbmcgaWRsZSkuCmBwZXJpb2Rfc2Vjc2AgaXMgdGhlIGxlbmd0aCBvZiBvbmUgc2FsZXMgcGVyaW9kIHVzZWQgZm9yIHVuZGVyd3JpdGluZwoob25lIHdlZWsgaW4gcHJvZHVjdGlvbjsgdGhlIGRlbW8gZGVwbG95bWVudCB1c2VzIGEgc2hvcnRlciBwZXJpb2QpLgAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAUAAAAAAAAACG1lcmNoYW50AAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAdjYXBpdGFsAAAAABMAAAAAAAAABHBvb2wAAAPoAAAAEwAAAAAAAAALcGVyaW9kX3NlY3MAAAAABgAAAAA=",
        "AAAAAAAAAIRNZXJjaGFudCBzZXRzIGhvdyBtdWNoIHRvIGtlZXAgbGlxdWlkIGluIHRoZSB0aWxsOyB0aGUgcmVzdCBvZiB0aGUgaWRsZQpiYWxhbmNlIGlzIG1vdmVkIGludG8gdGhlIHlpZWxkIHBvb2wgYnkgW2BUaWxsOjpyZWJhbGFuY2VgXS4AAAANc2V0X2tlZXBfaWRsZQAAAAAAAAEAAAAAAAAACWtlZXBfaWRsZQAAAAAAAAsAAAAA",
        "AAAAAQAAAENTYWxlcyBoaXN0b3J5IGEgVGlsbCByZXBvcnRzIHRvIHRoZSBDYXBpdGFsIHZhdWx0IGZvciB1bmRlcndyaXRpbmcuAAAAAAAAAAAKU2FsZXNTdGF0cwAAAAAAAwAAADtOdW1iZXIgb2YgcGVyaW9kcyBpbiB0aGUgd2luZG93IHRoYXQgaGFkIGF0IGxlYXN0IG9uZSBzYWxlLgAAAAAOYWN0aXZlX3BlcmlvZHMAAAAAAAQAAABBSW5kZXggb2YgdGhlIGN1cnJlbnQgcGVyaW9kIChgbGVkZ2VyIHRpbWVzdGFtcCAvIHBlcmlvZCBsZW5ndGhgKS4AAAAAAAAOY3VycmVudF9wZXJpb2QAAAAAAAYAAABOU3VtIG9mIHNhbGVzIG92ZXIgdGhlIHJlcXVlc3RlZCB3aW5kb3cgb2YgcGVyaW9kcyAoaW5jbHVkaW5nIHRoZSBjdXJyZW50IG9uZSkuAAAAAAAFdG90YWwAAAAAAAAL" ]),
      options
    )
  }
  public readonly fromJSON = {
    pay: this.txFromJSON<i128>,
        idle: this.txFromJSON<i128>,
        name: this.txFromJSON<Option<string>>,
        pool: this.txFromJSON<Option<string>>,
        sync: this.txFromJSON<i128>,
        order: this.txFromJSON<Option<Order>>,
        token: this.txFromJSON<string>,
        refund: this.txFromJSON<null>,
        balance: this.txFromJSON<i128>,
        capital: this.txFromJSON<string>,
        pay_tip: this.txFromJSON<i128>,
        version: this.txFromJSON<u32>,
        invested: this.txFromJSON<i128>,
        merchant: this.txFromJSON<string>,
        sales_in: this.txFromJSON<i128>,
        set_name: this.txFromJSON<null>,
        withdraw: this.txFromJSON<null>,
        keep_idle: this.txFromJSON<i128>,
        rebalance: this.txFromJSON<null>,
        period_secs: this.txFromJSON<u64>,
        sales_stats: this.txFromJSON<SalesStats>,
        set_keep_idle: this.txFromJSON<null>
  }
}