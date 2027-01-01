import { MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { sepolia as fheSepolia } from "@zama-fhe/sdk/chains";
import { sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import {
  createPublicClient,
  createWalletClient,
  decodeAbiParameters,
  getContract,
  http,
  isAddress,
  type Hex,
} from "viem";
import { artifacts } from "hardhat";

const [action, address] = process.argv.slice(2);
const { SEPOLIA_RPC_URL: rpc, TEST_PRIVATE_KEY: key } = process.env;
if (!rpc || !key || !/^0x[0-9a-fA-F]{64}$/.test(key))
  throw Error(
    "Set SEPOLIA_RPC_URL and TEST_PRIVATE_KEY for a disposable testnet account",
  );
const account = privateKeyToAccount(key as Hex);
const transport = http(rpc);
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, account, transport });
if ((await pub.getChainId()) !== sepolia.id) throw Error("Expected Sepolia");
const { abi, bytecode } = await artifacts.readArtifact("ConfidentialAuction");
async function mine(hash: Hex) {
  console.log("Transaction", hash);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw Error("Reverted");
  return receipt;
}
if (action === "deploy") {
  const deadline = (await pub.getBlock()).timestamp + 3600n;
  const receipt = await mine(
    await wallet.deployContract({ abi, bytecode, args: [deadline] }),
  );
  console.log(
    "Auction",
    receipt.contractAddress,
    "deadline",
    new Date(Number(deadline) * 1000),
  );
} else {
  if (!address || !isAddress(address))
    throw Error("Provide the deployed auction address");
  const auction = getContract({
    address,
    abi,
    client: { public: pub, wallet },
  });
  if (action === "close") {
    await mine(await auction.write.close());
  } else if (action === "bid" || action === "finalize") {
    const chain = { ...fheSepolia, network: rpc };
    const sdk = new ZamaSDK(
      createConfig({
        chains: [chain],
        publicClient: pub,
        walletClient: wallet,
        storage: new MemoryStorage(),
        relayers: { [chain.id]: node() },
      }),
    );
    try {
      if (action === "bid") {
        const amount = BigInt(process.env.TEST_BID ?? "-1");
        if (amount < 0n || amount >= 2n ** 64n)
          throw Error("Set TEST_BID to a uint64");
        const input = await sdk.encrypt({
          contractAddress: address,
          userAddress: account.address,
          values: [{ type: "euint64", value: amount }],
        });
        await mine(
          await auction.write.bid([
            input.encryptedValues[0]!,
            input.inputProof,
          ]),
        );
      } else {
        if ((await auction.read.phase()) !== 1)
          throw Error("No pending reveal");
        const handle = await auction.read.encryptedWinner();
        const result = await sdk.decryption.decryptPublicValues([handle]);
        const [winner] = decodeAbiParameters(
          [{ type: "address" }],
          result.abiEncodedClearValues,
        );
        await mine(
          await auction.write.finalize([winner, result.decryptionProof]),
        );
        console.log("Winner", await auction.read.winner());
      }
    } finally {
      sdk.terminate();
    }
  } else throw Error("Use deploy, bid, close or finalize");
}
