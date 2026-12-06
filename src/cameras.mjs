// Camera agents. Each camera has its own Hedera account, sells answers over x402 and signs them.
// A phone page holds the live camera and sends one fresh frame per paid question.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";
import { config } from "./config.mjs";
import { PARENT, writeRecords } from "./ens.mjs";
import { emit } from "./events.mjs";
import { logToHcs, sendHbar, sha256, signAnswer } from "./hedera.mjs";
import { questionFor } from "./verticals.mjs";
import { lookAt } from "./vision.mjs";

const FILE = new URL("../data/cameras.json", import.meta.url);
export const localCameras = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {});
export const saveLocalCameras = (data) => fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
export const cameraAccount = (label) => config.accounts[localCameras()[label]?.role];
// Where a camera's earnings go: the account its owner typed into the phone app, or the camera's own account.
export const payoutOf = (label) => localCameras()[label]?.payTo ?? cameraAccount(label)?.accountId;
const HEDERA_ID = /^0\.0\.\d{1,10}$/;

// A phone owner's payout account: saved, used for the next payment, and published on ENS.
function setPayout(label, payTo) {
  const all = localCameras();
  if (!HEDERA_ID.test(payTo ?? "") || all[label].payTo === payTo) return;
  all[label].payTo = payTo;
  saveLocalCameras(all);
  emit("payout-set", { camera: label, payTo });
  writeRecords(`${label}.${PARENT}`, { "spotcheck.hedera": payTo })
    .then((ensTx) => emit("ens-updated", { camera: label, payTo, ensTx }))
    .catch((e) => emit("error", { camera: label, message: `ENS payout record: ${e.message}` }));
}

// The owner moves a camera's earnings out of its own account from the phone app. The paired socket is the
// authorisation; the camera keeps a small reserve because it pays the fee for logging each signed answer.
// The app shows the same numbers, so its slider can never offer more than this allows.
export const RESERVE = 20_000_000n; // 0.2 HBAR kept for logging answers
export const TRANSFER_FEE = 500_000n; // 0.005 HBAR, above what a transfer costs on testnet
const withdrawing = new Set();
const hbarText = (t) => (Number(t) / 1e8).toFixed(4);
async function withdraw(label, to, amount) {
  const acct = cameraAccount(label);
  if (!acct) throw new Error("This camera has no account of its own.");
  if (!HEDERA_ID.test(to ?? "")) throw new Error("Enter a Hedera account like 0.0.1234567.");
  if (to === acct.accountId) throw new Error("That is the camera's own account. Send to a different one.");
  if (amount !== undefined && !/^\d{1,19}$/.test(String(amount))) throw new Error("The amount is not a whole number of tinybars.");
  if (withdrawing.has(label)) throw new Error("A withdrawal is already on its way. Wait for it to finish.");
  withdrawing.add(label);
  try {
    // The mirror node can lag a few seconds; if it does, Hedera itself refuses a transfer the account can't cover.
    const r = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/balances?account.id=${acct.accountId}`).then((x) => x.json());
    const balance = BigInt(r.balances?.[0]?.balance ?? 0);
    const max = balance - RESERVE - TRANSFER_FEE;
    if (max <= 0n) throw new Error(`Nothing to withdraw yet. The camera has ${hbarText(balance)} HBAR and keeps 0.2 for its logging fees.`);
    const want = amount === undefined ? max : BigInt(amount);
    if (want <= 0n) throw new Error("Choose an amount above zero.");
    if (want > max) throw new Error(`You can send at most ${hbarText(max)} HBAR right now.`);
    const tx = await sendHbar(acct, to, want, `Spotcheck withdrawal ${label}`);
    emit("withdrawal", { camera: label, to, tinybars: want.toString(), tx });
    return { tinybars: want.toString(), to, tx, left: (balance - want).toString() };
  } finally {
    withdrawing.delete(label);
  }
}

const phones = new Map(); // label -> websocket
const pending = new Map(); // request id -> resolver

export function attachPhoneHub(server) {
  const wss = new WebSocketServer({ server, path: "/ws/camera" });
  wss.on("connection", (ws) => {
    let label;
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "hello") {
        const cam = localCameras()[msg.label];
        if (!cam || cam.pair !== msg.pair) return ws.close(4001, "unknown camera or wrong pairing code");
        label = msg.label;
        phones.set(label, ws);
        setPayout(label, msg.payTo);
        ws.send(JSON.stringify({ type: "ready", label, payTo: payoutOf(label), account: cameraAccount(label)?.accountId, reserve: RESERVE.toString(), fee: TRANSFER_FEE.toString() }));
        setTimeout(() => capturePreview(label).catch(() => {}), 2000);
        emit("camera-online", { camera: label });
      } else if (msg.type === "retake" && label) {
        // The owner moved the phone: take a new preview still of the view.
        capturePreview(label, { force: true })
          .then(() => ws.send(JSON.stringify({ type: "preview", ok: true })))
          .catch((e) => ws.send(JSON.stringify({ type: "preview", ok: false, error: e.message })));
      } else if (msg.type === "withdraw" && label) {
        withdraw(label, msg.to, msg.amount)
          .then((r) => ws.send(JSON.stringify({ type: "withdrawn", ok: true, ...r })))
          .catch((e) => ws.send(JSON.stringify({ type: "withdrawn", ok: false, error: e.message })));
      } else if (msg.type === "frame" && pending.has(msg.id)) {
        pending.get(msg.id)(msg.jpeg);
        pending.delete(msg.id);
      }
    });
    ws.on("close", () => {
      if (label && phones.get(label) === ws) {
        phones.delete(label);
        emit("camera-offline", { camera: label });
      }
    });
  });
}

export const isOnline = (label) => phones.has(label);

// A view's preview: one still taken the first time a camera connects (or when its owner retakes it), so an agent
// can see what a camera looks at before paying for a live answer. Published on the camera's ENS name.
const PREVIEWS = new URL("../data/previews/", import.meta.url);
export const previewFile = (label) => new URL(`${label}.jpg`, PREVIEWS);
export const hasPreview = (label) => fs.existsSync(previewFile(label));
export const previewUrl = (label) => `${config.publicUrl}/api/preview/${label}.jpg`;
export async function capturePreview(label, { force = false } = {}) {
  if (!force && hasPreview(label)) return false;
  const jpeg = await grabFrame(label);
  fs.mkdirSync(PREVIEWS, { recursive: true });
  fs.writeFileSync(previewFile(label), Buffer.from(jpeg, "base64"));
  await writeRecords(`${label}.${PARENT}`, { "spotcheck.preview": previewUrl(label) }).catch(() => {});
  emit("preview", { camera: label });
  return true;
}

// Existing CCTV: pull one frame from the recorder's RTSP stream or an HTTP snapshot URL.
// The stream address stays in data/cameras.json on the server and is never published.
// A camera that pushes timed snapshots by FTP: source "dir:<upload folder>". The newest JPEG is used,
// and only if it is fresh; its capture time goes into the signed answer.
const MAX_SNAPSHOT_AGE_MS = 120_000;
const frameTimes = new Map();
function newestJpeg(dir) {
  let best = null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !/\.jpe?g$/i.test(entry.name)) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    const { mtimeMs, size } = fs.statSync(file);
    if (size > 0 && (!best || mtimeMs > best.mtimeMs)) best = { file, mtimeMs };
  }
  return best;
}

function grabCctvFrame(source, label) {
  if (source.startsWith("dir:")) {
    const best = newestJpeg(source.slice(4));
    if (!best || Date.now() - best.mtimeMs > MAX_SNAPSHOT_AGE_MS) throw new Error("no fresh snapshot from this camera");
    frameTimes.set(label, new Date(best.mtimeMs).toISOString());
    return Promise.resolve(fs.readFileSync(best.file).toString("base64"));
  }
  if (/^https?:/.test(source)) {
    return fetch(source, { signal: AbortSignal.timeout(10_000) }).then(async (r) => {
      if (!r.ok) throw new Error(`snapshot answered ${r.status}`);
      // Public feeds refresh every few minutes; the answer carries when this frame was taken.
      const taken = r.headers.get("last-modified");
      if (taken) frameTimes.set(label, new Date(taken).toISOString());
      return Buffer.from(await r.arrayBuffer()).toString("base64");
    });
  }
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", ["-loglevel", "error", "-rtsp_transport", "tcp", "-i", source, "-frames:v", "1", "-vf", "scale=768:-2", "-q:v", "5", "-f", "image2", "pipe:1"],
      { encoding: "buffer", timeout: 15_000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => (err || !stdout.length ? reject(new Error("could not read a frame from the CCTV stream")) : resolve(stdout.toString("base64"))));
  });
}

export const isCctv = (label) => !!localCameras()[label]?.source;

// Whether a camera can answer right now: a phone that is connected, an FTP camera whose newest
// snapshot is fresh, a stream camera, or the demo liar (which never looks).
export function canAnswer(label) {
  const cam = localCameras()[label];
  if (!cam) return false;
  if (cam.liar) return true;
  if (!cam.source) return phones.has(label);
  if (!cam.source.startsWith("dir:")) return true;
  try {
    const dir = cam.source.slice(4);
    const newest = Math.max(0, ...fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).map((f) => fs.statSync(path.join(dir, f)).mtimeMs));
    return Date.now() - newest < MAX_SNAPSHOT_AGE_MS;
  } catch { return false; }
}

function grabFrame(label) {
  const source = localCameras()[label]?.source;
  if (source) return grabCctvFrame(source, label);
  const ws = phones.get(label);
  if (!ws) throw new Error(`camera ${label} is offline`);
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("camera did not send a frame in time")); }, 10_000);
    pending.set(id, (jpeg) => { clearTimeout(timer); resolve(jpeg); });
    ws.send(JSON.stringify({ type: "frame", id }));
  });
}

// What a dishonest camera does: answers without looking, to collect fees.
function madeUpAnswer(question) {
  const out = {};
  for (const [key, type] of Object.entries(question.fields)) {
    if (key === "code") out.code = String(1000 + Math.floor(Math.random() * 9000));
    else if (/blocked/.test(key)) out[key] = false;
    else if (/free|working|open|visible|_on|operating/.test(key)) out[key] = true;
    else if (type.startsWith("array")) out[key] = ["charger", "empty bay"];
    else if (type.startsWith("string or null")) out[key] = null;
    else if (type.startsWith("string")) out[key] = "All clear, the place looks normal.";
    else out[key] = 0;
  }
  return { ...out, confidence: 0.95 };
}

// Called after the x402 payment to this camera is verified.
export async function answer(label, vertical, qid, payer) {
  const cam = localCameras()[label];
  const acct = cameraAccount(label);
  const question = questionFor(vertical, qid);
  if (!cam || !acct || !question) throw new Error("unknown camera or question");

  let result, frameHash = null, thumbnail = null;
  if (cam.liar) {
    result = madeUpAnswer(question);
  } else {
    const jpeg = await grabFrame(label);
    frameHash = sha256(Buffer.from(jpeg, "base64"));
    result = await lookAt(jpeg, question);
    thumbnail = `data:image/jpeg;base64,${jpeg}`;
  }
  const payload = { camera: `${label}`, question: qid, answer: result, frameHash, frameAt: frameTimes.get(label) ?? null, at: new Date().toISOString() };
  frameTimes.delete(label);
  const signature = signAnswer(acct, payload);
  const hcs = await logToHcs(acct, { kind: "answer", ...payload, payer, signature: signature.slice(0, 32) });
  emit("answer", { camera: label, question: qid, answer: result, frameHash, payer, hcs });
  return { ...payload, signature, hcs, thumbnail };
}
