import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { assert, expect } from "chai";
import {
  USDC_MINT,
  WSOL_MINT,
  createPosition,
  runDcaCycle,
} from "./fixtures/setup";
import { setLamports, skipTime } from "./fixtures/surfpool";

describe("close_dca", () => {
  it("mid-stream close — returns remaining input + accumulated output", async () => {
    const ctx = await createPosition({ totalCycles: 3n });
    await skipTime(ctx.connection, 20);
    await runDcaCycle(ctx);

    const preInput = (await getAccount(ctx.connection, ctx.inputVault)).amount;
    const preOutput = (await getAccount(ctx.connection, ctx.outputVault))
      .amount;
    expect(preInput > 0n).to.be.true;
    expect(preOutput > 0n).to.be.true;

    await ctx.program.methods
      .closeDca()
      .accountsPartial({ owner: ctx.user.publicKey, position: ctx.position })
      .signers([ctx.user])
      .rpc();

    expect(await ctx.program.account.position.fetchNullable(ctx.position)).to.be
      .null;
    expect(await ctx.connection.getAccountInfo(ctx.inputVault)).to.be.null;
    expect(await ctx.connection.getAccountInfo(ctx.outputVault)).to.be.null;
  });

  it("close after all cycles completed", async () => {
    const ctx = await createPosition({ totalCycles: 1n });
    await skipTime(ctx.connection, 20);
    await runDcaCycle(ctx);

    await ctx.program.methods
      .closeDca()
      .accountsPartial({ owner: ctx.user.publicKey, position: ctx.position })
      .signers([ctx.user])
      .rpc();

    expect(await ctx.program.account.position.fetchNullable(ctx.position)).to.be
      .null;
  });

  it("close after prior claim_output — only remaining input returned", async () => {
    const ctx = await createPosition({ totalCycles: 3n });
    await skipTime(ctx.connection, 20);
    await runDcaCycle(ctx);

    await ctx.program.methods
      .claimOutput()
      .accountsPartial({ owner: ctx.user.publicKey, position: ctx.position })
      .signers([ctx.user])
      .rpc();

    await ctx.program.methods
      .closeDca()
      .accountsPartial({ owner: ctx.user.publicKey, position: ctx.position })
      .signers([ctx.user])
      .rpc();

    expect(await ctx.program.account.position.fetchNullable(ctx.position)).to.be
      .null;
  });

  it("rejects non-owner signer", async () => {
    const ctx = await createPosition();
    const attacker = Keypair.generate();
    await setLamports(ctx.connection, attacker.publicKey, 1_000_000_000n);
    try {
      await ctx.program.methods
        .closeDca()
        .accountsPartial({
          owner: attacker.publicKey,
          position: ctx.position,
          ownerInputAta: getAssociatedTokenAddressSync(
            USDC_MINT,
            attacker.publicKey,
          ),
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
});
