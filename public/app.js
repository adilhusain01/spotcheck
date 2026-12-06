const API = window.SPOTCHECK_API;
const $ = (id) => document.getElementById(id);
const hbar = (tinybars) => (Number(tinybars) / 1e8).toFixed(2);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ensLink = (name) => `https://sepolia.app.ens.domains/${name}`;
let catalogue = { cameras: [] };

async function loadCameras(fresh = false) {
  catalogue = await fetch(`${API}/api/cameras${fresh ? "?fresh=1" : ""}`).then((r) => r.json());
  $("parent").innerHTML = `<a href="${ensLink(catalogue.parent)}" target="_blank" rel="noopener">${esc(catalogue.parent)}</a>`;
  $("ids").innerHTML = `Router <a href="https://hashscan.io/testnet/account/${catalogue.router}" target="_blank" rel="noopener">${catalogue.router}</a>
    <span>Log <a href="https://hashscan.io/testnet/topic/${catalogue.topic}" target="_blank" rel="noopener">${catalogue.topic}</a></span>`;
  const active = catalogue.cameras.filter((c) => c.status === "active");
  const current = $("camera").value;
  $("camera").innerHTML = active.map((c) => `<option value="${esc(c.label)}">${esc(c.place)}${c.online ? "" : " (offline)"}</option>`).join("");
  const wanted = current || decodeURIComponent(location.hash.slice(1)); // the map links here as /app#<label>
  if (active.some((c) => c.label === wanted)) $("camera").value = wanted;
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
  $("framerow").hidden = !cam?.frames;
  if (!cam?.frames) $("frame").checked = false;
  setPrice();
}
function setPrice() { $("price").textContent = hbar(Number(catalogue.askPrice) + ($("frame").checked ? 1_000_000 : 0)); }
$("frame").addEventListener("change", setPrice);

// The camera signed the SHA-256 of its frame; check the picture we were given is that frame.
async function frameMatches(dataUrl, frameHash) {
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") === frameHash;
}
$("camera").addEventListener("change", fillQuestions);
// "Ask this camera" on the globe sets the hash: choose that camera and bring the question form into view.
addEventListener("hashchange", () => {
  const label = decodeURIComponent(location.hash.slice(1));
  if (![...$("camera").options].some((o) => o.value === label)) return;
  $("camera").value = label; fillQuestions();
  $("ask").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
});

function renderAnswer(r) {
  if (r.error) return `<div class="result err">${esc(r.error)}</div>`;
  const fields = Object.entries(r.answer ?? {}).map(([k, v]) => `<dt>${esc(k.replaceAll("_", " "))}</dt><dd>${esc(JSON.stringify(v))}</dd>`).join("");
  const p = r.proof ?? {};
  const paid = r.askerPayment?.transaction;
  return `<div class="result">
    ${r.thumbnail ? `<img src="${r.thumbnail}" alt="The frame the camera answered from">` : ""}
    <div><b>${esc(r.label ?? r.question)}</b> <span class="muted">${esc(r.place)}</span></div>
    <dl class="kv">${fields}<dt>frame hash</dt><dd>${esc(r.frameHash ?? "none")}</dd>${r.frameCheck ? `<dt>frame check</dt><dd class="${r.frameCheck.ok ? "" : "err"}">${r.frameCheck.ok ? "matches the signed hash" : "does not match the signed hash"}</dd>` : ""}</dl>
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
    const r = await fetch(`${API}/api/demo-ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ camera: $("camera").value, q: $("question").value, frame: $("frame").checked }) }).then((x) => x.json());
    if (r.thumbnail && r.frameHash) r.frameCheck = { ok: await frameMatches(r.thumbnail, r.frameHash) };
    $("result").innerHTML = renderAnswer(r);
  } catch (e) { $("result").innerHTML = renderAnswer({ error: e.message }); }
  $("ask").disabled = false;
  loadStats();
});

$("asknl").addEventListener("click", async () => {
  $("asknl").disabled = true;
  $("nlresult").innerHTML = `<div class="result muted">The router is choosing cameras and paying them...</div>`;
  try {
    const r = await fetch(`${API}/api/demo-ask-anything`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: $("nl").value }) }).then((x) => x.json());
    if (r.error) throw new Error(r.error);
    const paid = r.askerPayment?.transaction;
    $("nlresult").innerHTML = `<div class="result"><div style="font-size:17px">${esc(r.answer)}</div>
      <div class="muted">Router bought from ${r.findings.map((f) => esc(f.camera)).join(" and ") || "no camera"}: ${esc(r.plan?.why)}</div>
      <div class="row">${r.findings.map((f) => f.thumbnail ? `<img src="${f.thumbnail}" alt="Frame from ${esc(f.camera)}" style="width:140px;height:100px;object-fit:cover;border-radius:4px">` : "").join("")}</div>
      <div class="row">${paid ? `<a href="${txLink(paid)}" target="_blank" rel="noopener">Asker paid router</a>` : ""}
      ${r.findings.filter((f) => f.cameraPaymentTx).map((f) => `<a href="${txLink(f.cameraPaymentTx)}" target="_blank" rel="noopener">Router paid ${esc(f.camera.split(".")[0])}</a>`).join("")}
      ${r.proof?.topic ? `<a href="${r.proof.topic}" target="_blank" rel="noopener">HCS log</a>` : ""}</div></div>`;
  } catch (e) { $("nlresult").innerHTML = renderAnswer({ error: e.message }); }
  $("asknl").disabled = false;
  loadStats();
});

$("cams").addEventListener("click", async (e) => {
  const label = e.target.dataset?.check;
  if (!label) return;
  e.target.disabled = true; e.target.textContent = "Checking...";
  const r = await fetch(`${API}/api/spotcheck/${label}`, { method: "POST", headers: { "x-operator": $("passcode").value } }).then((x) => x.json());
  if (r.error) { e.target.textContent = r.error; return; }
  await loadCameras(true);
});

async function loadStats() {
  const s = await fetch(`${API}/api/stats`).then((r) => r.json()).catch(() => null);
  if (!s) return;
  $("stats").innerHTML = [
    ["Router earned", `${hbar(s.earnedTinybars)} HBAR`], ["Paid to cameras", `${hbar(s.spentTinybars)} HBAR`],
    ["Profit", `${hbar(s.profitTinybars)} HBAR`], ["From outside agents", `${hbar(s.outsideEarnedTinybars)} HBAR + ${((s.outsideUsdcMicro ?? 0) / 1e6).toFixed(2)} USDC`],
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
  "plan": () => `Router planned "${e.question}": buy from ${e.cameras.join(", ") || "nobody"}`,
  "camera-online": () => `${e.camera} came online`,
  "camera-offline": () => `${e.camera} went offline`,
}[e.type]?.() ?? e.type);

const es = new EventSource(`${API}/api/events`);
es.onmessage = (m) => {
  const e = JSON.parse(m.data);
  const li = document.createElement("li");
  li.innerHTML = `<time>${new Date(e.at).toLocaleTimeString()}</time>${esc(describe(e))}`;
  $("feed").prepend(li);
  if (["camera-online", "camera-offline", "spotcheck", "ens-updated"].includes(e.type)) loadCameras(e.type === "ens-updated");
};

$("snippet").textContent = `curl -O ${location.origin}/ask.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
export HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<your testnet ECDSA key>
node ask.mjs "Is the EV charger at Connaught Place free?"
node ask.mjs ev-cp-1 status`;

loadCameras(); loadStats(); setInterval(loadStats, 20_000);
