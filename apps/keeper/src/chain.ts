// Small helpers around the Stellar RPC that the generated clients don't cover:
// reading a token balance (the Stellar Asset Contract has no wasm to generate
// a client from) and reading contract events.
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export interface ChainConfig {
  rpcUrl: string;
  networkPassphrase: string;
}

export function server(cfg: ChainConfig): rpc.Server {
  return new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith("http://") });
}

/** Simulates a read-only contract call and returns the decoded result. */
export async function readContract<T>(
  cfg: ChainConfig,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourcePublicKey: string,
): Promise<T> {
  const tx = new TransactionBuilder(new Account(sourcePublicKey, "0"), {
    fee: BASE_FEE,
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server(cfg).simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`${method} on ${contractId} failed: ${sim.error}`);
  }
  if (!sim.result) throw new Error(`${method} on ${contractId} returned nothing`);
  return scValToNative(sim.result.retval) as T;
}

export async function tokenBalance(
  cfg: ChainConfig,
  token: string,
  holder: string,
  sourcePublicKey: string,
): Promise<bigint> {
  const v = await readContract<bigint | number>(
    cfg,
    token,
    "balance",
    [new Address(holder).toScVal()],
    sourcePublicKey,
  );
  return BigInt(v);
}

export interface TillCreatedEvent {
  merchant: string;
  till: string;
  ledger: number;
}

/**
 * Reads `till_created` events emitted by the factory from `startLedger`.
 * Returns the events and the ledger to continue from next time.
 */
export async function tillCreatedEvents(
  cfg: ChainConfig,
  factory: string,
  startLedger: number,
): Promise<{ events: TillCreatedEvent[]; nextLedger: number }> {
  const s = server(cfg);
  const latest = (await s.getLatestLedger()).sequence;
  // RPC only keeps about 7 days of events; never ask for older ledgers.
  const health = await s.getHealth();
  const from = Math.max(startLedger, health.oldestLedger ?? startLedger);
  if (from > latest) return { events: [], nextLedger: startLedger };

  const topic = nativeToScVal("till_created", { type: "symbol" }).toXDR("base64");
  const out: TillCreatedEvent[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await s.getEvents(
      cursor
        ? { cursor, filters: [{ type: "contract", contractIds: [factory], topics: [[topic, "*"]] }], limit: 200 }
        : { startLedger: from, filters: [{ type: "contract", contractIds: [factory], topics: [[topic, "*"]] }], limit: 200 },
    );
    for (const e of page.events) {
      const data = scValToNative(e.value) as { till: string };
      const merchant = scValToNative(e.topic[1]) as string;
      out.push({ merchant, till: data.till, ledger: e.ledger });
    }
    if (page.events.length < 200) break;
    cursor = page.cursor;
  }
  return { events: out, nextLedger: latest + 1 };
}
