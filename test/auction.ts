import { test } from "node:test";
import assert from "node:assert/strict";
import { zeroAddress } from "viem";
import { setup } from "../scripts/local.ts";

test("winner stays sealed until close, forged results and replay fail", async () => {
  const {
    accounts: [a, b, c],
    auction,
    bid,
    close,
    reveal,
    finalize,
  } = await setup();
  await bid(a, 1000n);
  await bid(b, 1500n);
  await bid(c, 1200n);
  assert.equal(await auction.read.winner(), zeroAddress);
  await assert.rejects(reveal());
  await assert.rejects(auction.write.close({ account: a }), /CannotClose/);
  await close();
  const { winner, proof } = await reveal();
  assert.equal(winner.toLowerCase(), b.toLowerCase());
  await assert.rejects(finalize(a, proof));
  await assert.rejects(finalize(b, "0x01"));
  await finalize(winner, proof);
  assert.equal(await auction.read.winner(), b);
  await assert.rejects(finalize(winner, proof), /NotRevealing/);
});

test("one bid per address, sender-bound proof and deadline", async () => {
  const {
    accounts: [a, b],
    auction,
    bid,
    close,
    encrypt,
  } = await setup();
  const input = await encrypt(a, 22n);
  await assert.rejects(
    auction.write.bid([input.externalEuint64, input.inputProof], {
      account: b,
    }),
  );
  await bid(a, 22n);
  await assert.rejects(bid(a, 33n), /AlreadyBid/);
  await close();
  await assert.rejects(bid(b, 44n), /BiddingClosed/);
  assert.equal(await auction.read.bidCount(), 1n);
});

for (const value of [0n, 2n ** 64n - 1n]) {
  test("earliest bidder wins tie at " + value, async () => {
    const {
      accounts: [a, b],
      bid,
      close,
      reveal,
    } = await setup();
    await bid(a, value);
    await bid(b, value);
    await close();
    assert.equal((await reveal()).winner.toLowerCase(), a.toLowerCase());
  });
}

test("empty auction closes once without a reveal", async () => {
  const {
    accounts: [a],
    auction,
    close,
  } = await setup();
  await close();
  assert.equal(await auction.read.phase(), 2);
  assert.equal(await auction.read.winner(), zeroAddress);
  await assert.rejects(auction.write.close({ account: a }), /CannotClose/);
});
