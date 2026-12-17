// RPC helpers the generated clients don't cover: token reads (the Stellar Asset
// Contract has no wasm spec), classic account setup for demo wallets, and
// submitting classic transactions.
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { DEPLOYMENT, FRIENDBOT_URL, NETWORK_PASSPHRASE, RPC_URL } from "./config";

export const server = new rpc.Server(RPC_URL);

/** Any valid account works as the source of a simulation. */
const SIM_SOURCE = "GC6MHGKZRT54JAY3VOTRKFYLT3VEO5E7SWNAVZCSYXXWCPPP5LNGB3TY";

export async function read<T>(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<T> {
  const tx = new TransactionBuilder(new Account(SIM_SOURCE, "0"), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  if (!sim.result) throw new Error(`${method} returned nothing`);
  return scValToNative(sim.result.retval) as T;
}

export async function tokenBalance(holder: string, token = DEPLOYMENT.token): Promise<bigint> {
  try {
    return BigInt(await read<bigint>(token, "balance", [new Address(holder).toScVal()]));
  } catch {
    return 0n; // e.g. missing trustline
  }
}

/** The classic asset behind a token contract ("CODE:ISSUER"), if any. Defaults to the deployment's token. */
const assetCache = new Map<string, Asset | null>();
export async function tokenAsset(token = DEPLOYMENT.token): Promise<Asset | null> {
  if (assetCache.has(token)) return assetCache.get(token)!;
  const name = await read<string>(token, "name");
  const [code, issuer] = name.split(":");
  const asset = issuer ? new Asset(code, issuer) : null;
  assetCache.set(token, asset);
  return asset;
}

export async function accountExists(address: string): Promise<boolean> {
  try {
    await server.getAccount(address);
    return true;
  } catch {
    return false;
  }
}

export async function friendbot(address: string): Promise<void> {
  const r = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(address)}`);
  if (!r.ok && !(await accountExists(address))) throw new Error("Testnet faucet (friendbot) failed");
}

/** Contract accounts (C...) hold any token without a trustline. */
export async function hasTrustline(address: string, token = DEPLOYMENT.token): Promise<boolean> {
  if (address.startsWith("C")) return true;
  const asset = await tokenAsset(token);
  if (!asset) return true;
  const r = await fetch(
    `https://horizon-testnet.stellar.org/accounts/${address}`,
  );
  if (!r.ok) return false;
  const j = await r.json();
  return (j.balances as { asset_code?: string; asset_issuer?: string }[]).some(
    (b) => b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer(),
  );
}

/** Builds, signs and submits a classic transaction with one operation. */
export async function submitClassic(
  source: string,
  op: xdr.Operation,
  sign: (xdr: string) => Promise<string>,
): Promise<string> {
  const account = await server.getAccount(source);
  const tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const signed = TransactionBuilder.fromXDR(await sign(tx.toXDR()), NETWORK_PASSPHRASE);
  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR") throw new Error("Transaction rejected");
  const res = await server.pollTransaction(sent.hash);
  if (res.status !== "SUCCESS") throw new Error(`Transaction ${res.status}`);
  return sent.hash;
}

export async function addTrustline(
  address: string,
  sign: (xdr: string) => Promise<string>,
  token = DEPLOYMENT.token,
) {
  const asset = await tokenAsset(token);
  if (!asset) return;
  await submitClassic(address, Operation.changeTrust({ asset }), sign);
}
