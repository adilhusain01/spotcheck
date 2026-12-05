const $ = (id) => document.getElementById(id);
const hbar = (tinybars) => (Number(tinybars) / 1e8).toFixed(2);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ensLink = (name) => `https://sepolia.app.ens.domains/${name}`;
let catalogue = { cameras: [] };

async function loadCameras(fresh = false) {
  catalogue = await fetch(`/api/cameras${fresh ? "?fresh=1" : ""}`).then((r) => r.json());
  $("parent").innerHTML = `<a href="${ensLink(catalogue.parent)}" target="_blank" rel="noopener">${esc(catalogue.parent)}</a>`;
  $("price").textContent = hbar(catalogue.askPrice);
  $("ids").innerHTML = `Router <a href="https://hashscan.io/testnet/account/${catalogue.router}" target="_blank" rel="noopener">${catalogue.router}</a>
    <span>Log <a href="https://hashscan.io/testnet/topic/${catalogue.topic}" target="_blank" rel="noopener">${catalogue.topic}</a></span>`;
  const active = catalogue.cameras.filter((c) => c.status === "active");
  const current = $("camera").value;
  $("camera").innerHTML = active.map((c) => `<option value="${esc(c.label)}">${esc(c.place)}${c.online ? "" : " (offline)"}</option>`).join("");
  if (active.some((c) => c.label === current)) $("camera").value = current;
  fillQuestions();
  $("cams").innerHTML = catalogue.cameras.map((c) => `
    <div class="cam ${c.status !== "active" ? "pruned" : ""}">
      <div class="row"><a class="name" href="${ensLink(c.name)}" target="_blank" rel="noopener">${esc(c.name)}</a>
        ${c.status === "active" ? `<span class="tag ${c.online ? "ok" : ""}">${c.online ? "online" : "offline"}</span>` : `<span class="tag bad">pruned</span>`}
        <span class="tag">${esc(c.vertical)}</span></div>
      <div>${esc(c.place)}</div>
      <div class="row muted"><span>${hbar(c.price)} HBAR an answer</span><span>Passed ${c.score} of ${c.checks} spot checks</span>
        <a href="https://hashscan.io/testnet/account/${c.hedera}" target="_blank" rel="noopener">${esc(c.hedera)}</a></div>
      ${c.status === "active" ? `<div><button class="ghost" data-check="${esc(c.label)}">Spot check</button></div>` : `<div class="muted">${esc(c.context)}</div>`}
    </div>`).join("");
}

function fillQuestions() {
  const cam = catalogue.cameras.find((c) => c.label === $("camera").value);
  $("question").innerHTML = (cam?.questions ?? []).map((q) => `<option value="${q.id}">${esc(q.label)}</option>`).join("");
}
$("camera").addEventListener("change", fillQuestions);

function renderAnswer(r) {
  if (r.error) return `<div class="result err">${esc(r.error)}</div>`;
  const fields = Object.entries(r.answer ?? {}).map(([k, v]) => `<dt>${esc(k.replaceAll("_", " "))}</dt><dd>${esc(JSON.stringify(v))}</dd>`).join("");
  const p = r.proof ?? {};
  const paid = r.askerPayment?.transaction;
  return `<div class="result">
    ${r.thumbnail ? `<img src="${r.thumbnail}" alt="The frame the camera answered from">` : ""}
    <div><b>${esc(r.label ?? r.question)}</b> <span class="muted">${esc(r.place)}</span></div>
    <dl class="kv">${fields}<dt>frame hash</dt><dd>${esc(r.frameHash ?? "none")}</dd></dl>
    <div class="row">
      ${paid ? `<a href="${txLink(paid)}" target="_blank" rel="noopener">Asker paid router</a>` : ""}
      ${p.routerPaidCamera ? `<a href="${p.routerPaidCamera}" target="_blank" rel="noopener">Router paid camera</a>` : ""}
      ${p.topic ? `<a href="${p.topic}" target="_blank" rel="noopener">Signed answer on HCS #${p.cameraAnswerHcs?.sequence}</a>` : ""}
    </div></div>`;
}
const txLink = (txId) => { const [a, t] = txId.split("@"); return `https://hashscan.io/testnet/transaction/${a}-${t.replace(".", "-")}`; };

$("ask").addEventListener("click", async () => {
  $("ask").disabled = true;
  $("result").innerHTML = `<div class="result muted">Paying the router, which pays the camera for a fresh frame...</div>`;
  try {
    const r = await fetch("/api/demo-ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ camera: $("camera").value, q: $("question").value }) }).then((x) => x.json());
    $("result").innerHTML = renderAnswer(r);
  } catch (e) { $("result").innerHTML = renderAnswer({ error: e.message }); }
  $("ask").disabled = false;
  loadStats();
});

$("cams").addEventListener("click", async (e) => {
  const label = e.target.dataset?.check;
  if (!label) return;
  e.target.disabled = true; e.target.textContent = "Checking...";
  const r = await fetch(`/api/spotcheck/${label}`, { method: "POST", headers: { "x-operator": $("passcode").value } }).then((x) => x.json());
  if (r.error) { e.target.textContent = r.error; return; }
  await loadCameras(true);
});

async function loadStats() {
  const s = await fetch("/api/stats").then((r) => r.json()).catch(() => null);
  if (!s) return;
  $("stats").innerHTML = [
    ["Router earned", `${hbar(s.earnedTinybars)} HBAR`], ["Paid to cameras", `${hbar(s.spentTinybars)} HBAR`],
    ["Profit", `${hbar(s.profitTinybars)} HBAR`], ["From outside agents", `${hbar(s.outsideEarnedTinybars)} HBAR`],
    ["Sales", s.sales],
  ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join("");
}

const describe = (e) => ({
  "sale": () => `Sold ${e.camera} answer to ${e.payer ?? "?"}: earned ${hbar(e.earned)}, paid camera ${hbar(e.spent)} HBAR`,
  "answer": () => `${e.camera} answered from ${e.frameHash ? "a fresh frame" : "no frame at all"} (HCS #${e.hcs?.sequence})`,
  "spotcheck-start": () => `Spot check on ${e.camera}: asking it to read the code`,
  "spotcheck": () => `Spot check ${e.camera}: card showed ${e.expected}, camera said ${e.seen ?? "nothing"}: ${e.verdict.toUpperCase()}${e.verdict === "fail" ? ", pruning it on ENS" : ""}`,
  "ens-updated": () => e.verdict === "fail" ? `ENS: ${e.camera} marked pruned and dropped from the index${e.refunds?.length ? `, bond refunded to ${e.refunds.map((r) => r.to).join(", ")}` : ""}` : `ENS: ${e.camera} score raised`,
  "error": () => `Error on ${e.camera}: ${e.message}`,
  "camera-online": () => `${e.camera} came online`,
  "camera-offline": () => `${e.camera} went offline`,
}[e.type]?.() ?? e.type);

const es = new EventSource("/api/events");
es.onmessage = (m) => {
  const e = JSON.parse(m.data);
  const li = document.createElement("li");
  li.innerHTML = `<time>${new Date(e.at).toLocaleTimeString()}</time>${esc(describe(e))}`;
  $("feed").prepend(li);
  if (["camera-online", "camera-offline", "spotcheck", "ens-updated"].includes(e.type)) loadCameras(e.type === "ens-updated");
};

$("snippet").textContent = `npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<your ECDSA key> \\
  node ask.mjs ev-cp-1 status
# ask.mjs: ${location.origin}/ask.mjs`;

loadCameras(); loadStats(); setInterval(loadStats, 20_000);
