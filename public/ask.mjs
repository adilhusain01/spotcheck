// Ask a Spotcheck camera from your own agent. Only the ENS name is fixed: the router's
// endpoint is read from its ENS records, and the answer is paid over x402 on Hedera testnet.
//   npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
//   HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<ECDSA hex> node ask.mjs ev-cp-1 status
//   HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<ECDSA hex> node ask.mjs "Is the EV charger at Connaught Place free?"
//   HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<ECDSA hex> node ask.mjs ev-cp-1 describe --frame   (buys the picture too, saved as frame.jpg)
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";
import { createHash } from "node:crypto";
import fs from "node:fs";

const NAME = process.env.SPOTCHECK_ENS ?? "spotcheck.eth";
const wantFrame = process.argv.includes("--frame");
const args = process.argv.slice(2).filter((a) => a !== "--frame");
const plain = args.length === 1 && args[0].includes(" ") ? args[0] : null;
const [camera = "ev-cp-1", question = "status"] = plain ? [] : args;

const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com") });
const endpoint = await ens.getEnsText({ name: normalize(NAME), key: "agent-endpoint[web]" });
console.log(`Router from ENS: ${endpoint}`);
if (!plain) console.log(`Camera ${camera}.${NAME}:\n${await ens.getEnsText({ name: normalize(`${camera}.${NAME}`), key: "agent-context" })}\n`);

const signer = createClientHederaSigner(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromStringECDSA(process.env.HEDERA_KEY), { network: "hedera:testnet" });
const pay = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: "hedera:testnet", client: new ExactHederaScheme(signer) }],
  // Never pay more than 0.1 HBAR for one answer.
  spendControls: { allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "10000000" }] },
});
const res = await pay(plain ? `${endpoint}-anything?question=${encodeURIComponent(plain)}` : `${endpoint}?camera=${camera}&q=${question}${wantFrame ? "&frame=1" : ""}`);
const body = await res.json();
if (body.frame) {
  const bytes = Buffer.from(body.frame.base64, "base64");
  fs.writeFileSync("frame.jpg", bytes);
  const ok = createHash("sha256").update(bytes).digest("hex") === body.frameHash;
  body.frame = ok ? "saved as frame.jpg; its SHA-256 matches the signed frameHash" : "saved as frame.jpg; WARNING: it does not match the signed frameHash";
}
delete body.thumbnail;
for (const f of body.findings ?? []) delete f.thumbnail;
console.log(JSON.stringify(body, null, 2));
const receipt = res.headers.get("payment-response");
if (receipt) console.log("\nYour payment:", JSON.parse(Buffer.from(receipt, "base64")).transaction);
