import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, parseAbi, formatUnits } from "viem";
import { baseSepolia } from "viem/chains";
import { createQuicknodeX402Client } from "@quicknode/x402";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.join(__dirname, ".env");

const BASE_URL = process.env.X402_BASE_URL || "https://x402.quicknode.com";
const PAYMENT_NETWORK = process.env.PAYMENT_NETWORK || "eip155:84532"; // Base Sepolia
const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const ERC20_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

function saveEnv(key, value) {
  let content = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  if (pattern.test(content)) content = content.replace(pattern, line);
  else content += `${content && !content.endsWith("\n") ? "\n" : ""}${line}\n`;
  fs.writeFileSync(ENV_PATH, content);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function usdcBalance(address) {
  const publicClient = createPublicClient({
    chain: baseSepolia,
    transport: http("https://sepolia.base.org"),
  });
  return publicClient.readContract({
    address: USDC_BASE_SEPOLIA,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [address],
  });
}

async function getCredits(token) {
  const res = await fetch(`${BASE_URL}/credits`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.json();
}

async function main() {
  // 1. Wallet -----------------------------------------------------------------
  let pk = process.env.PRIVATE_KEY;
  if (!pk) {
    pk = generatePrivateKey();
    saveEnv("PRIVATE_KEY", pk);
    console.log("Created a brand-new wallet and saved it to .env");
  } else {
    console.log("Using the existing wallet from .env");
  }
  const account = privateKeyToAccount(pk);
  console.log("Wallet address:", account.address);

  // 2. Authenticate (no account / API key needed) -----------------------------
  const client = await createQuicknodeX402Client({
    baseUrl: BASE_URL,
    network: PAYMENT_NETWORK,
    evmPrivateKey: pk,
    paymentModel: "credit-drawdown",
    preAuth: true,
  });
  const token = client.getToken();
  console.log("Signed in to QuickNode x402.");

  let { credits } = await getCredits(token).catch(() => ({ credits: 0 }));
  console.log("Credits available this month:", credits);

  // 3. Fund the wallet with free test USDC (only if we still need credits) -----
  if (credits > 0) {
    console.log("\nYou already have credits. Nothing else to do.");
    console.log("Start the proxy with:  npm start");
    return;
  }

  let balance = await usdcBalance(account.address).catch(() => 0n);
  console.log("Test USDC balance:", formatUnits(balance, 6));

  if (balance === 0n) {
    console.log("\nRequesting free test USDC from QuickNode's faucet (once per month)...");
    let dripped = false;
    for (let attempt = 1; attempt <= 3 && !dripped; attempt++) {
      try {
        const res = await fetch(`${BASE_URL}/drip`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (res.ok) {
          console.log(
            `  Faucet sent ${data.amountUsdc} test USDC on ${data.network} ` +
              `(ref: ${data.transferId || data.transactionHash}).`
          );
          dripped = true;
        } else {
          console.log(`  Attempt ${attempt}: faucet responded ${res.status} ${JSON.stringify(data)}`);
          await sleep(5000);
        }
      } catch (err) {
        console.log(`  Attempt ${attempt}: ${err.message}`);
        await sleep(5000);
      }
    }

    if (!dripped) {
      console.log("");
      console.log("The faucet is not responding right now. TWO options:");
      console.log("  A) Just run this setup again later:   npm run setup");
      console.log("  B) Get Base Sepolia USDC manually:    https://faucet.circle.com/");
      console.log(`     Network: Base Sepolia   Wallet: ${account.address}`);
      console.log("");
      console.log("Either way, the proxy itself is ready to start with:  npm start");
      return;
    }

    console.log("\nWaiting for the USDC to arrive on-chain (this can take a minute)...");
    for (let i = 0; i < 40; i++) {
      await sleep(3000);
      balance = await usdcBalance(account.address).catch(() => 0n);
      if (balance > 0n) break;
    }
    console.log("Test USDC balance:", formatUnits(balance, 6));
  }

  if (balance === 0n) {
    console.log("\nNo USDC arrived yet. Re-run  npm run setup  in a moment, or fund via https://faucet.circle.com/");
    return;
  }

  // 4. Warm-up call: buys the first credit bundle and proves the pipeline -----
  console.log("\nMaking a warm-up request to buy credits...");
  try {
    const res = await client.fetch(`${BASE_URL}/ethereum-sepolia`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
    });
    console.log("  Warm-up HTTP status:", res.status);
    if (res.ok) console.log("  Sepolia block number:", JSON.parse(await res.text()).result);
  } catch (err) {
    console.log("  Warm-up failed:", err.message);
  }

  const after = await getCredits(token).catch(() => ({ credits: "?" }));
  console.log("Credits now:", after.credits);
  console.log("\nSetup complete. Start the proxy with:  npm start");
}

main().catch((err) => {
  console.error("Setup failed:", err?.message || err);
  process.exit(1);
});
