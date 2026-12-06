// Adds phone cameras without touching the others: a Hedera account funded by the router, a bond posted back to it,
// a pairing code in data/cameras.json, the camera's ENS records, and its label in spotcheck.cameras on the parent.
// Usage: node scripts/add-phones.mjs phone-2 "Phone camera 2, New Delhi" 28.6145,77.2120 [phone-3 "..." lat,lng ...]
import crypto from "node:crypto";
import fs from "node:fs";
import { AccountCreateTransaction, Hbar, PrivateKey } from "@hiero-ledger/sdk";
import { config } from "../src/config.mjs";
import { PARENT, readText, writeRecords } from "../src/ens.mjs";
import { clientFor, sendHbar } from "../src/hedera.mjs";
import { questionsOf, VERTICALS } from "../src/verticals.mjs";

const ACCOUNTS = "data/accounts.json", CAMERAS = "data/cameras.json";
const BOND = 50_000_000n, PRICE = 2_000_000;
const args = process.argv.slice(2);
const accounts = JSON.parse(fs.readFileSync(ACCOUNTS, "utf8"));
const local = JSON.parse(fs.readFileSync(CAMERAS, "utf8"));

for (let i = 0; i < args.length; i += 3) {
  const [label, place, geo] = args.slice(i, i + 3);
  const role = `cam-${label}`;
  if (!accounts[role]) {
    const key = PrivateKey.generateECDSA();
    const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(key).setInitialBalance(new Hbar(0.6))
      .setMaxAutomaticTokenAssociations(-1).execute(clientFor(config.router));
    const { accountId } = await tx.getReceipt(clientFor(config.router));
    accounts[role] = { accountId: accountId.toString(), key: key.toStringRaw(), evm: key.publicKey.toEvmAddress() };
    fs.writeFileSync(ACCOUNTS, JSON.stringify(accounts, null, 2));
    config.accounts[role] = accounts[role];
  }
  const acct = accounts[role];
  local[label] ??= { role, pair: crypto.randomBytes(4).toString("hex"), price: PRICE, liar: false };
  if (!local[label].bondTx) {
    local[label].bondTx = await sendHbar(acct, config.router.accountId, BOND, `Spotcheck bond ${label}`);
    local[label].bond = BOND.toString();
  }
  local[label].frames = false;
  fs.writeFileSync(CAMERAS, JSON.stringify(local, null, 2));
  const v = VERTICALS.anywhere;
  const context = [
    `# ${place}`,
    `A Spotcheck camera agent (${v.title}). It answers questions about this place from a fresh camera frame, signs each answer and logs it to Hedera topic ${config.topicId}. It never identifies people.`,
    `Questions: ${Object.entries(questionsOf("anywhere")).map(([id, q]) => `${id} (${q.label})`).join("; ")}.`,
    "Frame: not sold; answers only.",
    `Price: ${PRICE / 1e8} HBAR per answer over x402 on hedera:testnet, paid to ${acct.accountId}. Bond: ${Number(BOND) / 1e8} HBAR held by the router.`,
  ].join("\n");
  const tx = await writeRecords(`${label}.${PARENT}`, {
    "agent-context": context,
    "agent-endpoint[web]": `${config.publicUrl}/cam/${label}/answer`,
    "spotcheck.vertical": "anywhere", "spotcheck.place": place, "spotcheck.geo": geo, "spotcheck.price": PRICE,
    "spotcheck.hedera": acct.accountId, "spotcheck.status": "active", "spotcheck.frames": "no",
  }, `0x${acct.evm.replace(/^0x/, "")}`);
  console.log(label, acct.accountId, "ens", tx);
}

const listed = ((await readText(PARENT, "spotcheck.cameras")) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const labels = args.filter((_, i) => i % 3 === 0);
const next = [...new Set([...listed, ...labels])];
if (next.length !== listed.length) console.log(PARENT, await writeRecords(PARENT, { "spotcheck.cameras": next.join(",") }));
for (const label of labels) console.log(`pair ${label}: ${local[label].pair}`);
process.exit(0);
