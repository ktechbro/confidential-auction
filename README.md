# Confidential Auction

A sealed-bid auction built with Solidity, Zama FHEVM and TypeScript. The contract
compares encrypted bids and authorizes public decryption of the winner’s address.
It never authorizes public decryption of the bid amounts.

> [!WARNING]
> **Educational prototype. Unaudited.** Use simulated bids and disposable test
> accounts only. The contract has no escrow, payment or asset transfer logic.
> The local mock processes plaintext. The Sepolia flow has not been verified
> end to end. Do not use real funds or confidential business data.

## Run the local demo

Use Bash, Node.js 22.24 and npm. No wallet or RPC credentials are needed.
The first build downloads the Solidity compiler.

```sh
git clone https://github.com/ktechbro/confidential-auction.git
cd confidential-auction
npm ci
./run demo
./run test
./run check
```

The [demo](scripts/demo.ts) deploys a fresh contract and submits three simulated
bids. The table shows the inputs so you can follow the calculation.

| Bidder | Test bid | Leader after this bid |
| --- | ---: | --- |
| Alice | 1,000 | Alice |
| Bob | 1,500 | Bob |
| Charlie | 1,200 | Bob |

Look for `Verified winner: Bob` followed by his test address. Hardhat advances
the next block to the ten-minute deadline so you can see the result immediately.

**Try a tie.** In [scripts/demo.ts](scripts/demo.ts), change Charlie’s bid from
`1200n` to `1500n` and rerun `./run demo`. Bob still wins. The contract replaces
the leader only when a later bid is strictly higher.

## How TypeScript calls Solidity

Hardhat compiles [ConfidentialAuction.sol](contracts/ConfidentialAuction.sol)
into deployment bytecode and an ABI describing the contract’s interface.
[The local setup](scripts/local.ts) uses viem to deploy that bytecode, then
combines the deployment address and ABI to call the contract.

```ts
const auction = getContract({ address, abi, client });
const hash = await auction.write.bid([externalEuint64, inputProof], {
  account: sender,
});
await mine(hash);
const count = await auction.read.bidCount();
```

A write returns a transaction hash. The demo’s `mine` helper checks the receipt
before the next read. Solidity generates the getter for `public bidCount`.

## How an encrypted bid travels on Sepolia

```mermaid
flowchart LR
    A[Bidder] -->|Amount| B[Zama Core SDK]
    B -->|Input handle and proof| C[viem wallet]
    C -->|Signed transaction| D[ConfidentialAuction]
    D -->|Compare and select| E[Zama contracts on Sepolia]
    E -->|Result handles| D
    E -->|Operation events| F[Off-chain FHE coprocessors]
    F -->|Compute and store| G[Encrypted results]
```

The client prepares the input for a specific contract and sender. A handle
references an encrypted value. Reading a handle alone gives no permission
to decrypt it. The local demo substitutes Hardhat’s cleartext FHEVM mock.

The first bid initializes the leader. Every subsequent bid uses the same
encrypted comparison to update both the amount and the leader’s address.

```solidity
ebool higher = FHE.gt(amount, best);
best = FHE.select(higher, amount, best);
encryptedWinner = FHE.select(higher, bidder, encryptedWinner);
FHE.allowThis(best);
FHE.allowThis(encryptedWinner);
```

An ordinary Solidity `if` needs a visible boolean. `FHE.select` accepts an
encrypted one. Each selection creates a new handle. `allowThis` lets the
contract reuse that handle in later transactions. The temporary `higher`
value is consumed within the same transaction.

## From closing to a verified winner

```mermaid
stateDiagram-v2
    [*] --> Bidding
    Bidding --> Revealing: close after deadline with bids
    Bidding --> Finished: close with no bids
    Revealing --> Finished: finalize with valid proof
```

1. **Close.** Anyone can call `close()` at or after the deadline. For a
   nonempty auction, `FHE.makePubliclyDecryptable(encryptedWinner)` grants
   public decryption permission. The `RevealRequested` event announces the handle.
2. **Reveal.** The TypeScript client reads the handle and requests the address
   and signed proof off-chain. Anyone can request this result once authorized,
   even before the contract records the winner.
3. **Finalize.** Anyone can submit the address and proof. `FHE.checkSignatures`
   checks them against the stored handle before the contract records the winner.
   An empty auction skips the reveal and finishes with the zero address.

**Public information** includes bidder addresses, timing, bid count and the
eventual winner. Observers can infer relative ranking from the outcome.
Each address can submit one unsigned 64-bit bid, including zero. One person
could control multiple addresses.

The [tests](test/auction.ts) cover early reveal, forged results, proof replay,
sender binding, duplicate and late bids, boundary ties and empty auctions.

## Optional Sepolia walkthrough

The [Sepolia client](scripts/sepolia.ts) sends testnet transactions that cost
Sepolia ETH. Use a different disposable test account for each bidder.

Copy [.env.example](.env.example) to a local file and edit the RPC URL and
test key. Keep values quoted. Only source a file you have reviewed, since
Bash executes its contents. Git ignores `.env`.

```sh
cp -n .env.example .env
# Edit .env before continuing.
set -a
source .env
set +a
./run sepolia -- deploy
```

Deployment prints the auction address and a deadline one hour after the
reference block. Set `AUCTION` in `.env` to the printed address. Reload the
file after changing the account or bid. The script reads `TEST_BID` from the
environment and takes the contract address as a command-line argument.

```sh
set -a
source .env
set +a
./run sepolia -- bid "$AUCTION"
# Repeat with other accounts before the deadline.
# After the deadline, close once.
./run sepolia -- close "$AUCTION"
# Skip this step for an empty auction.
./run sepolia -- finalize "$AUCTION"
```

If the relayer is still processing the result, retry finalization later.

## License

[MIT](LICENSE)
