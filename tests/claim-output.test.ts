import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { assert, expect } from "chai";
import {
  PositionContext,
  WSOL_MINT,
  createPosition,
  runDcaCycle,
} from "./fixtures/setup";
import { setLamports, skipTime } from "./fixtures/surfpool";

async function setupAndAccumulate(): Promise<PositionContext> {
  const ctx = await createPosition({
    amountPerCycle: 1_000_000n,
    intervalSeconds: 10n,
    totalCycles: 2n,
  });
  await skipTime(ctx.connection, 20);
  await runDcaCycle(ctx);
  return ctx;
}

describe("claim_output", () => {
  it("happy path — drains output vault to owner ATA", async () => {
    const ctx = await setupAndAccumulate();
    const preVault = (await getAccount(ctx.connection, ctx.outputVault)).amount;
    expect(preVault > 0n).to.be.true;

    await ctx.program.methods
      .claimOutput()
      .accountsPartial({ owner: ctx.user.publicKey, position: ctx.position })
      .signers([ctx.user])
      .rpc();

    const postVault = (await getAccount(ctx.connection, ctx.outputVault))
      .amount;
    const postOwner = (await getAccount(ctx.connection, ctx.ownerOutputAta))
      .amount;
    expect(postVault.toString()).to.equal("0");
    expect(postOwner.toString()).to.equal(preVault.toString());
  });

  it("rejects non-owner signer", async () => {
    const ctx = await setupAndAccumulate();
    const attacker = Keypair.generate();
    await setLamports(ctx.connection, attacker.publicKey, 1_000_000_000n);

    try {
      await ctx.program.methods
        .claimOutput()
        .accountsPartial({
          owner: attacker.publicKey,
          position: ctx.position,
          ownerOutputAta: getAssociatedTokenAddressSync(
            WSOL_MINT,
            attacker.publicKey,
          ),
        })
        .signers([attacker])
        .rpc();
      assert.fail("expected has_one failure");
    } catch (e: any) {
      expect(String(e)).to.match(/ConstraintHasOne|has_one/i);
    }
  });

  it("is a no-op when output_vault is empty", async () => {
    const ctx = await createPosition({
      amountPerCycle: 1_000_000n,
      minOutPerCycle: 0n,
      intervalSeconds: 60n,
      totalCycles: 1n,
    });
    await ctx.program.methods
      .claimOutput()
      .accountsPartial({ owner: ctx.user.publicKey, position: ctx.position })
      .signers([ctx.user])
      .rpc();
  });
});
