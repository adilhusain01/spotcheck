import express from "express";
import { paymentMiddleware } from "@x402/express";
import { createResourceServer, hbar, payingFetch } from "../src/x402.mjs";
import { config } from "../src/config.mjs";
const app = express();
app.use(paymentMiddleware({ "GET /paid": { accepts: { scheme: "exact", network: config.network, payTo: config.router.accountId, price: hbar(1_000_000n) }, description: "spike" } }, createResourceServer()));
app.get("/paid", (req, res) => res.json({ ok: true }));
const srv = app.listen(8799, async () => {
  const a = config.accounts["test-asker"];
  const f = payingFetch(a.accountId, a.key);
  const r = await f("http://localhost:8799/paid");
  console.log(r.status, await r.text(), r.headers.get("payment-response")?.slice(0, 200));
  srv.close();
});
