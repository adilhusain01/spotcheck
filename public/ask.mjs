// Ask a Spotcheck camera from your own agent. Only the ENS name is fixed: the router's
// endpoint is read from its ENS records, and the answer is paid over x402 on Hedera testnet.
//   npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
//   HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<ECDSA hex> node ask.mjs ev-cp-1 status
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";

const NAME = process.env.SPOTCHECK_ENS ?? "spotcheck.eth";
const [camera = "ev-cp-1", question = "status"] = process.argv.slice(2);

const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com") });
const endpoint = await ens.getEnsText({ name: normalize(NAME), key: "agent-endpoint[web]" });
const cameraContext = await ens.getEnsText({ name: normalize(`${camera}.${NAME}`), key: "agent-context" });
console.log(`Router from ENS: ${endpoint}\nCamera ${camera}.${NAME}:\n${cameraContext}\n`);

const signer = createClientHederaSigner(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromStringECDSA(process.env.HEDERA_KEY), { network: "hedera:testnet" });
const pay = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: "hedera:testnet", client: new ExactHederaScheme(signer) }],
  // Never pay more than 0.1 HBAR for one answer.
  spendControls: { allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "10000000" }] },
});
const res = await pay(`${endpoint}?camera=${camera}&q=${question}`);
const body = await res.json();
delete body.thumbnail;
console.log(JSON.stringify(body, null, 2));
const receipt = res.headers.get("payment-response");
if (receipt) console.log("\nYour payment:", JSON.parse(Buffer.from(receipt, "base64")).transaction);
