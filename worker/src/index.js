import { privateKeyToAccount } from "viem/accounts";
import { x402Client, x402HTTPClient, wrapFetchWithPayment, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme, toClientEvmSigner } from "@x402/evm";
import { createSIWxPayload, createSIWxMessage, createSIWxClientHook } from "@x402/extensions/sign-in-with-x";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const BASE_URL = "https://x402.quicknode.com";
const NETWORK = "ethereum-sepolia";
const PAYMENT_NETWORK = "eip155:84532"; // Base Sepolia (payment rail)
const STATEMENT = "I accept the Quicknode Terms of Service: https://www.quicknode.com/terms";
const RPC_URL = `${BASE_URL}/${NETWORK}`;

// --- eth_simulateV1 compatibility shim for The Interceptor ------------------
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

// --- CORS -------------------------------------------------------------------
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Access-Token",
  "Access-Control-Max-Age": "86400",
};

// --- Per-isolate client (built lazily, reused across requests) --------------
let state = null;

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function buildState(env) {
  const account = privateKeyToAccount(env.PRIVATE_KEY);
  const paymentSigner = toClientEvmSigner({
    address: account.address,
    signTypedData: (params) => account.signTypedData(params),
  });

  const client = new x402Client().register(PAYMENT_NETWORK, new ExactEvmScheme(paymentSigner));
  const httpClient = new x402HTTPClient(client).onPaymentRequired(createSIWxClientHook(account));

  const session = { token: null, expiresAt: 0 };

  async function authenticate() {
    const info = {
      domain: new URL(BASE_URL).host,
      uri: BASE_URL,
      statement: STATEMENT,
      version: "1",
      chainId: PAYMENT_NETWORK,
      type: "eip191",
      nonce: randomNonce(),
      issuedAt: new Date().toISOString(),
    };
    const payload = await createSIWxPayload(info, account, BASE_URL);
    const message = createSIWxMessage(info, account.address);
    const res = await fetch(`${BASE_URL}/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, signature: payload.signature, type: "siwx" }),
    });
    if (!res.ok) throw new Error(`auth ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    session.token = data.token;
    session.expiresAt = data.expiresAt ? new Date(data.expiresAt).getTime() : Date.now() + 3600_000;
  }

  function captureSession(res) {
    const header = res.headers.get("payment-response");
    if (!header) return;
    try {
      const settle = decodePaymentResponseHeader(header);
      const token = settle?.extensions?.["quicknode-session"]?.info?.token;
      if (token) {
        session.token = token;
        session.expiresAt = Date.now() + 3600_000;
      }
    } catch {
      /* ignore */
    }
  }

  async function authedFetch(input, init) {
    if (!session.token || Date.now() > session.expiresAt - 30_000) {
      try {
        await authenticate();
      } catch (err) {
        console.error("SIWX auth failed:", err?.message || err);
      }
    }
    let res;
    if (input instanceof Request) {
      const req = new Request(input);
      if (session.token) req.headers.set("Authorization", `Bearer ${session.token}`);
      res = await fetch(req);
    } else {
      const headers = new Headers(init?.headers);
      if (session.token) headers.set("Authorization", `Bearer ${session.token}`);
      res = await fetch(input, { ...init, headers });
    }
    captureSession(res);
    return res;
  }

  const x402Fetch = wrapFetchWithPayment(authedFetch, httpClient);
  return { account, x402Fetch };
}

function getState(env) {
  if (!state) state = buildState(env);
  return state;
}

function hasAccess(request, env, url) {
  const token = env.ACCESS_TOKEN;
  if (!token) return true;
  const firstPathPart = url.pathname.split("/").filter(Boolean)[0];
  const queryToken = url.searchParams.get("token");
  const headerToken = request.headers.get("x-access-token");
  return firstPathPart === token || queryToken === token || headerToken === token;
}

function rpcError(id, code, message) {
  return JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return new Response(JSON.stringify({ status: "ok", network: NETWORK }), {
        status: 200,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Only POST JSON-RPC requests are supported." }), {
        status: 405,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }
    if (!hasAccess(request, env, url)) {
      return new Response(JSON.stringify({ error: "Unauthorized. Use /<ACCESS_TOKEN> as the URL path." }), {
        status: 401,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }
    if (!env.PRIVATE_KEY) {
      return new Response(rpcError(null, -32603, "Server is missing PRIVATE_KEY secret"), {
        status: 500,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }

    let parsed;
    try {
      parsed = await request.json();
    } catch {
      return new Response(rpcError(null, -32700, "Parse error"), {
        status: 400,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }

    const { x402Fetch } = getState(env);
    const isBatch = Array.isArray(parsed);
    const calls = isBatch ? parsed : [parsed];

    try {
      const replies = [];
      let lastStatus = 200;
      for (const call of calls) {
        const res = await x402Fetch(RPC_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(call),
        });
        lastStatus = res.status;
        let text = await res.text();
        if (call?.method === "eth_simulateV1") {
          text = augmentSimulateLogs(call, text);
        }
        replies.push(text);
      }
      const body = isBatch ? `[${replies.join(",")}]` : replies[0];
      const status = isBatch ? 200 : lastStatus;
      return new Response(body, { status, headers: { ...CORS, "Content-Type": "application/json" } });
    } catch (err) {
      return new Response(rpcError(isBatch ? null : parsed?.id, -32603, `Proxy error: ${err?.message || err}`), {
        status: 502,
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }
  },
};
