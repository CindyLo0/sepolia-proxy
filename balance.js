import "dotenv/config";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, parseAbi, formatUnits } from "viem";
import { baseSepolia } from "viem/chains";

const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const ERC20_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

const pk = process.env.PRIVATE_KEY;
if (!pk) {
  console.error('No wallet yet. Run "npm run setup" first.');
  process.exit(1);
}

const { address } = privateKeyToAccount(pk);

const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http("https://sepolia.base.org"),
});

const balance = await publicClient.readContract({
  address: USDC_BASE_SEPOLIA,
  abi: ERC20_ABI,
  functionName: "balanceOf",
  args: [address],
});

console.log("Wallet:      ", address);
console.log("Base Sepolia test USDC:", formatUnits(balance, 6));
console.log("Explorer:    ", `https://sepolia.basescan.org/address/${address}`);
