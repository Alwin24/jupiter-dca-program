import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { getAccount } from "@solana/spl-token";
import { assert, expect } from "chai";
import {
  USDC_MINT,
  WSOL_MINT,
  derivePosition,
  deriveVault,
  freshNonce,
  getConnection,
  getProgram,
  makeFundedUser,
} from "./fixtures/setup";

async function expectCreateDcaError(opts: {
  amountPerCycle: anchor.BN;
  intervalSeconds?: number;
  totalCycles: anchor.BN | number;
  outputMint?: PublicKey;
  inputBalance?: bigint;
  errorCode: string;
}) {
  const program = getProgram();
  const connection = getConnection();
  const user = await makeFundedUser(
    connection,
    USDC_MINT,
    opts.inputBalance ?? 1_000_000n,
  );
  const nonce = freshNonce();
  try {
    await program.methods
      .createDca(
        new anchor.BN(nonce.toString()),
        opts.amountPerCycle,
        new anchor.BN(0),
        new anchor.BN(opts.intervalSeconds ?? 60),
        new anchor.BN(opts.totalCycles),
      )
      .accounts({
        owner: user.publicKey,
        inputMint: USDC_MINT,
        outputMint: opts.outputMint ?? WSOL_MINT,
      })
      .signers([user])
      .rpc();
    assert.fail(`expected ${opts.errorCode}`);
  } catch (e: any) {
    expect(e.error?.errorCode?.code).to.equal(opts.errorCode);
  }
}

describe("create_dca", () => {
  it("happy path — opens a position and funds the input vault", async () => {
    const program = getProgram();
    const connection = getConnection();
    const user = await makeFundedUser(connection, USDC_MINT, 1_000_000_000n);
    const nonce = freshNonce();
    const [position] = derivePosition(program.programId, user.publicKey, nonce);
    const inputVault = deriveVault(position, USDC_MINT);

    const amountPerCycle = 50_000_000n;
    const totalCycles = 5n;

    await program.methods
      .createDca(
        new anchor.BN(nonce.toString()),
        new anchor.BN(amountPerCycle.toString()),
        new anchor.BN(0),
        new anchor.BN(60),
        new anchor.BN(totalCycles.toString()),
      )
      .accounts({
        owner: user.publicKey,
        inputMint: USDC_MINT,
        outputMint: WSOL_MINT,
      })
      .signers([user])
      .rpc();

    const positionAcct = await program.account.position.fetch(position);
    expect(positionAcct.owner.equals(user.publicKey)).to.be.true;
    expect(positionAcct.inputMint.equals(USDC_MINT)).to.be.true;
    expect(positionAcct.outputMint.equals(WSOL_MINT)).to.be.true;
    expect(positionAcct.amountPerCycle.toString()).to.equal(
      amountPerCycle.toString(),
    );
    expect(positionAcct.cyclesRemaining.toString()).to.equal(
      totalCycles.toString(),
    );
    expect(positionAcct.intervalSeconds.toString()).to.equal("60");
    expect(positionAcct.minOutPerCycle.toString()).to.equal("0");
    expect(positionAcct.nonce.toString()).to.equal(nonce.toString());

    const vaultAcct = await getAccount(connection, inputVault);
    expect(vaultAcct.amount.toString()).to.equal(
      (amountPerCycle * totalCycles).toString(),
    );
  });

  it("rejects total_cycles = 0", async () =>
    expectCreateDcaError({
      amountPerCycle: new anchor.BN(10),
      totalCycles: 0,
      errorCode: "InvalidTotalCycles",
    }));

  it("rejects input_mint == output_mint", async () =>
    expectCreateDcaError({
      amountPerCycle: new anchor.BN(10),
      totalCycles: 1,
      outputMint: USDC_MINT,
      errorCode: "SameInputOutputMint",
    }));

  it("rejects amount * cycles overflow", async () =>
    expectCreateDcaError({
      amountPerCycle: new anchor.BN("18446744073709551615"),
      totalCycles: 2,
      inputBalance: 1n,
      errorCode: "MathOverflow",
    }));
});
