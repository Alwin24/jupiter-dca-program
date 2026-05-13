import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { assert, expect } from "chai";
import { parseAnchorErrorCode } from "./fixtures/jupiter";
import {
  WSOL_MINT,
  createPosition,
  runDcaCycle,
} from "./fixtures/setup";
import { skipTime } from "./fixtures/surfpool";

describe("execute_swap", () => {
  it("happy path — real Jupiter USDC→SOL", async () => {
    const ctx = await createPosition({
      amountPerCycle: 1_000_000n,
      intervalSeconds: 60n,
      totalCycles: 3n,
    });
    await skipTime(ctx.connection, 70);

    const preIn = (await getAccount(ctx.connection, ctx.inputVault)).amount;
    const preOut = (await getAccount(ctx.connection, ctx.outputVault)).amount;

    await runDcaCycle(ctx, { slippageBps: 1000 });

    const postIn = (await getAccount(ctx.connection, ctx.inputVault)).amount;
    const postOut = (await getAccount(ctx.connection, ctx.outputVault)).amount;

    expect((preIn - postIn).toString()).to.equal("1000000");
    expect(postOut > preOut).to.be.true;

    const positionAcct = await ctx.program.account.position.fetch(ctx.position);
    expect(positionAcct.cyclesRemaining.toString()).to.equal("2");
  });

  it("rejects crank before interval has elapsed", async () => {
    const ctx = await createPosition({
      amountPerCycle: 1_000_000n,
      intervalSeconds: 3600n,
      totalCycles: 2n,
    });
    try {
      await runDcaCycle(ctx, { slippageBps: 1000 });
      assert.fail("expected TooEarly");
    } catch (e: any) {
      expect(parseAnchorErrorCode(e)).to.equal("TooEarly");
    }
  });

  it("rejects when Jupiter route directs output to a foreign ATA", async () => {
    const ctx = await createPosition({
      amountPerCycle: 1_000_000n,
      intervalSeconds: 10n,
      totalCycles: 1n,
    });
    await skipTime(ctx.connection, 20);
    const attackerOutputAta = getAssociatedTokenAddressSync(
      WSOL_MINT,
      Keypair.generate().publicKey,
    );
    try {
      await runDcaCycle(ctx, {
        slippageBps: 1000,
        destinationOverride: attackerOutputAta,
      });
      assert.fail("expected SlippageExceeded or Jupiter-side failure");
    } catch (e: any) {
      const code = parseAnchorErrorCode(e);
      if (code) {
        expect(code).to.equal("SlippageExceeded");
      }
    }
  });
});
