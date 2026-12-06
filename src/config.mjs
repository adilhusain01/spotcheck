import "dotenv/config";
import fs from "node:fs";

const accounts = JSON.parse(fs.readFileSync(new URL("../data/accounts.json", import.meta.url), "utf8"));

export const config = {
  port: Number(process.env.PORT ?? 8787),
  publicUrl: (process.env.PUBLIC_URL ?? "http://localhost:8787").replace(/\/$/, ""),
  network: "hedera:testnet",
  facilitatorUrl: process.env.X402_FACILITATOR_URL ?? "https://x402.org/facilitator",
  topicId: accounts.topicId,
  router: accounts.router,
  accounts,
  // Prices in tinybars (1 HBAR = 100,000,000 tinybars).
  askPrice: 5_000_000n, // 0.05 HBAR paid by the asker to the router for one named camera
  askAnythingPrice: 8_000_000n,
  framePrice: 1_000_000n, // 0.01 HBAR more for the frame itself, from cameras whose owner allows it // 0.08 HBAR for a plain question; the router may buy from two cameras
  vision: {
    url: process.env.VISION_URL, // chat endpoint of a vision model that accepts image_url content
    token: process.env.VISION_TOKEN,
  },
  ens: {
    rpcUrl: process.env.SEPOLIA_RPC_URL,
    ownerKey: process.env.ENS_OWNER_KEY,
    parent: process.env.ENS_PARENT_NAME,
    resolver: process.env.ENS_RESOLVER,
  },
};
