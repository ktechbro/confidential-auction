# Confidential Auction

One contract per lot. One unsigned 64-bit bid per address, including zero.
The highest amount wins, with ties decided by transaction order. Addresses,
timing and count are public. The contract authorizes public decryption of
only the final winning address. An empty auction ends with the zero address.
No escrow, payments, identity checks or asset transfers. Use test data only.

## Local demo

This workspace includes an ignored local Node runtime. On a fresh checkout
use Node 22.24 or compatible and run `npm ci` first. The first build downloads solc.

```sh
./run demo
./run test
./run check
```

The demo uses Hardhat's cleartext FHEVM mock. Alice bids 1000, Bob 1500,
Charlie 1200. It advances block time, closes, obtains a signed mock reveal,
and checks that the contract records Bob. Mock data is readable locally.
The tests exercise proof verification and state changes, not cryptographic privacy.

## Sepolia with Zama Core SDK

Set SEPOLIA_RPC_URL and TEST_PRIVATE_KEY in the environment using a disposable
account with Sepolia ETH for gas. Keep keys out of source control. Deployment
creates a one-hour auction. Use the printed address for AUCTION below and
a separate test account for each bidder.

```sh
./run sepolia -- deploy
# Set AUCTION to the printed address
TEST_BID=1000 ./run sepolia -- bid "$AUCTION"
# Repeat with different accounts and simulated amounts. After the deadline:
./run sepolia -- close "$AUCTION"
./run sepolia -- finalize "$AUCTION"
```

Anyone can close and finalize. Skip finalize if no bids were placed. If the
relayer is still processing the winner, retry finalize later. The contract
checks the proof against its stored winner handle. Sepolia commands send
real testnet transactions. The live flow has not been verified.
