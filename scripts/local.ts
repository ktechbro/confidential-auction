import { network, artifacts } from "hardhat";
import {
  createWalletClient,
  custom,
  publicActions,
  getContract,
  type Address,
  type Hex,
} from "viem";
import { hardhat } from "viem/chains";

/** Deploy a fresh local auction and return helpers for the demo and tests. */
export async function setup() {
  // Hardhat provides a local blockchain and an FHEVM mock. The mock uses
  // cleartext internally, so use only simulated bids here.
  const { provider, fhevm } = await network.connect();

  // Route viem's requests through Hardhat. The wallet client sends transactions,
  // and publicActions adds reads such as getBlock and receipt lookups.
  const client = createWalletClient({
    chain: hardhat,
    transport: custom(provider),
  }).extend(publicActions);
  // Hardhat supplies funded test accounts. The first deploys the auction
  // and calls close and finalize. Each bidder sends their own transaction.
  const accounts = await client.getAddresses();
  const account = accounts[0];

  // The compiler produces the ABI (how to call the contract) and bytecode
  // (the code used to deploy it). Solidity compares deadlines in block time.
  const { abi, bytecode } = await artifacts.readArtifact("ConfidentialAuction");
  // 600n is a JavaScript bigint, matching the block timestamp in seconds.
  const deadline = (await client.getBlock()).timestamp + 600n;

  // Sending a transaction returns a hash. Wait for Hardhat to include it
  // in a block and check the receipt before relying on the new state.
  const mine = async (hash: Hex) => {
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw Error("Transaction reverted");
    return receipt;
  };
  // args supplies the constructor's endTime. The deployment receipt gives
  // us the address to use for every subsequent read, write and bid proof.
  const deployment = await mine(
    await client.deployContract({ abi, bytecode, account, args: [deadline] }),
  );
  const address = deployment.contractAddress!;
  // viem uses the ABI to expose Solidity functions under auction.read and auction.write.
  const auction = getContract({ address, abi, client });

  // Simulate encrypting an unsigned 64-bit bid for this auction and bidder.
  // The handle references the value. The input proof binds it to both addresses.
  const encrypt = (userAddress: Address, value: bigint) =>
    fhevm.helpers.encryptUint64({
      contractAddress: address,
      userAddress,
      value,
    });
  async function bid(sender: Address, value: bigint) {
    // Pass the handle and proof to Solidity's bid(). The transaction sender
    // must match the userAddress used when preparing the input.
    const { externalEuint64, inputProof } = await encrypt(sender, value);
    await mine(
      await auction.write.bid([externalEuint64, inputProof], {
        account: sender,
      }),
    );
  }
  async function close() {
    // Skip the ten-minute wait locally. The close transaction mines the next
    // block exactly at the deadline, when the contract stops accepting bids.
    await provider.request({
      method: "evm_setNextBlockTimestamp",
      params: [Number(deadline)],
    });
    await mine(await auction.write.close({ account }));
  }
  async function reveal() {
    // For a nonempty auction, close() authorizes public decryption of only
    // the winner's address. This read returns its handle, not the address.
    const eaddress = await auction.read.encryptedWinner();
    // The mock returns the address and a signed proof. This off-chain step
    // leaves the contract's public winner field unchanged.
    const res = await fhevm.helpers.decryptPublicAddressWithSignatures({
      eaddress,
    });
    return {
      winner: res.clearValue,
      proof: res.checkSignaturesArgs.decryptionProof,
    };
  }
  async function finalize(winner: Address, proof: Hex) {
    // Solidity verifies the proof against the stored handle before recording
    // the winner. A caller cannot substitute a different address.
    await mine(await auction.write.finalize([winner, proof], { account }));
  }
  return { accounts, auction, encrypt, bid, close, reveal, finalize };
}
