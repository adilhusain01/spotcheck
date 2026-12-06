// The router agent: finds cameras through ENS, buys their answers over x402, sells them on,
// spot checks cameras and prunes the ones that lie. It has its own Hedera account.
import { Transaction } from "@hiero-ledger/sdk";
import { config } from "./config.mjs";
import { discoverCameras, PARENT, writeMany, writeRecords } from "./ens.mjs";
import { emit } from "./events.mjs";
import { hashscanTx, logToHcs, sendHbar } from "./hedera.mjs";
import { cameraAccount, canAnswer, localCameras, saveLocalCameras } from "./cameras.mjs";
import { plan, summarise } from "./planner.mjs";
import { questionsOf, VERTICALS } from "./verticals.mjs";
import { payingFetch } from "./x402.mjs";

const router = config.router;
// Guardrail: the router never signs a single payment above 0.05 HBAR.
const routerFetch = payingFetch(router.accountId, router.key, 5_000_000n);

let cache = { at: 0, cameras: [] };
export async function cameras(force = false) {
  if (force || Date.now() - cache.at > 30_000) cache = { at: Date.now(), cameras: await discoverCameras() };
  return cache.cameras;
}

export function decodePaymentResponse(header) {
  if (!header) return null;
  try { return JSON.parse(Buffer.from(header, "base64").toString("utf8")); } catch { return null; }
}

// Who paid: the account debited in the signed Hedera transfer inside the x402 payment header.
export function payerOf(req) {
  const h = req.get("payment-signature") ?? req.get("x-payment");
  if (!h) return null;
  try {
    const p = JSON.parse(Buffer.from(h, "base64").toString("utf8"));
    const tx = Transaction.fromBytes(Buffer.from(p.payload.transaction, "base64"));
    for (const [account, amount] of tx.hbarTransfers ?? []) if (amount.isNegative()) return account.toString();
    return null;
  } catch { return null; }
}

const recentAskers = new Map(); // camera label -> payer account ids

async function buyAnswer(cam, qid, payer, extra = "") {
  const url = `${cam.endpoint}?vertical=${encodeURIComponent(cam.vertical)}&q=${qid}&payer=${payer ?? ""}${extra}`;
  const res = await routerFetch(url);
  if (!res.ok) {
    const why = await res.json().then((b) => b.error).catch(() => null);
    throw Object.assign(new Error(`${cam.label} could not answer${why ? `: ${why}` : ""}. You were not charged.`), { status: 503 });
  }
  const body = await res.json();
  const paid = decodePaymentResponse(res.headers.get("payment-response"));
  return { body, cameraPaymentTx: paid?.transaction ?? null };
}

export async function ask(label, qid, payer, { frame = false } = {}) {
  const cam = (await cameras()).find((c) => c.label === label);
  if (!cam) throw Object.assign(new Error(`no camera named ${label}.${PARENT}`), { status: 404 });
  if (cam.status !== "active") throw Object.assign(new Error(`${cam.name} was pruned after failing a spot check`), { status: 410 });
  if (cam.price > config.askPrice) throw Object.assign(new Error("camera costs more than the ask price"), { status: 409 });
  if (!canAnswer(label)) throw Object.assign(new Error(`${cam.name} is offline right now. You were not charged.`), { status: 503 });
  const questions = questionsOf(cam.vertical);
  if (!questions[qid]) qid = Object.keys(questions)[0]; // no or unknown question: the camera's first one
  const { body, cameraPaymentTx } = await buyAnswer(cam, qid, payer);
  if (payer) recentAskers.set(label, [...(recentAskers.get(label) ?? []), payer].slice(-5));
  const hcs = await logToHcs(router, {
    kind: "sale", camera: cam.name, question: qid, payer, frame, earned: (config.askPrice + (frame ? config.framePrice : 0n)).toString(),
    spent: cam.price.toString(), cameraPaymentTx,
  });
  emit("sale", { camera: label, payer, earned: Number(config.askPrice + (frame ? config.framePrice : 0n)), spent: Number(cam.price), cameraPaymentTx, hcs });
  return {
    camera: cam.name, place: cam.place, question: qid,
    label: questions[qid]?.label,
    answer: body.answer, frameHash: body.frameHash, frameAt: body.frameAt, signature: body.signature, at: body.at,
    thumbnail: body.thumbnail,
    proof: {
      cameraAnswerHcs: body.hcs, routerSaleHcs: hcs,
      routerPaidCamera: cameraPaymentTx && hashscanTx(cameraPaymentTx),
      topic: `https://hashscan.io/testnet/topic/${config.topicId}`,
    },
  };
}

// The agentic path: a plain question in, the router decides which cameras are worth paying for.
export async function askAnything(question, payer) {
  const active = (await cameras()).filter((c) => c.status === "active" && canAnswer(c.label)); // only cameras that can answer now
  const p = await plan(question, active);
  const chosen = (p.cameras ?? []).map((l) => active.find((c) => c.label === l)).filter(Boolean).slice(0, 2);
  emit("plan", { question, cameras: chosen.map((c) => c.label), why: p.why, payer });
  if (!chosen.length) return { question, answer: `No Spotcheck camera can answer that yet. ${p.why ?? ""}`.trim(), plan: p, findings: [] };
  const findings = await Promise.all(chosen.map(async (cam) => {
    // Use the planned question if this camera's kind offers it, otherwise its first question.
    const offered = Object.keys(questionsOf(cam.vertical));
    const qid = offered.includes(p.question_id) ? p.question_id : offered[0];
    try {
      const { body, cameraPaymentTx } = await buyAnswer(cam, qid, payer);
      return { camera: cam.name, place: cam.place, answer: body.answer, frameHash: body.frameHash, frameAt: body.frameAt, hcs: body.hcs, cameraPaymentTx, thumbnail: body.thumbnail };
    } catch (e) { return { camera: cam.name, place: cam.place, error: e.message }; }
  }));
  const bought = findings.filter((f) => !f.error);
  const spent = bought.reduce((sum, f) => sum + Number(active.find((c) => c.name === f.camera).price), 0);
  // An error response means x402 never settles, so the asker is not charged for nothing.
  if (!bought.length) throw Object.assign(new Error(`The cameras chosen (${chosen.map((c) => c.label).join(", ")}) did not answer, so you were not charged.`), { status: 502 });
  const answer = await summarise(question, bought.map(({ thumbnail, ...f }) => f));
  const hcs = await logToHcs(router, { kind: "sale", question, cameras: bought.map((f) => f.camera), payer, earned: config.askAnythingPrice.toString(), spent: String(spent) });
  emit("sale", { camera: bought.map((f) => f.camera.split(".")[0]).join(" + "), payer, earned: Number(config.askAnythingPrice), spent, hcs });
  return { question, answer, plan: p, findings, proof: { routerSaleHcs: hcs, topic: `https://hashscan.io/testnet/topic/${config.topicId}` } };
}

// ---- Spot checks ----
let board = { code: null, previous: null, at: 0 };
export function boardCode() {
  if (!board.code || Date.now() - board.at > 30_000) {
    board = { code: String(1000 + Math.floor(Math.random() * 9000)), previous: board.code, at: Date.now() };
  }
  return board;
}

export async function spotCheck(label) {
  const cam = (await cameras(true)).find((c) => c.label === label);
  if (!cam || cam.status !== "active") throw Object.assign(new Error("camera not active"), { status: 404 });
  emit("spotcheck-start", { camera: label });
  // One misread digit must not prune an honest camera: a mismatch is checked again at once,
  // and only two confident wrong codes in a row count as a fail.
  const read = async () => {
    const { code, previous } = boardCode();
    const { body, cameraPaymentTx } = await buyAnswer(cam, "spotcheck", router.accountId);
    const seen = body.answer?.code ? String(body.answer.code).replace(/\D/g, "") : null;
    const outcome = !seen || seen.length !== 4 ? "inconclusive" : seen === code || seen === previous ? "pass" : "mismatch";
    return { code, seen, outcome, cameraPaymentTx };
  };
  let r = await read();
  if (r.outcome === "mismatch") r = { ...(await read()), first: r.seen };
  const { code, seen, cameraPaymentTx } = r;
  const verdict = r.outcome === "mismatch" ? "fail" : r.outcome;
  const hcs = await logToHcs(router, { kind: "spotcheck", camera: cam.name, expected: code, seen, verdict, cameraPaymentTx });
  const name = `${label}.${PARENT}`;
  emit("spotcheck", { camera: label, expected: code, seen, verdict, hcs });
  // ENS writes take a block or two, so they finish in the background and report to the feed.
  const after = verdict === "pass"
    ? writeRecords(name, { "spotcheck.score": cam.score + 1, "spotcheck.checks": cam.checks + 1 }).then((ensTx) => ({ ensTx, refunds: [] }))
    : verdict === "fail" ? prune(cam, `said ${seen}, card showed ${code}`) : null;
  if (after) {
    after.then(({ ensTx, refunds }) => { cache.at = 0; emit("ens-updated", { camera: label, verdict, ensTx, refunds }); })
      .catch((e) => emit("error", { camera: label, message: e.message }));
  }
  return { camera: name, expected: code, seen, verdict, hcs, cameraPaymentTx };
}

// Pruning: the camera's ENS listing is marked pruned and removed from the index,
// and its bond goes back to the people it recently served.
async function prune(cam, reason) {
  const all = await cameras(true);
  const remaining = all.filter((c) => c.label !== cam.label && c.status === "active").map((c) => c.label);
  const pruned = [...all.filter((c) => c.status !== "active").map((c) => c.label), cam.label];
  const ensTx = await writeMany({
    [`${cam.label}.${PARENT}`]: {
      "spotcheck.status": "pruned",
      "agent-context": `Pruned by the Spotcheck router on ${new Date().toISOString()}: failed a spot check (${reason}).`,
    },
    [PARENT]: { "spotcheck.cameras": remaining.join(","), "spotcheck.pruned": [...new Set(pruned)].join(",") },
  });
  const local = localCameras();
  const bond = BigInt(local[cam.label]?.bond ?? 0);
  if (local[cam.label]) { local[cam.label].bond = "0"; delete local[cam.label].bondTx; saveLocalCameras(local); } // the bond is spent once
  const askers = [...new Set(recentAskers.get(cam.label) ?? [])].filter((a) => a && a !== router.accountId);
  const refunds = [];
  if (bond > 0n && askers.length) {
    const share = bond / BigInt(askers.length);
    for (const a of askers) refunds.push({ to: a, tx: await sendHbar(router, a, share, `Spotcheck refund: ${cam.label} pruned`) });
  }
  await logToHcs(router, { kind: "prune", camera: cam.name, reason, refunds });
  return { ensTx, refunds };
}

export { cameraAccount };
