// Lists the demo cameras: pairing codes and bonds locally, public records on ENS.
// Re-run with a new PUBLIC_URL to point every endpoint at a new deployment.
import crypto from "node:crypto";
import fs from "node:fs";
import { config } from "../src/config.mjs";
import { PARENT, writeRecords } from "../src/ens.mjs";
import { sendHbar } from "../src/hedera.mjs";
import { questionsOf, VERTICALS } from "../src/verticals.mjs";

const FILE = "data/cameras.json";
const BOND = 50_000_000n; // 0.5 HBAR posted by each camera to the router
const DEMO = [
  { label: "ev-cp-1", role: "cam-ev-1", vertical: "ev-charger", place: "EV charger, Connaught Place car park, New Delhi", geo: "28.6315,77.2167", price: 2_000_000, frames: true },
  { label: "chai-janpath-1", role: "cam-ev-2", vertical: "shop-queue", place: "Tea stall counter, Janpath, New Delhi", geo: "28.6250,77.2186", price: 2_000_000 },
  { label: "ev-cyberhub-1", role: "cam-liar", vertical: "ev-charger", place: "EV charger, Cyber Hub, Gurugram", geo: "28.4950,77.0890", price: 2_000_000, liar: true },
  { label: "site-faridabad-1", role: "cam-site-1", vertical: "construction-site", place: "Construction site, Faridabad", geo: "28.41,77.31", price: 2_000_000 },
  // A spare phone running the Android app; its earnings go to the account typed into the app.
  { label: "phone-1", role: "cam-phone-1", vertical: "anywhere", place: "Phone camera, New Delhi", geo: "28.6139,77.2090", price: 2_000_000 },
];

const local = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {};
for (const cam of DEMO) {
  const acct = config.accounts[cam.role];
  local[cam.label] ??= { role: cam.role, pair: crypto.randomBytes(4).toString("hex"), price: cam.price, liar: !!cam.liar };
  if (!local[cam.label].bondTx || local[cam.label].bond === "0") {
    local[cam.label].bondTx = await sendHbar(acct, config.router.accountId, BOND, `Spotcheck bond ${cam.label}`);
    local[cam.label].bond = BOND.toString();
  }
  local[cam.label].frames = !!cam.frames; // the owner's choice: may askers buy the frame itself?
  fs.writeFileSync(FILE, JSON.stringify(local, null, 2));
  const v = VERTICALS[cam.vertical];
  const context = [
    `# ${cam.place}`,
    `A Spotcheck camera agent (${v.title}). It answers questions about this place from a fresh camera frame, signs each answer and logs it to Hedera topic ${config.topicId}. It never identifies people.`,
    `Questions: ${Object.entries(questionsOf(cam.vertical)).map(([id, q]) => `${id} (${q.label})`).join("; ")}.`,
    cam.frames ? `Frame: add frame=1 to buy the frame itself for ${Number(config.framePrice) / 1e8} HBAR more; its SHA-256 is the signed frameHash.` : "Frame: not sold; answers only.",
    `Price: ${cam.price / 1e8} HBAR per answer over x402 on hedera:testnet, paid to ${acct.accountId}. Bond: ${Number(BOND) / 1e8} HBAR held by the router.`,
  ].join("\n");
  const tx = await writeRecords(`${cam.label}.${PARENT}`, {
    "agent-context": context,
    "agent-endpoint[web]": `${config.publicUrl}/cam/${cam.label}/answer`,
    "spotcheck.vertical": cam.vertical,
    "spotcheck.place": cam.place,
    "spotcheck.geo": cam.geo,
    "spotcheck.price": cam.price,
    "spotcheck.hedera": acct.accountId,
    "spotcheck.status": "active",
    "spotcheck.frames": cam.frames ? "yes" : "no",
  }, acct.evm.startsWith("0x") ? acct.evm : `0x${acct.evm}`);
  console.log(cam.label, tx);
}
const routerContext = [
  "# Spotcheck router",
  "Ask a camera at a real place a question and get an answer from a live frame within seconds. Cameras are subnames of this name; the list is in spotcheck.cameras.",
  `Pay ${Number(config.askPrice) / 1e8} HBAR per question over x402 on hedera:testnet to ${config.router.accountId}.`,
  `GET ${config.publicUrl}/api/ask?camera=<label>&q=<question id>. Catalogue: ${config.publicUrl}/api/cameras.`,
  "The router spot checks cameras with a code only it knows, and prunes cameras that lie.",
].join("\n");
const tx = await writeRecords(PARENT, {
  "agent-context": routerContext,
  "agent-endpoint[web]": `${config.publicUrl}/api/ask`,
  "spotcheck.hedera": config.router.accountId,
  "spotcheck.topic": config.topicId,
  "spotcheck.cameras": DEMO.map((c) => c.label).join(","),
  "spotcheck.pruned": "",
  description: "Pay-per-question live views of real places, for AI agents.",
  url: process.env.SITE_URL ?? "https://spotcheck.adilhusain.dev",
}, config.router.evm.startsWith("0x") ? config.router.evm : `0x${config.router.evm}`);
console.log(PARENT, tx);
