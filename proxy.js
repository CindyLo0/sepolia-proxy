import http from "node:http";
import "dotenv/config";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http as viemHttp, parseAbi, formatUnits } from "viem";
import { baseSepolia } from "viem/chains";
import { createQuicknodeX402Client } from "@quicknode/x402";

// ---------------------------------------------------------------------------
// Configuration (all overridable via .env or hosting environment variables)
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT || 8545);
const HOST = process.env.HOST || "127.0.0.1";
const BASE_URL = process.env.X402_BASE_URL || "https://x402.quicknode.com";
const NETWORK = process.env.QN_NETWORK || "ethereum-sepolia";
const PAYMENT_NETWORK = process.env.PAYMENT_NETWORK || "eip155:84532"; // Base Sepolia
const PAYMENT_MODEL = process.env.PAYMENT_MODEL || "credit-drawdown";
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || "";
const AUTO_DRIP = process.env.AUTO_DRIP !== "false";
const PRIVATE_KEY = process.env.PRIVATE_KEY;

const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const ERC20_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

if (!PRIVATE_KEY) {
  console.error('No PRIVATE_KEY found. Set it in .env (local) or as a hosting secret.');
  process.exit(1);
}

const WALLET_ADDRESS = privateKeyToAccount(PRIVATE_KEY).address;
const RPC_URL = `${BASE_URL}/${NETWORK}`;

// --- Compatibility shim for The Interceptor ---------------------------------
// The Interceptor checks for eth_simulateV1 support by simulating a 1-wei
// SELF-transfer with traceTransfers:true and requiring exactly one ETH-transfer
// log. Geth/Nethermind emit that log; QuickNode omits it for a net-zero
// self-transfer. We synthesize the standard ETH-transfer trace log only when
// the upstream returned none for a real value transfer.
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const SYSTEM_ADDRESS = "0xfffffffffffffffffffffffffffffffffffffffe";
const ZERO32 = "0x" + "0".repeat(64);

function pad32(hex) {
  const h = (hex ?? "0x0").slice(2);
  return "0x" + h.toLowerCase().padStart(64, "0");
}

function synthesizeTransferLog(reqCall, block) {
  return {
    address: SYSTEM_ADDRESS,
    topics: [TRANSFER_TOPIC, pad32(reqCall.from), pad32(reqCall.to)],
    data: "0x" + BigInt(reqCall.value).toString(16).padStart(64, "0"),
    blockNumber: block.number ?? "0x0",
    transactionHash: block.transactions?.[0] ?? ZERO32,
    transactionIndex: "0x0",
    blockHash: block.hash ?? ZERO32,
    blockTimestamp: block.timestamp,
    logIndex: "0x0",
    removed: false,
  };
}

function augmentSimulateLogs(requestCall, responseText) {
  const reqParams = requestCall?.params?.[0];
  if (!reqParams?.traceTransfers) return responseText;
  // Fast path: only pay the JSON parse/stringify cost when a value transfer
  // actually produced no logs (the net-zero self-transfer case).
  if (!responseText.includes('"logs":[]')) return responseText;
  let payload;
  try {
    payload = JSON.parse(responseText);
  } catch {
    return responseText;
  }
  if (!payload || !Array.isArray(payload.result)) return responseText;

  const reqBlocks = reqParams.blockStateCalls ?? [];
  let changed = false;
  payload.result.forEach((block, bi) => {
    const reqBlock = reqBlocks[bi];
    if (!reqBlock?.calls || !Array.isArray(block?.calls)) return;
    block.calls.forEach((respCall, ci) => {
      const reqCall = reqBlock.calls[ci];
      if (!reqCall || !respCall) return;
      let hasValue = false;
      try {
        hasValue = reqCall.value !== undefined && BigInt(reqCall.value) > 0n;
      } catch {
        hasValue = false;
      }
      if (hasValue && respCall.status === "0x1" && Array.isArray(respCall.logs) && respCall.logs.length === 0) {
        respCall.logs.push(synthesizeTransferLog(reqCall, block));
        changed = true;
      }
    });
  });
  return changed ? JSON.stringify(payload) : responseText;
}

// --- HTTP server ------------------------------------------------------------
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Access-Token",
  "Access-Control-Max-Age": "86400",
};

let client;
let callCount = 0;

function hasAccess(req) {
  if (!ACCESS_TOKEN) return true;
  const url = new URL(req.url || "/", "http://localhost");
  const firstPathPart = url.pathname.split("/").filter(Boolean)[0];
  const queryToken = url.searchParams.get("token");
  const headerToken = req.headers["x-access-token"];
  return firstPathPart === ACCESS_TOKEN || queryToken === ACCESS_TOKEN || headerToken === ACCESS_TOKEN;
}

async function forwardOne(payload) {
  const res = await client.fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  const settled = res.headers.get("payment-response");
  return { status: res.status, text, settled };
}

function rpcError(id, code, message) {
  return JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");

  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { ...CORS, "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", network: NETWORK, wallet: WALLET_ADDRESS, requests: callCount }));
    return;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { ...CORS, "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Only POST JSON-RPC requests are supported." }));
    return;
  }
  if (!hasAccess(req)) {
    res.writeHead(401, { ...CORS, "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Unauthorized. Use /<ACCESS_TOKEN> as the URL path." }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", async () => {
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      res.writeHead(400, { ...CORS, "Content-Type": "application/json" });
      res.end(rpcError(null, -32700, "Parse error"));
      return;
    }

    const isBatch = Array.isArray(parsed);
    const calls = isBatch ? parsed : [parsed];

    try {
      const replies = [];
      let lastStatus = 200;
      for (const call of calls) {
        const out = await forwardOne(call);
        callCount += 1;
        lastStatus = out.status;
        let text = out.text;
        if (call?.method === "eth_simulateV1") {
          text = augmentSimulateLogs(call, text);
        }
        const tag = out.settled ? " [paid]" : "";
        console.log(`#${callCount} ${call?.method ?? "unknown"} -> ${out.status}${tag}`);
        replies.push(text);
      }
      const responseBody = isBatch ? `[${replies.join(",")}]` : replies[0];
      const status = isBatch ? 200 : calls.length === 1 ? lastStatus : 200;
      res.writeHead(status, { ...CORS, "Content-Type": "application/json" });
      res.end(responseBody);
    } catch (err) {
      const message = err?.message || String(err);
      console.error("Upstream error:", message);
      res.writeHead(502, { ...CORS, "Content-Type": "application/json" });
      res.end(rpcError(isBatch ? null : parsed?.id, -32603, `Proxy error: ${message}`));
    }
  });
});

async function getCredits() {
  const token = client.getToken();
  const res = await fetch(`${BASE_URL}/credits`, { headers: { Authorization: `Bearer ${token}` } });
  return res.json();
}

async function usdcBalance() {
  const publicClient = createPublicClient({ chain: baseSepolia, transport: viemHttp("https://sepolia.base.org") });
  return publicClient.readContract({
    address: USDC_BASE_SEPOLIA,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [WALLET_ADDRESS],
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Best-effort: if the wallet has no test USDC, ask QuickNode's faucet for some.
async function fundInBackground() {
  try {
    let balance = await usdcBalance().catch(() => 0n);
    console.log(`Test USDC balance: ${formatUnits(balance, 6)}`);
    if (balance > 0n) return;
    console.log("No test USDC yet; requesting from QuickNode's faucet...");
    const token = client.getToken();
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(`${BASE_URL}/drip`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          console.log("Faucet request accepted; waiting for it to settle...");
          break;
        }
        await sleep(5000);
      } catch {
        await sleep(5000);
      }
    }
    for (let i = 0; i < 20; i++) {
      await sleep(3000);
      balance = await usdcBalance().catch(() => 0n);
      if (balance > 0n) break;
    }
    console.log(`Test USDC balance: ${formatUnits(balance, 6)}`);
    if (balance === 0n) {
      console.log(
        `Faucet unavailable. Fund this address manually with Base Sepolia USDC: ${WALLET_ADDRESS} (https://faucet.circle.com/)`
      );
    }
  } catch (err) {
    console.log("Funding check failed:", err?.message || err);
  }
}

async function main() {
  console.log("Starting Sepolia x402 proxy...");
  console.log(`  Upstream RPC : ${RPC_URL}`);
  console.log(`  Paying with  : ${PAYMENT_MODEL} on ${PAYMENT_NETWORK}`);
  console.log(`  Wallet       : ${WALLET_ADDRESS}`);
  console.log(`  Access token : ${ACCESS_TOKEN ? "required" : "NONE (open!)"}`);

  client = await createQuicknodeX402Client({
    baseUrl: BASE_URL,
    network: PAYMENT_NETWORK,
    evmPrivateKey: PRIVATE_KEY,
    paymentModel: PAYMENT_MODEL,
    preAuth: true,
  });

  const credits = await getCredits().catch(() => ({ credits: "unknown" }));
  console.log(`  Authenticated. Credits remaining: ${credits.credits}`);

  server.listen(PORT, HOST, () => {
    console.log("");
    if (ACCESS_TOKEN) {
      console.log(`Team URL:  http://<this-host>:${PORT}/${ACCESS_TOKEN}`);
      console.log("(On a hosting platform this becomes https://<your-app-domain>/<ACCESS_TOKEN>)");
    } else {
      console.log(`READY -> paste this into The Interceptor:  http://localhost:${PORT}`);
    }
    console.log("Press Ctrl+C to stop.");
  });

  if (AUTO_DRIP) fundInBackground();
}

main().catch((err) => {
  console.error("Failed to start:", err?.message || err);
  process.exit(1);
});
