# Sepolia Simulator Proxy — Setup Guide

This puts a small helper program on **your own PC**. It lets The Interceptor
simulate Ethereum Sepolia transactions using a free QuickNode allowance. No
accounts, no API keys, and no crypto experience needed. Takes about 10 minutes.

You need:
- A Windows PC
- The `sepolia` folder (get it from the person who shared it with you)
- An internet connection

**The golden rule:** keep everything inside the `sepolia` folder, and never share
the file named `.env` (it is your personal key).

---

## Step 1 — Install Node.js

1. Go to https://nodejs.org in your browser.
2. Click the big **LTS** button to download the Windows installer (`.msi`).
3. Run the downloaded file and click **Next** through every screen to finish.

To check it worked, open PowerShell and type:

```powershell
node --version
```

You should see something like `v22.x.x`. If you see "not recognized", the install
didn't finish — redo this step, then close and reopen PowerShell.

**How to open PowerShell inside the folder:** open the `sepolia` folder in File
Explorer, click the address bar at the top, type `powershell`, and press Enter.

---

## Step 2 — Install the program's parts (one time)

In the PowerShell window, make sure you are inside the `sepolia` folder, then type:

```powershell
npm install
```

Wait 1–3 minutes. It will print some warnings — that's normal and safe.

---

## Step 3 — Create your wallet and get free test money (one time)

Type:

```powershell
npm run setup
```

This does four things automatically:
- Creates a personal test wallet and saves it inside the folder.
- Signs you in to QuickNode (free, no account).
- Asks QuickNode's faucet for **10 free test-USDC**.
- Buys your first batch of request credits.

You will see a line like `Wallet address: 0x....`

**If it says the faucet is not responding**, get the test money yourself:
1. Open https://faucet.circle.com/
2. Choose **Base Sepolia**.
3. Paste your `Wallet address`, click the button, and wait.

Then run `npm run setup` again.

To check your test money at any time, type:

```powershell
npm run balance
```

You want the number to be **above 0**. When it is, run `npm run setup` once more
so it buys your credits (it will print something like `Credits now: 99999`).

---

## Step 4 — Start it

Type:

```powershell
npm start
```

Leave this window **open**. When it is ready you will see:

```
READY -> paste this into The Interceptor:  http://localhost:8545
```

---

## Step 5 — Use it in The Interceptor

1. Open The Interceptor in your browser.
2. Add an RPC for Sepolia and paste exactly:

   ```
   http://localhost:8545
   ```

3. It should accept it with no red error. Done.

---

## Everyday use

- **To stop:** click the PowerShell window and press `Ctrl + C`.
- **To use again later:** open PowerShell in the folder and run `npm start`.
  (You only do Steps 1–3 once.)
- The `npm start` window must stay open while you use The Interceptor.

---

## Troubleshooting

- **"node is not recognized"** — Node.js isn't installed. Redo Step 1, then close
  and reopen PowerShell.
- **The Interceptor can't connect** — the `npm start` window isn't running, or you
  closed it.
- **It says the RPC doesn't support `eth_simulateV1`** — make sure the RPC URL is
  exactly `http://localhost:8545` (use `http`, not `https`, and forward slashes).
- **It stopped working / out of credits** — run `npm run balance`. If the test USDC
  is `0`, get more from https://faucet.circle.com/ (Base Sepolia), then run
  `npm run setup` again.
- **If the folder contains a file named `.env` that someone sent you — delete it**
  before starting. Everyone must create their own (Step 3).

---

## What is this actually doing? (optional reading)

The Interceptor needs a Sepolia RPC that supports a feature called
`eth_simulateV1`. The usual free RPCs don't. This program quietly forwards The
Interceptor's requests to QuickNode, which does support it, and pays QuickNode
with free test-USDC using a tiny automated payment system called *x402*. Each
person gets their own wallet and their own free monthly allowance.
