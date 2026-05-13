import { Connection, PublicKey } from "@solana/web3.js";

export const rpcCall = async (
  rpcEndpoint: string,
  method: string,
  params: unknown,
) => {
  const res = await fetch(rpcEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body: any = await res.json();
  if (body?.error) {
    throw new Error(
      `${method} failed: ${body.error.message ?? JSON.stringify(body.error)}`,
    );
  }
  return body.result;
};

// Anchor to chain time, not wall-clock - past time-travels make them drift, and surfpool refuses to go backwards.
export const skipTime = async (connection: Connection, seconds: number) => {
  const slot = await connection.getSlot();
  const chainSec = await connection.getBlockTime(slot);
  const wallSec = Math.floor(Date.now() / 1000);
  const baseSec = Math.max(chainSec ?? 0, wallSec);
  const targetMs = (baseSec + seconds) * 1000;
  await rpcCall(connection.rpcEndpoint, "surfnet_timeTravel", [
    { absoluteTimestamp: targetMs },
  ]);
};

// Surfpool's serde wants u64 as JSON numbers, not strings. All test fixtures fit safely in Number.
const toU64Number = (n: bigint): number => {
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`u64 ${n} exceeds Number.MAX_SAFE_INTEGER`);
  }
  return Number(n);
};

export const setTokenBalance = async (
  connection: Connection,
  owner: PublicKey,
  mint: PublicKey,
  amount: bigint,
) => {
  await rpcCall(connection.rpcEndpoint, "surfnet_setTokenAccount", [
    owner.toBase58(),
    mint.toBase58(),
    { amount: toU64Number(amount) },
  ]);
};

export const setLamports = async (
  connection: Connection,
  pubkey: PublicKey,
  lamports: bigint,
) => {
  await rpcCall(connection.rpcEndpoint, "surfnet_setAccount", [
    pubkey.toBase58(),
    { lamports: toU64Number(lamports) },
  ]);
};
