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





export interface Config {
  /**
 * Flat fee charged on an advance, in bps of the principal.
 */
fee_bps: u32;
  /**
 * Advance limit as a share of sales over `window_periods`, in bps.
 */
limit_bps: u32;
  /**
 * Absolute cap on a single advance.
 */
max_advance: i128;
  /**
 * Minimum number of periods with sales inside the window to qualify.
 */
min_active_periods: u32;
  /**
 * Share of each incoming till payment that goes to repayment, in bps.
 */
repay_bps: u32;
  /**
 * Number of sales periods (including the current one) used for underwriting.
 */
window_periods: u32;
}


/**
 * An open advance.
 */
export interface Advance {
  fee: i128;
  principal: i128;
  repaid: i128;
  started_at: u64;
}





/**
 * Per-till record kept by the vault.
 */
export interface TillRecord {
  /**
 * Set when an advance was written off; blocks new advances.
 */
blocked: boolean;
  /**
 * Advances repaid in full.
 */
completed: u32;
}


export const CapitalError = {
  1: {message:"InvalidAmount"},
  2: {message:"InvalidConfig"},
  3: {message:"NotRegistered"},
  4: {message:"AlreadyRegistered"},
  5: {message:"AdvanceOpen"},
  6: {message:"NoAdvance"},
  7: {message:"OverLimit"},
  8: {message:"InsufficientLiquidity"},
  9: {message:"InsufficientShares"},
  10: {message:"Blocked"},
  11: {message:"Overpayment"},
  12: {message:"FactoryNotSet"}
}



export interface Client {
  /**
   * Construct and simulate a cash transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  cash: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a owed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Remaining amount `till` owes (principal + fee - repaid), 0 if none.
   */
  owed: ({till}: {till: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  admin: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a limit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * How much `till` can draw right now (0 if not eligible).
   */
  limit: ({till}: {till: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a repay transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Anyone (usually the merchant) can pay down an advance directly.
   */
  repay: ({from, till, amount}: {from: string, till: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a token transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  token: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  config: (options?: MethodOptions) => Promise<AssembledTransaction<Config>>

  /**
   * Construct and simulate a shares transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  shares: ({lp}: {lp: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a advance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  advance: ({till}: {till: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Advance>>>

  /**
   * Construct and simulate a deposit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * LP deposits `amount` of the vault token and receives shares.
   */
  deposit: ({lp, amount}: {lp: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a factory transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  factory: (options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a value_of transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Token value of `lp`'s shares at the current share price.
   */
  value_of: ({lp}: {lp: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a withdraw transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * LP burns `shares` and receives their value in tokens (cash only).
   */
  withdraw: ({lp, shares}: {lp: string, shares: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a repay_bps transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  repay_bps: (options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a write_off transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Writes off a till's open advance (e.g. after it stopped selling). The
   * unpaid principal becomes a loss for LPs and the till is blocked from
   * new advances.
   */
  write_off: ({till}: {till: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a receivable transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Outstanding principal across all open advances.
   */
  receivable: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a set_config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_config: ({config}: {config: Config}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a set_factory transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * One-time link to the Factory that deploys tills.
   */
  set_factory: ({factory}: {factory: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a till_record transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  till_record: ({till}: {till: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<TillRecord>>>

  /**
   * Construct and simulate a total_assets transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Cash in the vault + outstanding principal of open advances.
   */
  total_assets: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a total_shares transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  total_shares: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a register_till transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Called by the Factory for every till it deploys.
   */
  register_till: ({till}: {till: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a request_advance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The merchant who owns `till` draws an advance of `amount`. Paid to the
   * merchant's own address (not to the till, so it isn't counted as a sale).
   */
  request_advance: ({till, amount}: {till: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Advance>>

  /**
   * Construct and simulate a record_repayment transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Called by a registered till right after it transferred `amount` here.
   */
  record_repayment: ({till, amount}: {till: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin, token, config}: {admin: string, token: string, config: Config},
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
    return ContractClient.deploy({admin, token, config}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAABkNvbmZpZwAAAAAABgAAADhGbGF0IGZlZSBjaGFyZ2VkIG9uIGFuIGFkdmFuY2UsIGluIGJwcyBvZiB0aGUgcHJpbmNpcGFsLgAAAAdmZWVfYnBzAAAAAAQAAABAQWR2YW5jZSBsaW1pdCBhcyBhIHNoYXJlIG9mIHNhbGVzIG92ZXIgYHdpbmRvd19wZXJpb2RzYCwgaW4gYnBzLgAAAAlsaW1pdF9icHMAAAAAAAAEAAAAIUFic29sdXRlIGNhcCBvbiBhIHNpbmdsZSBhZHZhbmNlLgAAAAAAAAttYXhfYWR2YW5jZQAAAAALAAAAQk1pbmltdW0gbnVtYmVyIG9mIHBlcmlvZHMgd2l0aCBzYWxlcyBpbnNpZGUgdGhlIHdpbmRvdyB0byBxdWFsaWZ5LgAAAAAAEm1pbl9hY3RpdmVfcGVyaW9kcwAAAAAABAAAAENTaGFyZSBvZiBlYWNoIGluY29taW5nIHRpbGwgcGF5bWVudCB0aGF0IGdvZXMgdG8gcmVwYXltZW50LCBpbiBicHMuAAAAAAlyZXBheV9icHMAAAAAAAAEAAAASk51bWJlciBvZiBzYWxlcyBwZXJpb2RzIChpbmNsdWRpbmcgdGhlIGN1cnJlbnQgb25lKSB1c2VkIGZvciB1bmRlcndyaXRpbmcuAAAAAAAOd2luZG93X3BlcmlvZHMAAAAAAAQ=",
        "AAAAAQAAABBBbiBvcGVuIGFkdmFuY2UuAAAAAAAAAAdBZHZhbmNlAAAAAAQAAAAAAAAAA2ZlZQAAAAALAAAAAAAAAAlwcmluY2lwYWwAAAAAAAALAAAAAAAAAAZyZXBhaWQAAAAAAAsAAAAAAAAACnN0YXJ0ZWRfYXQAAAAAAAY=",
        "AAAABQAAAAAAAAAAAAAACFdpdGhkcmV3AAAAAQAAAAh3aXRoZHJhdwAAAAMAAAAAAAAAAmxwAAAAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAAAAAAGc2hhcmVzAAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACURlcG9zaXRlZAAAAAAAAAEAAAAHZGVwb3NpdAAAAAADAAAAAAAAAAJscAAAAAAAEwAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAAAAAABnNoYXJlcwAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACVJlcGF5bWVudAAAAAAAAAEAAAAJcmVwYXltZW50AAAAAAAAAwAAAAAAAAAEdGlsbAAAABMAAAABAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAAAAAAlyZW1haW5pbmcAAAAAAAALAAAAAAAAAAI=",
        "AAAAAQAAACJQZXItdGlsbCByZWNvcmQga2VwdCBieSB0aGUgdmF1bHQuAAAAAAAAAAAAClRpbGxSZWNvcmQAAAAAAAIAAAA5U2V0IHdoZW4gYW4gYWR2YW5jZSB3YXMgd3JpdHRlbiBvZmY7IGJsb2NrcyBuZXcgYWR2YW5jZXMuAAAAAAAAB2Jsb2NrZWQAAAAAAQAAABhBZHZhbmNlcyByZXBhaWQgaW4gZnVsbC4AAAAJY29tcGxldGVkAAAAAAAABA==",
        "AAAABQAAAAAAAAAAAAAACldyaXR0ZW5PZmYAAAAAAAEAAAALd3JpdHRlbl9vZmYAAAAAAgAAAAAAAAAEdGlsbAAAABMAAAABAAAAAAAAAA5wcmluY2lwYWxfbG9zdAAAAAAACwAAAAAAAAAC",
        "AAAABAAAAAAAAAAAAAAADENhcGl0YWxFcnJvcgAAAAwAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAABAAAAAAAAAA1JbnZhbGlkQ29uZmlnAAAAAAAAAgAAAAAAAAANTm90UmVnaXN0ZXJlZAAAAAAAAAMAAAAAAAAAEUFscmVhZHlSZWdpc3RlcmVkAAAAAAAABAAAAAAAAAALQWR2YW5jZU9wZW4AAAAABQAAAAAAAAAJTm9BZHZhbmNlAAAAAAAABgAAAAAAAAAJT3ZlckxpbWl0AAAAAAAABwAAAAAAAAAVSW5zdWZmaWNpZW50TGlxdWlkaXR5AAAAAAAACAAAAAAAAAASSW5zdWZmaWNpZW50U2hhcmVzAAAAAAAJAAAAAAAAAAdCbG9ja2VkAAAAAAoAAAAAAAAAC092ZXJwYXltZW50AAAAAAsAAAAAAAAADUZhY3RvcnlOb3RTZXQAAAAAAAAM",
        "AAAABQAAAAAAAAAAAAAADFJlcGFpZEluRnVsbAAAAAEAAAAOcmVwYWlkX2luX2Z1bGwAAAAAAAMAAAAAAAAABHRpbGwAAAATAAAAAQAAAAAAAAAJcHJpbmNpcGFsAAAAAAAACwAAAAAAAAAAAAAAA2ZlZQAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADUFkdmFuY2VJc3N1ZWQAAAAAAAABAAAAB2FkdmFuY2UAAAAABAAAAAAAAAAEdGlsbAAAABMAAAABAAAAAAAAAAhtZXJjaGFudAAAABMAAAAAAAAAAAAAAAlwcmluY2lwYWwAAAAAAAALAAAAAAAAAAAAAAADZmVlAAAAAAsAAAAAAAAAAg==",
        "AAAAAAAAAAAAAAAEY2FzaAAAAAAAAAABAAAACw==",
        "AAAAAAAAAENSZW1haW5pbmcgYW1vdW50IGB0aWxsYCBvd2VzIChwcmluY2lwYWwgKyBmZWUgLSByZXBhaWQpLCAwIGlmIG5vbmUuAAAAAARvd2VkAAAAAQAAAAAAAAAEdGlsbAAAABMAAAABAAAACw==",
        "AAAAAAAAAAAAAAAFYWRtaW4AAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAADdIb3cgbXVjaCBgdGlsbGAgY2FuIGRyYXcgcmlnaHQgbm93ICgwIGlmIG5vdCBlbGlnaWJsZSkuAAAAAAVsaW1pdAAAAAAAAAEAAAAAAAAABHRpbGwAAAATAAAAAQAAAAs=",
        "AAAAAAAAAD9BbnlvbmUgKHVzdWFsbHkgdGhlIG1lcmNoYW50KSBjYW4gcGF5IGRvd24gYW4gYWR2YW5jZSBkaXJlY3RseS4AAAAABXJlcGF5AAAAAAAAAwAAAAAAAAAEZnJvbQAAABMAAAAAAAAABHRpbGwAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAA",
        "AAAAAAAAAAAAAAAFdG9rZW4AAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAAAAAAAGY29uZmlnAAAAAAAAAAAAAQAAB9AAAAAGQ29uZmlnAAA=",
        "AAAAAAAAAAAAAAAGc2hhcmVzAAAAAAABAAAAAAAAAAJscAAAAAAAEwAAAAEAAAAL",
        "AAAAAAAAAAAAAAAHYWR2YW5jZQAAAAABAAAAAAAAAAR0aWxsAAAAEwAAAAEAAAPoAAAH0AAAAAdBZHZhbmNlAA==",
        "AAAAAAAAADxMUCBkZXBvc2l0cyBgYW1vdW50YCBvZiB0aGUgdmF1bHQgdG9rZW4gYW5kIHJlY2VpdmVzIHNoYXJlcy4AAAAHZGVwb3NpdAAAAAACAAAAAAAAAAJscAAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAHZmFjdG9yeQAAAAAAAAAAAQAAA+gAAAAT",
        "AAAAAAAAADhUb2tlbiB2YWx1ZSBvZiBgbHBgJ3Mgc2hhcmVzIGF0IHRoZSBjdXJyZW50IHNoYXJlIHByaWNlLgAAAAh2YWx1ZV9vZgAAAAEAAAAAAAAAAmxwAAAAAAATAAAAAQAAAAs=",
        "AAAAAAAAAEFMUCBidXJucyBgc2hhcmVzYCBhbmQgcmVjZWl2ZXMgdGhlaXIgdmFsdWUgaW4gdG9rZW5zIChjYXNoIG9ubHkpLgAAAAAAAAh3aXRoZHJhdwAAAAIAAAAAAAAAAmxwAAAAAAATAAAAAAAAAAZzaGFyZXMAAAAAAAsAAAABAAAACw==",
        "AAAAAAAAAAAAAAAJcmVwYXlfYnBzAAAAAAAAAAAAAAEAAAAE",
        "AAAAAAAAAJhXcml0ZXMgb2ZmIGEgdGlsbCdzIG9wZW4gYWR2YW5jZSAoZS5nLiBhZnRlciBpdCBzdG9wcGVkIHNlbGxpbmcpLiBUaGUKdW5wYWlkIHByaW5jaXBhbCBiZWNvbWVzIGEgbG9zcyBmb3IgTFBzIGFuZCB0aGUgdGlsbCBpcyBibG9ja2VkIGZyb20KbmV3IGFkdmFuY2VzLgAAAAl3cml0ZV9vZmYAAAAAAAABAAAAAAAAAAR0aWxsAAAAEwAAAAA=",
        "AAAAAAAAAC9PdXRzdGFuZGluZyBwcmluY2lwYWwgYWNyb3NzIGFsbCBvcGVuIGFkdmFuY2VzLgAAAAAKcmVjZWl2YWJsZQAAAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAAKc2V0X2NvbmZpZwAAAAAAAQAAAAAAAAAGY29uZmlnAAAAAAfQAAAABkNvbmZpZwAAAAAAAA==",
        "AAAAAAAAADBPbmUtdGltZSBsaW5rIHRvIHRoZSBGYWN0b3J5IHRoYXQgZGVwbG95cyB0aWxscy4AAAALc2V0X2ZhY3RvcnkAAAAAAQAAAAAAAAAHZmFjdG9yeQAAAAATAAAAAA==",
        "AAAAAAAAAAAAAAALdGlsbF9yZWNvcmQAAAAAAQAAAAAAAAAEdGlsbAAAABMAAAABAAAD6AAAB9AAAAAKVGlsbFJlY29yZAAA",
        "AAAAAAAAADtDYXNoIGluIHRoZSB2YXVsdCArIG91dHN0YW5kaW5nIHByaW5jaXBhbCBvZiBvcGVuIGFkdmFuY2VzLgAAAAAMdG90YWxfYXNzZXRzAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAAMdG90YWxfc2hhcmVzAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAMAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAZjb25maWcAAAAAB9AAAAAGQ29uZmlnAAAAAAAA",
        "AAAAAAAAADBDYWxsZWQgYnkgdGhlIEZhY3RvcnkgZm9yIGV2ZXJ5IHRpbGwgaXQgZGVwbG95cy4AAAANcmVnaXN0ZXJfdGlsbAAAAAAAAAEAAAAAAAAABHRpbGwAAAATAAAAAA==",
        "AAAAAAAAAI9UaGUgbWVyY2hhbnQgd2hvIG93bnMgYHRpbGxgIGRyYXdzIGFuIGFkdmFuY2Ugb2YgYGFtb3VudGAuIFBhaWQgdG8gdGhlCm1lcmNoYW50J3Mgb3duIGFkZHJlc3MgKG5vdCB0byB0aGUgdGlsbCwgc28gaXQgaXNuJ3QgY291bnRlZCBhcyBhIHNhbGUpLgAAAAAPcmVxdWVzdF9hZHZhbmNlAAAAAAIAAAAAAAAABHRpbGwAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAH0AAAAAdBZHZhbmNlAA==",
        "AAAAAAAAAEVDYWxsZWQgYnkgYSByZWdpc3RlcmVkIHRpbGwgcmlnaHQgYWZ0ZXIgaXQgdHJhbnNmZXJyZWQgYGFtb3VudGAgaGVyZS4AAAAAAAAQcmVjb3JkX3JlcGF5bWVudAAAAAIAAAAAAAAABHRpbGwAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAA" ]),
      options
    )
  }
  public readonly fromJSON = {
    cash: this.txFromJSON<i128>,
        owed: this.txFromJSON<i128>,
        admin: this.txFromJSON<string>,
        limit: this.txFromJSON<i128>,
        repay: this.txFromJSON<null>,
        token: this.txFromJSON<string>,
        config: this.txFromJSON<Config>,
        shares: this.txFromJSON<i128>,
        advance: this.txFromJSON<Option<Advance>>,
        deposit: this.txFromJSON<i128>,
        factory: this.txFromJSON<Option<string>>,
        value_of: this.txFromJSON<i128>,
        withdraw: this.txFromJSON<i128>,
        repay_bps: this.txFromJSON<u32>,
        write_off: this.txFromJSON<null>,
        receivable: this.txFromJSON<i128>,
        set_config: this.txFromJSON<null>,
        set_factory: this.txFromJSON<null>,
        till_record: this.txFromJSON<Option<TillRecord>>,
        total_assets: this.txFromJSON<i128>,
        total_shares: this.txFromJSON<i128>,
        register_till: this.txFromJSON<null>,
        request_advance: this.txFromJSON<Advance>,
        record_repayment: this.txFromJSON<null>
  }
}