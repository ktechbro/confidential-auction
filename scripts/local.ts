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

export async function setup() {
  const { provider, fhevm } = await network.connect();
  const client = createWalletClient({
    chain: hardhat,
    transport: custom(provider),
  }).extend(publicActions);
  const accounts = await client.getAddresses();
  const account = accounts[0];
  const { abi, bytecode } = await artifacts.readArtifact("ConfidentialAuction");
  const deadline = (await client.getBlock()).timestamp + 600n;
  const mine = async (hash: Hex) => {
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw Error("Transaction reverted");
    return receipt;
  };
  const deployment = await mine(
    await client.deployContract({ abi, bytecode, account, args: [deadline] }),
  );
  const address = deployment.contractAddress!;
  const auction = getContract({ address, abi, client });
  const encrypt = (userAddress: Address, value: bigint) =>
    fhevm.helpers.encryptUint64({
      contractAddress: address,
      userAddress,
      value,
    });
  async function bid(sender: Address, value: bigint) {
    const { externalEuint64, inputProof } = await encrypt(sender, value);
    await mine(
      await auction.write.bid([externalEuint64, inputProof], {
        account: sender,
      }),
    );
  }
  async function close() {
    await provider.request({
      method: "evm_setNextBlockTimestamp",
      params: [Number(deadline)],
    });
    await mine(await auction.write.close({ account }));
  }
  async function reveal() {
    const eaddress = await auction.read.encryptedWinner();
    const res = await fhevm.helpers.decryptPublicAddressWithSignatures({
      eaddress,
    });
    return {
      winner: res.clearValue,
      proof: res.checkSignaturesArgs.decryptionProof,
    };
  }
  async function finalize(winner: Address, proof: Hex) {
    await mine(await auction.write.finalize([winner, proof], { account }));
  }
  return { accounts, auction, encrypt, bid, close, reveal, finalize };
}
