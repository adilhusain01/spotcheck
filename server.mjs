import crypto from "node:crypto";
import { computeStats } from "./src/compute.mjs";
import express from "express";
import http from "node:http";
import { paymentMiddleware } from "@x402/express";
import { config } from "./src/config.mjs";
import fs from "node:fs";
import { answer, attachPhoneHub, cameraAccount, canAnswer, capturePreview, hasPreview, isCctv, isOnline, localCameras, payoutOf, previewFile, previewUrl } from "./src/cameras.mjs";
import { PARENT } from "./src/ens.mjs";
import { bus, recentEvents } from "./src/events.mjs";
import { ask, askAnything, boardCode, cameras, payerOf, spotCheck } from "./src/router.mjs";
import { routerStats } from "./src/stats.mjs";
import { questionsOf, VERTICALS } from "./src/verticals.mjs";
import { createMarketServer, createResourceServer, hbar, payingFetch } from "./src/x402.mjs";
import { declareDiscoveryExtension } from "@x402/extensions/bazaar";

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));
// The website is hosted separately and calls this server across origins.
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? "https://spotcheck.adilhusain.dev,http://localhost:8787").split(",");
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && ORIGINS.includes(origin)) {
    res.set({
      "access-control-allow-origin": origin, vary: "Origin",
      "access-control-allow-headers": "content-type, x-operator, payment-signature, x-payment",
      "access-control-expose-headers": "payment-response, payment-required",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    });
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// The same answers sold in testnet USDC through the h402 marketplace's facilitator, so agents that pay in USDC
// can buy too and the route can be listed in h402's directory. The HBAR routes below are unchanged.
const MARKET_EXAMPLE = { camera: "phone-1", question: "describe" };
app.get("/.well-known/market-challenge", (req, res) => res.type("text/plain").send((process.env.MARKET_CHALLENGE ?? "").split(",").filter(Boolean).join("\n")));
app.use(paymentMiddleware({
  "POST /api/v1/ask": {
    accepts: [{ scheme: "exact", network: config.network, payTo: config.router.accountId, price: "$0.02" }],
    serviceName: "Spotcheck",
    description: "Ask a live camera about a real place right now (is the EV charger free, how long is the queue, what can you see). The answer comes from a fresh photo, is signed by the camera and logged to Hedera. List cameras for free at GET https://spotcheck-api.adilhusain.dev/api/cameras.",
    mimeType: "application/json",
    tags: ["camera", "real-world", "vision", "ens"],
    extensions: declareDiscoveryExtension({
      bodyType: "json",
      input: MARKET_EXAMPLE,
      inputSchema: {
        type: "object",
        properties: {
          camera: { type: "string", description: "camera label from /api/cameras, e.g. phone-1 or ev-cp-1" },
          question: { type: "string", description: "question id from that camera's list; describe works on every camera" },
        },
        required: ["camera"],
      },
      output: { example: { camera: "phone-1.spotcheck.eth", question: "describe", answer: { scene: "A street corner with two parked cars.", things: ["car", "lamp post"], people_count: 1, notable: null, confidence: 0.9 }, frameHash: "<sha256>", signature: "<camera signature>", hcs: "<topic message link>" } },
    }),
  },
}, createMarketServer()));
app.post("/api/v1/ask", async (req, res) => {
  try {
    const camera = String(req.body?.camera ?? "");
    if (!localCameras()[camera]) throw Object.assign(new Error("unknown camera; see /api/cameras"), { status: 400 });
    res.json(stripFrames(await ask(camera, req.body?.question ? String(req.body.question) : undefined, payerOf(req))));
  } catch (e) { fail(res, e); }
});

const labelOf = (ctx) => ctx.path.split("/")[2];
const queryOf = (ctx) => Object.fromEntries(new URL(ctx.adapter.getUrl(), "http://local").searchParams);
// A frame is sold only when asked for and only from cameras whose owner allows it.
const wantsFrame = (q) => q.frame === "1" && !!localCameras()[q.camera]?.frames;
app.use(paymentMiddleware({
  // A camera agent's own paid endpoint: the router pays the camera's Hedera account.
  "GET /cam/:label/answer": {
    accepts: {
      scheme: "exact", network: config.network,
      payTo: (ctx) => payoutOf(labelOf(ctx)) ?? config.router.accountId,
      price: (ctx) => hbar(BigInt(localCameras()[labelOf(ctx)]?.price ?? 2_000_000)),
    },
    description: "One fresh, signed answer from this camera",
  },
  // The router's paid endpoint, open to any agent with a Hedera testnet account.
  "GET /api/ask": {
    accepts: { scheme: "exact", network: config.network, payTo: config.router.accountId, price: (ctx) => hbar(config.askPrice + (wantsFrame(queryOf(ctx)) ? config.framePrice : 0n)) },
    description: "Ask a Spotcheck camera a question about its place, answered from a live frame",
  },
  "GET /api/ask-anything": {
    accepts: { scheme: "exact", network: config.network, payTo: config.router.accountId, price: hbar(config.askAnythingPrice) },
    description: "Ask a plain question about a real place; the router picks and pays the cameras",
  },
}, createResourceServer()));

// Operator-only routes refuse when no passcode is configured, rather than opening up.
const isOperator = (req) => !!process.env.OPERATOR_PASSCODE && req.get("x-operator") === process.env.OPERATOR_PASSCODE;

// The demo wallet pays for website asks, so they are rate limited per visitor and overall.
const demoHits = new Map();
let demoHour = { start: Date.now(), count: 0 };
function demoLimit(req, res, next) {
  const now = Date.now();
  if (now - demoHour.start > 3_600_000) demoHour = { start: now, count: 0 };
  const ip = req.ip;
  if (now - (demoHits.get(ip) ?? 0) < 15_000) return res.status(429).json({ error: "One demo question every 15 seconds, please." });
  if (++demoHour.count > 60) return res.status(429).json({ error: "The demo wallet's hourly budget is spent. Ask from your own agent below." });
  demoHits.set(ip, now);
  next();
}
// Frames go only to the website's own demo asks; paying agents get the fields, hash and signature.
const DEMO_TOKEN = crypto.randomBytes(16).toString("hex");
const withFrames = (req) => req.get("x-demo-token") === DEMO_TOKEN;
const stripFrames = (body) => {
  delete body.thumbnail;
  for (const f of body.findings ?? []) delete f.thumbnail;
  return body;
};

const fail = (res, e) => res.status(e.status ?? 500).json({ error: e.message });

app.get("/cam/:label/answer", async (req, res) => {
  try { res.json(await answer(req.params.label, req.query.vertical, req.query.q, req.query.payer || null)); }
  catch (e) { fail(res, e); }
});

app.get("/api/ask", async (req, res) => {
  try {
    const frame = wantsFrame(req.query);
    const body = await ask(String(req.query.camera), req.query.q ? String(req.query.q) : undefined, payerOf(req), { frame });
    if (withFrames(req)) return res.json(body);
    if (frame && body.thumbnail) {
      // The frame's SHA-256 is the frameHash the camera signed, so the asker can check it is the same picture.
      body.frame = { mimeType: "image/jpeg", base64: body.thumbnail.split(",")[1], check: "sha256 of the decoded bytes equals frameHash" };
    }
    res.json(stripFrames(body));
  }
  catch (e) { fail(res, e); }
});

app.get("/api/ask-anything", async (req, res) => {
  try {
    const body = await askAnything(String(req.query.question ?? "").slice(0, 300), payerOf(req));
    res.json(withFrames(req) ? body : stripFrames(body));
  }
  catch (e) { fail(res, e); }
});

// The ask box on the website pays from a demo wallet we fund. Its payments are not counted as revenue.
const demoFetch = payingFetch(config.accounts["test-asker"].accountId, config.accounts["test-asker"].key);
app.post("/api/demo-ask", demoLimit, async (req, res) => {
  try {
    const r = await demoFetch(`http://localhost:${config.port}/api/ask?camera=${encodeURIComponent(req.body.camera)}&q=${encodeURIComponent(req.body.q)}${req.body.frame ? "&frame=1" : ""}`, { headers: { "x-demo-token": DEMO_TOKEN } });
    const body = await r.json();
    const settled = r.headers.get("payment-response");
    res.status(r.status).json({ ...body, askerPayment: settled ? JSON.parse(Buffer.from(settled, "base64")) : null });
  } catch (e) { fail(res, e); }
});

app.post("/api/demo-ask-anything", demoLimit, async (req, res) => {
  try {
    const r = await demoFetch(`http://localhost:${config.port}/api/ask-anything?question=${encodeURIComponent(String(req.body.question ?? "").slice(0, 300))}`, { headers: { "x-demo-token": DEMO_TOKEN } });
    const body = await r.json();
    const settled = r.headers.get("payment-response");
    res.status(r.status).json({ ...body, askerPayment: settled ? JSON.parse(Buffer.from(settled, "base64")) : null });
  } catch (e) { fail(res, e); }
});

app.get("/api/cameras", async (req, res) => {
  try {
    const list = await cameras(req.query.fresh === "1");
    res.json({
      parent: PARENT, router: config.router.accountId, topic: config.topicId, askPrice: config.askPrice.toString(),
      cameras: list.map((c) => ({ ...c, price: c.price.toString(), online: canAnswer(c.label),
        preview: hasPreview(c.label) ? `${previewUrl(c.label)}?v=${Math.round(fs.statSync(previewFile(c.label)).mtimeMs)}` : c.preview ?? null,
        frames: !!localCameras()[c.label]?.frames,
        publisher: localCameras()[c.label]?.public ?? null,
        kind: !localCameras()[c.label]?.public ? "phone" : /Park Service/.test(localCameras()[c.label].public) ? "park" : "road",
        questions: Object.entries(questionsOf(c.vertical)).map(([id, q]) => ({ id, label: q.label })) })),
    });
  } catch (e) { fail(res, e); }
});

// The preview still of each view, free to anyone, so agents know what a camera sees before they pay.
app.get("/api/preview/:file", (req, res) => {
  const label = String(req.params.file).replace(/\.jpg$/, "");
  if (!/^[a-z0-9-]{1,40}$/.test(label) || !hasPreview(label)) return res.status(404).json({ error: "no preview for this camera yet" });
  res.set("cache-control", "public, max-age=300").type("jpg").send(fs.readFileSync(previewFile(label)));
});
// A camera's owner retakes the preview after moving it; the pairing code proves ownership.
app.post("/api/preview/:label/retake", demoLimit, async (req, res) => {
  const cam = localCameras()[req.params.label];
  const owner = cam && typeof req.body?.pair === "string" && req.body.pair === cam.pair;
  if (!owner && !isOperator(req)) return res.status(403).json({ error: "Wrong pairing code for this camera." });
  try { await capturePreview(req.params.label, { force: true }); res.json({ ok: true, preview: previewUrl(req.params.label) }); } catch (e) { fail(res, e); }
});

app.get("/api/verticals", (req, res) => res.json(Object.fromEntries(Object.entries(VERTICALS).map(([k, v]) => [k, { ...v, questions: questionsOf(k) }]))));
// The verification code is secret: only the operator's display may read it.
app.get("/api/board", (req, res) => {
  if (!isOperator(req)) return res.status(401).json({ error: "operator only" });
  res.json({ code: boardCode().code });
});
app.get("/api/stats", async (req, res) => { try { res.json({ ...(await routerStats()), compute: computeStats() }); } catch (e) { fail(res, e); } });

app.post("/api/spotcheck/:label", async (req, res) => {
  if (!isOperator(req)) return res.status(401).json({ error: "operator only" });
  try { res.json(await spotCheck(req.params.label)); } catch (e) { fail(res, e); }
});

app.get("/api/events", (req, res) => {
  res.set({ "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  res.flushHeaders();
  for (const e of recentEvents().slice(0, 20).reverse()) res.write(`data: ${JSON.stringify(e)}\n\n`);
  const on = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  bus.on("event", on);
  req.on("close", () => bus.off("event", on));
});

app.use(express.static("public", { extensions: ["html"] }));

const server = http.createServer(app);
attachPhoneHub(server);
server.listen(config.port, () => console.log(`Spotcheck on ${config.publicUrl} (router ${config.router.accountId}, ${PARENT})`));
