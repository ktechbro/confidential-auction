import { setup } from "./local.ts";
import assert from "node:assert/strict";
const { accounts, auction, bid, close, reveal, finalize } = await setup();
console.log("Hardhat FHEVM mock • simulated bids only");
for (const [i, amount] of [1000n, 1500n, 1200n].entries()) {
  await bid(accounts[i], amount);
  console.log(["Alice", "Bob", "Charlie"][i], accounts[i], "bid accepted");
}
await close();
const { winner, proof } = await reveal();
await finalize(winner, proof);
const result = await auction.read.winner();
assert.equal(result.toLowerCase(), accounts[1].toLowerCase());
console.log("Verified winner: Bob", result);
