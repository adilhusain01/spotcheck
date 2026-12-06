// Spotcheck as MCP tools, for Claude, Cursor or any MCP client. Runs on your machine over stdio,
// so your Hedera key never leaves it. Cameras are found through ENS (spotcheck.eth on Sepolia) and
// answers are paid over x402 on Hedera testnet, at most 0.1 HBAR per answer.
//
//   npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk @modelcontextprotocol/sdk zod
//
// MCP client config:
//   { "mcpServers": { "spotcheck": { "command": "node", "args": ["/path/to/mcp.mjs"],
//       "env": { "HEDERA_ACCOUNT_ID": "0.0.x", "HEDERA_KEY": "<testnet ECDSA key>" } } } }
//
// Without a key, list_cameras still works; the paid tools explain what is missing.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { createHash } from "node:crypto";

const NAME = process.env.SPOTCHECK_ENS ?? "spotcheck.eth";
const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com") });
const text = (name, key) => ens.getEnsText({ name: normalize(name), key }).then((v) => v ?? "");

let payingFetch;
async function pay(url) {
  if (!process.env.HEDERA_ACCOUNT_ID || !process.env.HEDERA_KEY) {
    throw new Error("Set HEDERA_ACCOUNT_ID and HEDERA_KEY (a Hedera testnet ECDSA account) in this server's env to pay for answers.");
  }
  if (!payingFetch) {
    const { wrapFetchWithPaymentFromConfig } = await import("@x402/fetch");
    const { createClientHederaSigner } = await import("@x402/hedera");
    const { ExactHederaScheme } = await import("@x402/hedera/exact/client");
    const { PrivateKey } = await import("@hiero-ledger/sdk");
    const signer = createClientHederaSigner(process.env.HEDERA_ACCOUNT_ID, PrivateKey.fromStringECDSA(process.env.HEDERA_KEY), { network: "hedera:testnet" });
    payingFetch = wrapFetchWithPaymentFromConfig(fetch, {
      schemes: [{ network: "hedera:testnet", client: new ExactHederaScheme(signer) }],
      spendControls: { allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "10000000" }] },
    });
  }
  const res = await payingFetch(url);
  const body = await res.json();
  delete body.thumbnail;
  for (const f of body.findings ?? []) delete f.thumbnail;
  const receipt = res.headers.get("payment-response");
  if (receipt) body.yourPayment = JSON.parse(Buffer.from(receipt, "base64").toString()).transaction;
  if (!res.ok) throw new Error(body.error ?? `the router answered ${res.status}`);
  return body;
}

const reply = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const router = () => text(NAME, "agent-endpoint[web]");

const server = new McpServer({ name: "spotcheck", version: "1.0.0" });

server.registerTool("list_cameras", {
  title: "List Spotcheck cameras",
  description: "Lists the cameras on spotcheck.eth: where each one is, what kind of place, which questions it answers and its price. Free.",
  inputSchema: {},
}, async () => {
  const labels = (await text(NAME, "spotcheck.cameras")).split(",").filter(Boolean);
  const cameras = await Promise.all(labels.map(async (label) => {
    const name = `${label}.${NAME}`;
    const [place, kind, geo, status, frames, context] = await Promise.all(
      ["spotcheck.place", "spotcheck.vertical", "spotcheck.geo", "spotcheck.status", "spotcheck.frames", "agent-context"].map((k) => text(name, k)));
    return { camera: label, name, place, kind, geo, status, sellsFrames: frames === "yes", about: context };
  }));
  return reply({ router: await router(), cameras });
});

server.registerTool("ask_camera", {
  title: "Ask one camera",
  description: "Pays one Spotcheck camera (0.05 testnet HBAR) to answer a question about its place from a fresh frame. The answer is signed and logged on Hedera. Every camera answers \"describe\" (what can you see right now). Set frame to also buy the picture (0.01 HBAR more, only from cameras with sellsFrames); its hash is checked against the signed answer.",
  inputSchema: {
    camera: z.string().describe("Camera label from list_cameras, e.g. ev-cp-1"),
    question: z.string().optional().describe("Question id from the camera's description, e.g. status, or describe. Defaults to the camera's first question."),
    frame: z.boolean().optional().describe("Also buy the frame itself, from cameras that sell frames"),
  },
}, async ({ camera, question, frame }) => {
  const body = await pay(`${await router()}?camera=${encodeURIComponent(camera)}${question ? `&q=${encodeURIComponent(question)}` : ""}${frame ? "&frame=1" : ""}`);
  if (!body.frame) return reply(body);
  const { base64, mimeType } = body.frame;
  const matches = createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex") === body.frameHash;
  delete body.frame;
  body.frameCheck = matches ? "The frame's SHA-256 matches the frameHash the camera signed." : "WARNING: the frame does not match the signed frameHash.";
  return { content: [{ type: "text", text: JSON.stringify(body, null, 2) }, { type: "image", data: base64, mimeType }] };
});

server.registerTool("ask_anything", {
  title: "Ask a plain question",
  description: "Pays the Spotcheck router (0.08 testnet HBAR) to answer a plain question about a real place right now. It picks the cameras worth paying, buys their answers and sums them up.",
  inputSchema: { question: z.string().describe("e.g. Is the EV charger at Connaught Place free right now?") },
}, async ({ question }) => reply(await pay(`${await router()}-anything?question=${encodeURIComponent(question)}`)));

await server.connect(new StdioServerTransport());
