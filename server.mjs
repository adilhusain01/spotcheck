import express from "express";
import http from "node:http";
import { paymentMiddleware } from "@x402/express";
import { config } from "./src/config.mjs";
import { answer, attachPhoneHub, cameraAccount, isOnline, localCameras } from "./src/cameras.mjs";
import { PARENT } from "./src/ens.mjs";
import { bus, recentEvents } from "./src/events.mjs";
import { ask, askAnything, boardCode, cameras, payerOf, spotCheck } from "./src/router.mjs";
import { routerStats } from "./src/stats.mjs";
import { VERTICALS } from "./src/verticals.mjs";
import { createResourceServer, hbar, payingFetch } from "./src/x402.mjs";

const app = express();
app.use(express.json({ limit: "2mb" }));

const labelOf = (ctx) => ctx.path.split("/")[2];
app.use(paymentMiddleware({
  // A camera agent's own paid endpoint: the router pays the camera's Hedera account.
  "GET /cam/:label/answer": {
    accepts: {
      scheme: "exact", network: config.network,
      payTo: (ctx) => cameraAccount(labelOf(ctx))?.accountId ?? config.router.accountId,
      price: (ctx) => hbar(BigInt(localCameras()[labelOf(ctx)]?.price ?? 2_000_000)),
    },
    description: "One fresh, signed answer from this camera",
  },
  // The router's paid endpoint, open to any agent with a Hedera testnet account.
  "GET /api/ask": {
    accepts: { scheme: "exact", network: config.network, payTo: config.router.accountId, price: hbar(config.askPrice) },
    description: "Ask a Spotcheck camera a question about its place, answered from a live frame",
  },
  "GET /api/ask-anything": {
    accepts: { scheme: "exact", network: config.network, payTo: config.router.accountId, price: hbar(config.askAnythingPrice) },
    description: "Ask a plain question about a real place; the router picks and pays the cameras",
  },
}, createResourceServer()));

const fail = (res, e) => res.status(e.status ?? 500).json({ error: e.message });

app.get("/cam/:label/answer", async (req, res) => {
  try { res.json(await answer(req.params.label, req.query.vertical, req.query.q, req.query.payer || null)); }
  catch (e) { fail(res, e); }
});

app.get("/api/ask", async (req, res) => {
  try { res.json(await ask(String(req.query.camera), String(req.query.q), payerOf(req))); }
  catch (e) { fail(res, e); }
});

app.get("/api/ask-anything", async (req, res) => {
  try { res.json(await askAnything(String(req.query.question ?? "").slice(0, 300), payerOf(req))); }
  catch (e) { fail(res, e); }
});

// The ask box on the website pays from a demo wallet we fund. Its payments are not counted as revenue.
const demoFetch = payingFetch(config.accounts["test-asker"].accountId, config.accounts["test-asker"].key);
app.post("/api/demo-ask", async (req, res) => {
  try {
    const r = await demoFetch(`http://localhost:${config.port}/api/ask?camera=${encodeURIComponent(req.body.camera)}&q=${encodeURIComponent(req.body.q)}`);
    const body = await r.json();
    const settled = r.headers.get("payment-response");
    res.status(r.status).json({ ...body, askerPayment: settled ? JSON.parse(Buffer.from(settled, "base64")) : null });
  } catch (e) { fail(res, e); }
});

app.post("/api/demo-ask-anything", async (req, res) => {
  try {
    const r = await demoFetch(`http://localhost:${config.port}/api/ask-anything?question=${encodeURIComponent(String(req.body.question ?? ""))}`);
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
      cameras: list.map((c) => ({ ...c, price: c.price.toString(), online: isOnline(c.label) || !!localCameras()[c.label]?.liar,
        questions: Object.entries(VERTICALS[c.vertical]?.questions ?? {}).map(([id, q]) => ({ id, label: q.label })) })),
    });
  } catch (e) { fail(res, e); }
});

app.get("/api/verticals", (req, res) => res.json(VERTICALS));
// The verification code is secret: only the operator's display may read it.
app.get("/api/board", (req, res) => {
  if (process.env.OPERATOR_PASSCODE && req.get("x-operator") !== process.env.OPERATOR_PASSCODE) return res.status(401).json({ error: "operator only" });
  res.json({ code: boardCode().code });
});
app.get("/api/stats", async (req, res) => { try { res.json(await routerStats()); } catch (e) { fail(res, e); } });

app.post("/api/spotcheck/:label", async (req, res) => {
  if (process.env.OPERATOR_PASSCODE && req.get("x-operator") !== process.env.OPERATOR_PASSCODE) return res.status(401).json({ error: "operator only" });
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
