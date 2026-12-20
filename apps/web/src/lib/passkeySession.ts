import { IndexedDBStorage, type StoredSession } from "smart-account-kit";
import type { Role } from "./wallet";

const databases: Record<Role, string> = {
  merchant: "tillfront.passkey.merchant",
  customer: "tillfront.passkey.customer",
  lender: "tillfront.passkey.lender",
};

// The SDK has one current session per database. Keep verified credentials in
// its usual store, but don't let a checkout replace the merchant's session.
export class PasskeyStorage extends IndexedDBStorage {
  private sessions: IndexedDBStorage;

  constructor(role: Role, private remember = true) {
    super();
    this.sessions = new IndexedDBStorage(databases[role]);
  }

  override getSession() {
    return this.sessions.getSession();
  }

  override saveSession(session: StoredSession) {
    return this.remember ? this.sessions.saveSession(session) : this.clearSession();
  }

  override clearSession() {
    return this.sessions.clearSession();
  }

  // Carry over a matching pre-upgrade session without extending its lifetime.
  // The SDK must still verify the wallet on Stellar before it can be opened.
  async canRestore(address: string) {
    let session = await this.getSession();
    if (!session) {
      const legacy = await super.getSession();
      if (!legacy || legacy.contractId !== address) return false;
      await this.sessions.saveSession(legacy);
      await super.clearSession();
      session = legacy;
    }
    if (session.contractId !== address) return false;
    if (typeof session.expiresAt !== "number" || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) {
      await this.clearSession();
      return false;
    }
    return true;
  }

  override async close() {
    await Promise.all([this.sessions.close(), super.close()]);
  }
}

export async function clearPasskeySessions() {
  for (const name of Object.values(databases)) {
    const sessions = new IndexedDBStorage(name);
    try {
      await sessions.clearSession();
      if (await sessions.getSession()) throw new Error("Wallet storage is still in use");
    } finally {
      await sessions.close();
    }
  }
}
