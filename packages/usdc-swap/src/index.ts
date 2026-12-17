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





export const SwapError = {
  1: {message:"InvalidAmount"},
  2: {message:"InsufficientReserve"}
}

export interface Client {
  /**
   * Construct and simulate a pay transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Swaps `amount`, then pays order `order_id` at `till`. Returns what the
   * till sent to the vault as advance repayment.
   */
  pay: ({payer, till, order_id, amount}: {payer: string, till: string, order_id: u64, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a swap transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Swaps `amount` 1:1.
   */
  swap: ({user, amount}: {user: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a deposit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Swaps `amount`, then deposits it in the Capital vault. Returns shares.
   */
  deposit: ({lp, capital, amount}: {lp: string, capital: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a pay_tip transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Swaps `amount + tip`, then pays order `order_id` with a tip (tills v2+).
   */
  pay_tip: ({payer, till, order_id, amount, tip}: {payer: string, till: string, order_id: u64, amount: i128, tip: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a reserve transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Till tokens available to swap out.
   */
  reserve: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a to_token transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  to_token: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a withdraw transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Admin: takes tokens out of the contract (either token).
   */
  withdraw: ({token, to, amount}: {token: string, to: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a from_token transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  from_token: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin, from, to}: {admin: string, from: string, to: string},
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
    return ContractClient.deploy({admin, from, to}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAABQAAAAAAAAAAAAAAB1N3YXBwZWQAAAAAAQAAAAdzd2FwcGVkAAAAAAIAAAAAAAAABHVzZXIAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABAAAAAAAAAAAAAAACVN3YXBFcnJvcgAAAAAAAAIAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAABAAAAAAAAABNJbnN1ZmZpY2llbnRSZXNlcnZlAAAAAAI=",
        "AAAAAAAAAHNTd2FwcyBgYW1vdW50YCwgdGhlbiBwYXlzIG9yZGVyIGBvcmRlcl9pZGAgYXQgYHRpbGxgLiBSZXR1cm5zIHdoYXQgdGhlCnRpbGwgc2VudCB0byB0aGUgdmF1bHQgYXMgYWR2YW5jZSByZXBheW1lbnQuAAAAAANwYXkAAAAABAAAAAAAAAAFcGF5ZXIAAAAAAAATAAAAAAAAAAR0aWxsAAAAEwAAAAAAAAAIb3JkZXJfaWQAAAAGAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAACw==",
        "AAAAAAAAABNTd2FwcyBgYW1vdW50YCAxOjEuAAAAAARzd2FwAAAAAgAAAAAAAAAEdXNlcgAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAA=",
        "AAAAAAAAAEZTd2FwcyBgYW1vdW50YCwgdGhlbiBkZXBvc2l0cyBpdCBpbiB0aGUgQ2FwaXRhbCB2YXVsdC4gUmV0dXJucyBzaGFyZXMuAAAAAAAHZGVwb3NpdAAAAAADAAAAAAAAAAJscAAAAAAAEwAAAAAAAAAHY2FwaXRhbAAAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAACw==",
        "AAAAAAAAAEhTd2FwcyBgYW1vdW50ICsgdGlwYCwgdGhlbiBwYXlzIG9yZGVyIGBvcmRlcl9pZGAgd2l0aCBhIHRpcCAodGlsbHMgdjIrKS4AAAAHcGF5X3RpcAAAAAAFAAAAAAAAAAVwYXllcgAAAAAAABMAAAAAAAAABHRpbGwAAAATAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAADdGlwAAAAAAsAAAABAAAACw==",
        "AAAAAAAAACJUaWxsIHRva2VucyBhdmFpbGFibGUgdG8gc3dhcCBvdXQuAAAAAAAHcmVzZXJ2ZQAAAAAAAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAIdG9fdG9rZW4AAAAAAAAAAQAAABM=",
        "AAAAAAAAADdBZG1pbjogdGFrZXMgdG9rZW5zIG91dCBvZiB0aGUgY29udHJhY3QgKGVpdGhlciB0b2tlbikuAAAAAAh3aXRoZHJhdwAAAAMAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAACdG8AAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAA=",
        "AAAAAAAAAAAAAAAKZnJvbV90b2tlbgAAAAAAAAAAAAEAAAAT",
        "AAAAAAAAADxgZnJvbWA6IHRoZSB0b2tlbiBDQ1RQIG1pbnRzLiBgdG9gOiB0aGUgdG9rZW4gdGhlIHRpbGxzIHVzZS4AAAANX19jb25zdHJ1Y3RvcgAAAAAAAAMAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAEZnJvbQAAABMAAAAAAAAAAnRvAAAAAAATAAAAAA==" ]),
      options
    )
  }
  public readonly fromJSON = {
    pay: this.txFromJSON<i128>,
        swap: this.txFromJSON<null>,
        deposit: this.txFromJSON<i128>,
        pay_tip: this.txFromJSON<i128>,
        reserve: this.txFromJSON<i128>,
        to_token: this.txFromJSON<string>,
        withdraw: this.txFromJSON<null>,
        from_token: this.txFromJSON<string>
  }
}