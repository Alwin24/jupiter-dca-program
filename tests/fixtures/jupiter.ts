import * as anchor from "@coral-xyz/anchor";
import {
  AddressLookupTableAccount,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { AccountMeta, Signer } from "@solana/web3.js";

const BASE = "https://api.jup.ag/swap/v2";

function apiKey(): string {
  const key = process.env.JUPITER_API_KEY;
  if (!key || key.length === 0) {
    throw new Error("JUPITER_API_KEY env var is required.");
  }
  return key;
}

interface ApiInstruction {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
  data: string;
}

export interface JupiterBuildResponse {
  swapInstruction: ApiInstruction;
  addressesByLookupTableAddress: Record<string, string[]> | null;
}

// One-shot Jupiter swap build. `taker` is the position PDA (signs inside the program),
// and `destinationTokenAccount` pins output to our vault.
export async function buildJupiterSwap(opts: {
  inputMint: PublicKey;
  outputMint: PublicKey;
  amount: bigint;
  taker: PublicKey;
  destinationTokenAccount?: PublicKey;
  slippageBps?: number;
  maxAccounts?: number;
}): Promise<JupiterBuildResponse> {
  const qs = new URLSearchParams({
    inputMint: opts.inputMint.toBase58(),
    outputMint: opts.outputMint.toBase58(),
    amount: opts.amount.toString(),
    taker: opts.taker.toBase58(),
    slippageBps: String(opts.slippageBps ?? 50),
    maxAccounts: String(opts.maxAccounts ?? 32),
    wrapAndUnwrapSol: "false",
    dexes: "Meteora,Meteora DAMM v2"
  });
  if (opts.destinationTokenAccount) {
    qs.set("destinationTokenAccount", opts.destinationTokenAccount.toBase58());
  }
  const res = await fetch(`${BASE}/build?${qs.toString()}`, {
    headers: { "x-api-key": apiKey() },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `Jupiter /swap/v2/build failed: HTTP ${res.status}: ${body}`,
    );
  }
  return (await res.json()) as JupiterBuildResponse;
}

// The position PDA signs inside the program via invoke_signed, so strip its
// signer flag on the outer tx. Everything else keeps Jupiter's flags.
export function decodeSwapIx(
  build: JupiterBuildResponse,
  position: PublicKey,
): {
  remainingAccounts: AccountMeta[];
  data: Buffer;
} {
  const accounts: AccountMeta[] = build.swapInstruction.accounts.map((a) => {
    const pubkey = new PublicKey(a.pubkey);
    if (pubkey.equals(position)) {
      return { pubkey, isWritable: true, isSigner: false };
    }
    return { pubkey, isWritable: a.isWritable, isSigner: a.isSigner };
  });
  const data = Buffer.from(build.swapInstruction.data, "base64");
  return { remainingAccounts: accounts, data };
}

export const getAddressLookupTableAccounts = async (
  keys: string[],
  connection: Connection,
): Promise<AddressLookupTableAccount[]> => {
  if (keys.length === 0) return [];
  const infos = await connection.getMultipleAccountsInfo(
    keys.map((k) => new PublicKey(k)),
  );
  return infos.reduce((acc, info, i) => {
    if (info) {
      acc.push(
        new AddressLookupTableAccount({
          key: new PublicKey(keys[i]),
          state: AddressLookupTableAccount.deserialize(info.data),
        }),
      );
    }
    return acc;
  }, [] as AddressLookupTableAccount[]);
};

// v0 tx with Jupiter's ALTs - routes routinely touch 30-50 accounts, well past the legacy limit.
export const sendV0WithJupiterAlts = async (params: {
  connection: Connection;
  payer: Signer;
  instructions: TransactionInstruction[];
  build: JupiterBuildResponse;
  additionalSigners?: Signer[];
}): Promise<string> => {
  const altKeys = Object.keys(params.build.addressesByLookupTableAddress ?? {});
  const lookupTables = await getAddressLookupTableAccounts(
    altKeys,
    params.connection,
  );
  const latest = await params.connection.getLatestBlockhash();
  const message = new TransactionMessage({
    payerKey: params.payer.publicKey,
    recentBlockhash: latest.blockhash,
    instructions: params.instructions,
  }).compileToV0Message(lookupTables);
  const tx = new VersionedTransaction(message);
  tx.sign([params.payer, ...(params.additionalSigners ?? [])]);
  const sig = await params.connection.sendTransaction(tx);
  await params.connection.confirmTransaction(
    {
      signature: sig,
      blockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight,
    },
    "confirmed",
  );
  return sig;
};

// Anchor's .rpc() wraps errors but raw sendTransaction doesn't - this digs the code out of the logs.
export function parseAnchorErrorCode(e: any): string | undefined {
  const logs: string[] = e?.logs ?? e?.transactionLogs ?? [];
  const ae = anchor.AnchorError.parse(logs);
  return ae?.error?.errorCode?.code;
}
