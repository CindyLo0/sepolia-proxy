import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const pk = generatePrivateKey();
const address = privateKeyToAccount(pk).address;

console.log("A fresh wallet for your shared server was generated.\n");
console.log("PRIVATE_KEY=" + pk);
console.log("Address     " + address);
console.log("\n1. Keep PRIVATE_KEY secret (it goes into your hosting secrets, never into git).");
console.log("2. Fund the Address with Base Sepolia test USDC: https://faucet.circle.com/");
