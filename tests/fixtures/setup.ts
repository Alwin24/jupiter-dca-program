import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { JupiterDcaProgram } from "../../target/types/jupiter_dca_program";
import { setLamports, setTokenBalance } from "./surfpool";
import {
  buildJupiterSwap,
  decodeSwapIx,
  sendV0WithJupiterAlts,
} from "./jupiter";

export const USDC_MINT = new PublicKey(
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
);
export const WSOL_MINT = new PublicKey(
  "So11111111111111111111111111111111111111112",
);

const POSITION_SEED = Buffer.from("position");

export function getProgram(): Program<JupiterDcaProgram> {
  anchor.setProvider(anchor.AnchorProvider.env());
  return anchor.workspace.jupiterDcaProgram as Program<JupiterDcaProgram>;
}

export function getConnection(): Connection {
  return anchor.AnchorProvider.env().connection;
}

export function derivePosition(
  programId: PublicKey,
  owner: PublicKey,
  nonce: bigint,
): [PublicKey, number] {
  const nonceBuf = Buffer.alloc(8);
  nonceBuf.writeBigUInt64LE(nonce);
  return PublicKey.findProgramAddressSync(
    [POSITION_SEED, owner.toBuffer(), nonceBuf],
    programId,
  );
}

export function deriveVault(authority: PublicKey, mint: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, authority, true);
}

export async function makeFundedUser(
  connection: Connection,
  inputMint: PublicKey,
  inputBalance: bigint,
): Promise<Keypair> {
  const kp = Keypair.generate();
  await setLamports(connection, kp.publicKey, 10n * 1_000_000_000n);
  await setTokenBalance(connection, kp.publicKey, inputMint, inputBalance);
  return kp;
}

// Adds a random tail so back-to-back tests don't collide on (owner, nonce).
export function freshNonce(): bigint {
  return BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
}

export interface PositionContext {
  program: Program<JupiterDcaProgram>;
  connection: Connection;
  user: Keypair;
  position: PublicKey;
  inputVault: PublicKey;
  outputVault: PublicKey;
  ownerInputAta: PublicKey;
  ownerOutputAta: PublicKey;
}

// Funds a user and opens a USDC→SOL DCA position with sensible defaults.
export async function createPosition(
  opts: {
    amountPerCycle?: bigint;
    minOutPerCycle?: bigint;
    intervalSeconds?: bigint;
    totalCycles?: bigint;
    inputBalance?: bigint;
  } = {},
): Promise<PositionContext> {
  const program = getProgram();
  const connection = getConnection();
  const amountPerCycle = opts.amountPerCycle ?? 1_000_000n;
  const totalCycles = opts.totalCycles ?? 3n;
  const user = await makeFundedUser(
    connection,
    USDC_MINT,
    opts.inputBalance ?? amountPerCycle * totalCycles * 2n,
  );
  const nonce = freshNonce();
  const [position] = derivePosition(program.programId, user.publicKey, nonce);

  await program.methods
    .createDca(
      new anchor.BN(nonce.toString()),
      new anchor.BN(amountPerCycle.toString()),
      new anchor.BN((opts.minOutPerCycle ?? 1n).toString()),
      new anchor.BN((opts.intervalSeconds ?? 10n).toString()),
      new anchor.BN(totalCycles.toString()),
    )
    .accounts({
      owner: user.publicKey,
      inputMint: USDC_MINT,
      outputMint: WSOL_MINT,
    })
    .signers([user])
    .rpc();

  return {
    program,
    connection,
    user,
    position,
    inputVault: deriveVault(position, USDC_MINT),
    outputVault: deriveVault(position, WSOL_MINT),
    ownerInputAta: getAssociatedTokenAddressSync(USDC_MINT, user.publicKey),
    ownerOutputAta: getAssociatedTokenAddressSync(WSOL_MINT, user.publicKey),
  };
}

// Pulls a live Jupiter route and runs one execute_swap as a v0 tx with the route's ALTs.
export async function runDcaCycle(
  ctx: PositionContext,
  opts: {
    amountIn?: bigint;
    destinationOverride?: PublicKey;
    slippageBps?: number;
    computeUnits?: number;
  } = {},
) {
  const build = await buildJupiterSwap({
    inputMint: USDC_MINT,
    outputMint: WSOL_MINT,
    amount: opts.amountIn ?? 1_000_000n,
    taker: ctx.position,
    destinationTokenAccount: opts.destinationOverride ?? ctx.outputVault,
    slippageBps: opts.slippageBps ?? 100,
  });
  const { remainingAccounts, data } = decodeSwapIx(build, ctx.position);
  const swapIx = await ctx.program.methods
    .executeSwap(Buffer.from(data))
    .accounts({ keeper: ctx.user.publicKey, position: ctx.position })
    .remainingAccounts(remainingAccounts)
    .instruction();
  await sendV0WithJupiterAlts({
    connection: ctx.connection,
    payer: ctx.user,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({
        units: opts.computeUnits ?? 700_000,
      }),
      swapIx,
    ],
    build,
  });
}
