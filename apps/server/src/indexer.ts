// Event indexer.
//
// The public Stellar RPC only keeps about 7 days of contract events. This
// follows the deployment as it goes and keeps every event in SQLite, so a
// till's sales history, receipts and CSV exports aren't limited to a week.
//
// It walks the ledgers in windows. In each window it first reads the Factory,
// the Capital vault and the USDC swap (a `till_created` event adds a till to
// the watch list), then every known till, at most 25 per RPC request (5
// filters x 5 contracts). Events are stored once (keyed by the RPC event id)
// with topic and data fields flattened into one JSON object.
//
// If the indexer was stopped for longer than the RPC keeps events, it can't
// recover what fell out of the window; it records the gap and moves on.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

export interface IndexerConfig {
  server: rpc.Server;
  dbPath: string;
  startLedger: number;
  factory: string;
  capital: string;
  /** Other contracts to record (e.g. the testnet USDC swap). */
  extra: string[];
  /** Ledgers per RPC request window. */
  window?: number;
  pollMs?: number;
}

/** Fields that an event carries as topics (after its name), per event name. */
const TOPIC_FIELDS: Record<string, string[]> = {
  // till
  paid: ["order_id"],
  refunded: ["order_id"],
  withdrawn: ["to"],
  received: [],
  invested: [],
  divested: [],
  // capital
  deposit: ["lp"],
  withdraw: ["lp"],
  advance: ["till"],
  repayment: ["till"],
  repaid_in_full: ["till"],
  written_off: ["till"],
  // factory
  till_created: ["merchant"],
  // usdc swap
  swapped: ["user"],
};

export interface StoredEvent {
  id: string;
  ledger: number;
  time: string;
  tx: string;
  contract: string;
  kind: string;
  /** Topic and data fields; i128/u64 values as decimal strings. */
  data: Record<string, string | number | boolean | null>;
}

const MAX_IDS = 5; // contract ids per filter
const MAX_FILTERS = 5; // filters per request

export class Indexer {
  readonly db: DatabaseSync;
  private stopped = false;
  private lastError: string | null = null;

  constructor(private cfg: IndexerConfig) {
    mkdirSync(dirname(cfg.dbPath), { recursive: true });
    this.db = new DatabaseSync(cfg.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tills (id TEXT PRIMARY KEY, merchant TEXT NOT NULL, ledger INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        ledger INTEGER NOT NULL,
        time TEXT NOT NULL,
        tx TEXT NOT NULL,
        contract TEXT NOT NULL,
        kind TEXT NOT NULL,
        subject TEXT,
        data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_contract ON events (contract, ledger);
      CREATE INDEX IF NOT EXISTS events_subject ON events (subject, ledger);
      CREATE TABLE IF NOT EXISTS gaps (from_ledger INTEGER NOT NULL, to_ledger INTEGER NOT NULL);
    `);
    // A new deployment (e.g. after a testnet reset) starts a fresh index.
    if (this.meta("factory") && this.meta("factory") !== cfg.factory) {
      this.db.exec("DELETE FROM events; DELETE FROM tills; DELETE FROM gaps; DELETE FROM meta;");
    }
    this.setMeta("factory", cfg.factory);
  }

  private meta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }
  private setMeta(key: string, value: string) {
    this.db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  /** Last ledger fully indexed (0 if none). */
  indexedLedger(): number {
    return Number(this.meta("indexed") ?? 0);
  }

  tills(): { id: string; merchant: string; ledger: number }[] {
    return this.db.prepare("SELECT id, merchant, ledger FROM tills ORDER BY ledger").all() as {
      id: string;
      merchant: string;
      ledger: number;
    }[];
  }

  status() {
    const events = (this.db.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n;
    const gaps = this.db.prepare("SELECT from_ledger AS fromLedger, to_ledger AS toLedger FROM gaps").all();
    return {
      indexedLedger: this.indexedLedger(),
      startLedger: this.cfg.startLedger,
      tills: this.tills().length,
      events,
      gaps,
      lastError: this.lastError,
    };
  }

  /** Events emitted by `contract`, oldest first, optionally after a ledger. */
  eventsOf(contract: string, opts: { afterLedger?: number; limit?: number } = {}): StoredEvent[] {
    const rows = this.db
      .prepare(
        "SELECT id, ledger, time, tx, contract, kind, data FROM events WHERE contract = ? AND ledger > ? ORDER BY ledger, id LIMIT ?",
      )
      .all(contract, opts.afterLedger ?? 0, opts.limit ?? 10_000) as (Omit<StoredEvent, "data"> & { data: string })[];
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }

  /** Newest events of the given kinds from `contract`. */
  latestOf(contract: string, kinds: string[], limit = 50): StoredEvent[] {
    const marks = kinds.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `SELECT id, ledger, time, tx, contract, kind, data FROM events WHERE contract = ? AND kind IN (${marks}) ORDER BY ledger DESC, id DESC LIMIT ?`,
      )
      .all(contract, ...kinds, limit) as (Omit<StoredEvent, "data"> & { data: string })[];
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }

  /** Sales, tips and refunds per till, from the stored events. */
  tillTotals(): { till: string; merchant: string; sales: string; tips: string; refunds: string; orders: number }[] {
    const out = [];
    for (const t of this.tills()) {
      let sales = 0n;
      let tips = 0n;
      let refunds = 0n;
      let orders = 0;
      for (const e of this.eventsOf(t.id)) {
        if (e.kind === "paid") {
          sales += BigInt(String(e.data.amount ?? 0)) + BigInt(String(e.data.tip ?? 0));
          tips += BigInt(String(e.data.tip ?? 0));
          orders++;
        } else if (e.kind === "received") sales += BigInt(String(e.data.amount ?? 0));
        else if (e.kind === "refunded") refunds += BigInt(String(e.data.amount ?? 0));
      }
      out.push({ till: t.id, merchant: t.merchant, sales: sales.toString(), tips: tips.toString(), refunds: refunds.toString(), orders });
    }
    return out;
  }

  stop() {
    this.stopped = true;
  }

  /** Runs until stopped: catches up as fast as the RPC allows, then polls. */
  async run() {
    while (!this.stopped) {
      try {
        const caughtUp = await this.step();
        this.lastError = null;
        if (caughtUp) await sleep(this.cfg.pollMs ?? 5000);
      } catch (e) {
        this.lastError = (e as Error).message?.slice(0, 300) ?? String(e);
        console.error("indexer:", this.lastError);
        await sleep(10_000);
      }
    }
  }

  /** Indexes the next window. Returns true when caught up with the network. */
  async step(): Promise<boolean> {
    const s = this.cfg.server;
    const latest = (await s.getLatestLedger()).sequence;
    let from = Math.max(this.indexedLedger() + 1, this.cfg.startLedger);
    if (from > latest) return true;

    const oldest = (await s.getHealth()).oldestLedger ?? from;
    if (from < oldest) {
      // Down for longer than the RPC keeps events: those ledgers are lost to us.
      if (this.indexedLedger() > 0) {
        this.db.prepare("INSERT INTO gaps (from_ledger, to_ledger) VALUES (?, ?)").run(from, oldest - 1);
        console.warn(`indexer: ledgers ${from}-${oldest - 1} are no longer on the RPC; recorded as a gap`);
      }
      from = oldest;
    }
    const to = Math.min(from + (this.cfg.window ?? 10_000) - 1, latest);

    // 1. Deployment contracts (discovers new tills).
    const core = [this.cfg.factory, this.cfg.capital, ...this.cfg.extra].filter(Boolean);
    const coreEvents = await this.fetch(core, from, to);
    // 2. Every known till, including ones created in this window.
    this.storeAll(coreEvents);
    const tills = this.tills().map((t) => t.id);
    const tillEvents: rpc.Api.EventResponse[] = [];
    for (let i = 0; i < tills.length; i += MAX_IDS * MAX_FILTERS) {
      tillEvents.push(...(await this.fetch(tills.slice(i, i + MAX_IDS * MAX_FILTERS), from, to)));
    }
    this.db.exec("BEGIN");
    try {
      this.storeAll(tillEvents, false);
      this.setMeta("indexed", String(to));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    if (coreEvents.length + tillEvents.length > 0) {
      console.log(`indexer: ledgers ${from}-${to}: ${coreEvents.length + tillEvents.length} events, ${tills.length} tills`);
    }
    return to === latest;
  }

  /** All events of `ids` in ledgers [from, to]. */
  private async fetch(ids: string[], from: number, to: number): Promise<rpc.Api.EventResponse[]> {
    if (ids.length === 0) return [];
    const filters: rpc.Api.EventFilter[] = [];
    for (let i = 0; i < ids.length; i += MAX_IDS) filters.push({ type: "contract", contractIds: ids.slice(i, i + MAX_IDS) });
    const out: rpc.Api.EventResponse[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 1000; page++) {
      const r = await this.cfg.server.getEvents(
        (cursor
          ? { filters, cursor, limit: 1000 }
          : { filters, startLedger: from, endLedger: to + 1, limit: 1000 }) as rpc.Api.GetEventsRequest,
      );
      out.push(...r.events.filter((e) => e.ledger >= from && e.ledger <= to));
      if (r.events.length < 1000) break;
      cursor = r.cursor;
    }
    return out;
  }

  private storeAll(events: rpc.Api.EventResponse[], tx = true) {
    if (events.length === 0) return;
    const insert = this.db.prepare(
      "INSERT OR IGNORE INTO events (id, ledger, time, tx, contract, kind, subject, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const addTill = this.db.prepare("INSERT OR IGNORE INTO tills (id, merchant, ledger) VALUES (?, ?, ?)");
    if (tx) this.db.exec("BEGIN");
    try {
      for (const e of events) {
        const contract = e.contractId?.contractId() ?? "";
        const kind = String(scValToNative(e.topic[0]));
        const data = flatten(kind, e.topic, e.value);
        const subject = (data.till ?? data.lp ?? data.to ?? data.merchant ?? data.user ?? null) as string | null;
        insert.run(e.id, e.ledger, e.ledgerClosedAt, e.txHash, contract, kind, subject, JSON.stringify(data));
        if (kind === "till_created" && contract === this.cfg.factory && typeof data.till === "string") {
          addTill.run(data.till, String(data.merchant), e.ledger);
        }
      }
      if (tx) this.db.exec("COMMIT");
    } catch (err) {
      if (tx) this.db.exec("ROLLBACK");
      throw err;
    }
  }
}

function plain(v: unknown): string | number | boolean | null {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") return v;
  if (v === null || v === undefined) return null;
  return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
}

/** Topic fields (by name) + data fields of an event, as plain JSON values. */
function flatten(kind: string, topic: xdr.ScVal[], value: xdr.ScVal): StoredEvent["data"] {
  const out: StoredEvent["data"] = {};
  const names = TOPIC_FIELDS[kind] ?? [];
  topic.slice(1).forEach((t, i) => {
    out[names[i] ?? `topic${i + 1}`] = plain(scValToNative(t));
  });
  const d = scValToNative(value) as unknown;
  if (d && typeof d === "object" && !Array.isArray(d)) {
    for (const [k, v] of Object.entries(d as Record<string, unknown>)) out[k] = plain(v);
  } else {
    out.value = plain(d);
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
