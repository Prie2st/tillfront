// Version-agnostic reads of a till. Tills keep the code they were opened with,
// so older tills (v1) have no tips, refunds or shop name. These helpers read
// without the generated client's type spec, so both versions decode.
import { nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { read, server } from "./chain";
import { DEPLOYMENT } from "./config";

export interface TillInfo {
  version: number;
  name: string | null;
}

const infoCache = new Map<string, TillInfo>();
export async function tillInfo(tillId: string, fresh = false): Promise<TillInfo> {
  if (!fresh && infoCache.has(tillId)) return infoCache.get(tillId)!;
  const version = await read<number>(tillId, "version").catch(() => 1);
  const name = version >= 2 ? ((await read<string | null>(tillId, "name").catch(() => null)) ?? null) : null;
  const info = { version: Number(version), name };
  infoCache.set(tillId, info);
  return info;
}

export interface OrderInfo {
  payer: string;
  amount: bigint;
  tip: bigint;
  repaid: bigint;
  refunded: bigint;
  timestamp: number;
}

export async function readOrder(tillId: string, orderId: bigint): Promise<OrderInfo | null> {
  const o = await read<Record<string, unknown> | null>(tillId, "order", [nativeToScVal(orderId, { type: "u64" })]);
  if (!o) return null;
  return {
    payer: String(o.payer),
    amount: BigInt(o.amount as bigint),
    tip: BigInt((o.tip as bigint) ?? 0n),
    repaid: BigInt(o.repaid as bigint),
    refunded: BigInt((o.refunded as bigint) ?? 0n),
    timestamp: Number(o.timestamp),
  };
}

// ------------------------------------------------------------------ history

export type TillEvent =
  | { kind: "paid"; order: bigint; payer: string; amount: bigint; tip: bigint; repaid: bigint }
  | { kind: "received"; amount: bigint; repaid: bigint }
  | { kind: "refunded"; order: bigint; to: string; amount: bigint }
  | { kind: "withdrawn"; to: string; amount: bigint }
  | { kind: "invested"; amount: bigint }
  | { kind: "divested"; amount: bigint };

export type Dated<T> = T & { ledger: number; time: Date; tx: string };

/** RPC keeps about 7 days of events; older history needs an indexer. */
const RETENTION_LEDGERS = 120_000;

/** Ledgers per getEvents query: the RPC scans a bounded range per request. */
const WINDOW = 10_000;

/** Where a history came from: our indexer (complete) or the public RPC (about 7 days). */
export type HistorySource = "indexer" | "rpc";

interface IndexedEvent {
  ledger: number;
  time: string;
  tx: string;
  kind: string;
  data: Record<string, string | number | null>;
}

function fromIndexed(e: IndexedEvent): Dated<TillEvent> | null {
  const d = e.data;
  const n = (k: string) => BigInt(String(d[k] ?? 0));
  const meta = { ledger: e.ledger, time: new Date(e.time), tx: e.tx };
  switch (e.kind) {
    case "paid":
      return { kind: "paid", order: n("order_id"), payer: String(d.payer), amount: n("amount"), tip: n("tip"), repaid: n("repaid"), ...meta };
    case "received":
      return { kind: "received", amount: n("amount"), repaid: n("repaid"), ...meta };
    case "refunded":
      return { kind: "refunded", order: n("order_id"), to: String(d.to), amount: n("amount"), ...meta };
    case "withdrawn":
      return { kind: "withdrawn", to: String(d.to), amount: n("amount"), ...meta };
    case "invested":
      return { kind: "invested", amount: n("amount"), ...meta };
    case "divested":
      return { kind: "divested", amount: n("amount"), ...meta };
    default:
      return null;
  }
}

/**
 * The till's events, oldest first. Uses our indexer (`/api/tills/:id/events`)
 * for everything it has stored, then the public RPC for the few ledgers it
 * hasn't reached yet. Without the indexer, falls back to the RPC alone, which
 * only reaches back about 7 days.
 */
export async function tillHistory(tillId: string): Promise<Dated<TillEvent>[]> {
  return (await tillHistoryWithSource(tillId)).events;
}

export async function tillHistoryWithSource(
  tillId: string,
): Promise<{ events: Dated<TillEvent>[]; source: HistorySource }> {
  try {
    const r = await fetch(`/api/tills/${tillId}/events`);
    if (r.ok) {
      const j = (await r.json()) as { indexedLedger: number; events: IndexedEvent[] };
      if (j.indexedLedger > 0) {
        const stored = j.events.map(fromIndexed).filter((e): e is Dated<TillEvent> => !!e);
        const tail = await rpcHistory(tillId, j.indexedLedger + 1);
        return { events: [...stored, ...tail], source: "indexer" };
      }
    }
  } catch {
    // no API: fall through to the RPC
  }
  return { events: await rpcHistory(tillId), source: "rpc" };
}

/** Events straight from the RPC, from `fromLedger` (default: as far back as it keeps). */
async function rpcHistory(tillId: string, fromLedger?: number, max = 2000): Promise<Dated<TillEvent>[]> {
  const latest = (await server.getLatestLedger()).sequence;
  const first = Math.max(fromLedger ?? 0, DEPLOYMENT.startLedger ?? 0, latest - RETENTION_LEDGERS + 100);
  const out: Dated<TillEvent>[] = [];
  for (let from = first; from <= latest && out.length < max; from += WINDOW) {
    const to = Math.min(from + WINDOW, latest + 1);
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const req = {
        filters: [{ type: "contract" as const, contractIds: [tillId] }],
        limit: 200,
        ...(cursor ? { cursor } : { startLedger: from, endLedger: to }),
      } as rpc.Api.GetEventsRequest;
      const r = await server.getEvents(req);
      for (const e of r.events) {
        if (e.ledger >= to) continue;
        const ev = parse(e.topic, e.value);
        if (ev) out.push({ ...ev, ledger: e.ledger, time: new Date(e.ledgerClosedAt), tx: e.txHash });
      }
      if (r.events.length < 200) break;
      cursor = r.cursor;
    }
  }
  return out;
}

function parse(topic: xdr.ScVal[], value: xdr.ScVal): TillEvent | null {
  const name = scValToNative(topic[0]);
  const d = scValToNative(value) as Record<string, unknown>;
  const n = (k: string) => BigInt((d?.[k] as bigint | number | undefined) ?? 0);
  switch (name) {
    case "paid":
      return { kind: "paid", order: BigInt(scValToNative(topic[1])), payer: String(d.payer), amount: n("amount"), tip: n("tip"), repaid: n("repaid") };
    case "received":
      return { kind: "received", amount: n("amount"), repaid: n("repaid") };
    case "refunded":
      return { kind: "refunded", order: BigInt(scValToNative(topic[1])), to: String(d.to), amount: n("amount") };
    case "withdrawn":
      return { kind: "withdrawn", to: String(scValToNative(topic[1])), amount: n("amount") };
    case "invested":
      return { kind: "invested", amount: n("amount") };
    case "divested":
      return { kind: "divested", amount: n("amount") };
    default:
      return null;
  }
}

/** CSV of the till's history for a bookkeeper. Amounts in USDC. */
export function historyCsv(tillId: string, events: Dated<TillEvent>[]): string {
  const f = (v: bigint) => (Number(v) / 1e7).toFixed(2);
  const rows: (string | number)[][] = [
    ["date_utc", "type", "order_id", "counterparty", "amount_usdc", "tip_usdc", "advance_repayment_usdc", "transaction", "till"],
  ];
  for (const e of events) {
    const base = [e.time.toISOString()];
    switch (e.kind) {
      case "paid":
        rows.push([...base, "sale", e.order.toString(), e.payer, f(e.amount), f(e.tip), f(e.repaid), e.tx, tillId]);
        break;
      case "received":
        rows.push([...base, "transfer_in", "", "", f(e.amount), "0.00", f(e.repaid), e.tx, tillId]);
        break;
      case "refunded":
        rows.push([...base, "refund", e.order.toString(), e.to, "-" + f(e.amount), "0.00", "0.00", e.tx, tillId]);
        break;
      case "withdrawn":
        rows.push([...base, "withdrawal", "", e.to, "-" + f(e.amount), "0.00", "0.00", e.tx, tillId]);
        break;
      case "invested":
        rows.push([...base, "moved_to_yield", "", "", f(e.amount), "0.00", "0.00", e.tx, tillId]);
        break;
      case "divested":
        rows.push([...base, "moved_from_yield", "", "", f(e.amount), "0.00", "0.00", e.tx, tillId]);
        break;
    }
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n");
}

export function download(filename: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
