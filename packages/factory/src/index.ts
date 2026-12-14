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





export const FactoryError = {
  1: {message:"AlreadyHasTill"}
}


export interface FactoryConfig {
  capital: string;
  period_secs: u64;
  pool: Option<string>;
  till_wasm_hash: Buffer;
  token: string;
}

export interface Client {
  /**
   * Construct and simulate a config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  config: (options?: MethodOptions) => Promise<AssembledTransaction<FactoryConfig>>

  /**
   * Construct and simulate a till_of transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  till_of: ({merchant}: {merchant: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a set_config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Admin can point new tills at a new Till version, pool or period length.
   * Existing tills are not affected.
   */
  set_config: ({config}: {config: FactoryConfig}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a till_count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  till_count: (options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a create_till transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Deploys a Till for `merchant` and registers it with the Capital vault.
   */
  create_till: ({merchant}: {merchant: string}, options?: MethodOptions) => Promise<AssembledTransaction<string>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin, config}: {admin: string, config: FactoryConfig},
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
    return ContractClient.deploy({admin, config}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAABQAAAAAAAAAAAAAAC1RpbGxDcmVhdGVkAAAAAAEAAAAMdGlsbF9jcmVhdGVkAAAAAgAAAAAAAAAIbWVyY2hhbnQAAAATAAAAAQAAAAAAAAAEdGlsbAAAABMAAAAAAAAAAg==",
        "AAAABAAAAAAAAAAAAAAADEZhY3RvcnlFcnJvcgAAAAEAAAAAAAAADkFscmVhZHlIYXNUaWxsAAAAAAAB",
        "AAAAAQAAAAAAAAAAAAAADUZhY3RvcnlDb25maWcAAAAAAAAFAAAAAAAAAAdjYXBpdGFsAAAAABMAAAAAAAAAC3BlcmlvZF9zZWNzAAAAAAYAAAAAAAAABHBvb2wAAAPoAAAAEwAAAAAAAAAOdGlsbF93YXNtX2hhc2gAAAAAA+4AAAAgAAAAAAAAAAV0b2tlbgAAAAAAABM=",
        "AAAAAAAAAAAAAAAGY29uZmlnAAAAAAAAAAAAAQAAB9AAAAANRmFjdG9yeUNvbmZpZwAAAA==",
        "AAAAAAAAAAAAAAAHdGlsbF9vZgAAAAABAAAAAAAAAAhtZXJjaGFudAAAABMAAAABAAAD6AAAABM=",
        "AAAAAAAAAGhBZG1pbiBjYW4gcG9pbnQgbmV3IHRpbGxzIGF0IGEgbmV3IFRpbGwgdmVyc2lvbiwgcG9vbCBvciBwZXJpb2QgbGVuZ3RoLgpFeGlzdGluZyB0aWxscyBhcmUgbm90IGFmZmVjdGVkLgAAAApzZXRfY29uZmlnAAAAAAABAAAAAAAAAAZjb25maWcAAAAAB9AAAAANRmFjdG9yeUNvbmZpZwAAAAAAAAA=",
        "AAAAAAAAAAAAAAAKdGlsbF9jb3VudAAAAAAAAAAAAAEAAAAE",
        "AAAAAAAAAEZEZXBsb3lzIGEgVGlsbCBmb3IgYG1lcmNoYW50YCBhbmQgcmVnaXN0ZXJzIGl0IHdpdGggdGhlIENhcGl0YWwgdmF1bHQuAAAAAAALY3JlYXRlX3RpbGwAAAAAAQAAAAAAAAAIbWVyY2hhbnQAAAATAAAAAQAAABM=",
        "AAAAAAAAAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAIAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAGY29uZmlnAAAAAAfQAAAADUZhY3RvcnlDb25maWcAAAAAAAAA" ]),
      options
    )
  }
  public readonly fromJSON = {
    config: this.txFromJSON<FactoryConfig>,
        till_of: this.txFromJSON<Option<string>>,
        set_config: this.txFromJSON<null>,
        till_count: this.txFromJSON<u32>,
        create_till: this.txFromJSON<string>
  }
}