// Landing page: the hero example, live figures from the API, tabs and copy keys.
const API = window.SPOTCHECK_API;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Hero: five beats of one question. Chips build up; the stepper fills; pause or press a step to stop on it.
const CAPTIONS = [
  "An agent asks a question about a real place.",
  "It finds the camera by its ENS name.",
  "It pays 0.05 HBAR over x402 on Hedera.",
  "The camera reads a fresh frame and answers.",
  "The answer is signed and logged on Hedera.",
];
const BEAT_MS = 2800;
const scene = $(".scene"), steps = $$(".step"), chips = $$(".chip"), pauseKey = $("#pause");
let beat = 0, started = performance.now(), paused = reduced, frame;

function show(n) {
  beat = n;
  scene.dataset.beat = n;
  chips.forEach((c) => c.classList.toggle("on", Number(c.dataset.beat) <= n));
  $("#caption").textContent = CAPTIONS[n];
}
function paint(now) {
  const t = paused ? 1 : Math.min((now - started) / BEAT_MS, 1);
  steps.forEach((s, i) => s.style.setProperty("--fill", i < beat ? 1 : i === beat ? t : 0));
  if (!paused && t >= 1) { started = now; show((beat + 1) % CAPTIONS.length); }
  frame = requestAnimationFrame(paint);
}
function setPaused(p) {
  paused = p;
  pauseKey.setAttribute("aria-pressed", String(p));
  pauseKey.setAttribute("aria-label", p ? "Play the example" : "Pause the example");
  started = performance.now();
}
steps.forEach((s, i) => s.addEventListener("click", () => { show(i); setPaused(true); }));
pauseKey.addEventListener("click", () => setPaused(!paused));
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelAnimationFrame(frame); else { started = performance.now(); frame = requestAnimationFrame(paint); } });
const still = reduced || location.hash === "#still"; // #still: the last beat, for the share image
show(still ? 4 : 0);
if (still) setPaused(true);
frame = requestAnimationFrame(paint);

const clock = $("#clock");
const tick = () => { clock.textContent = `REC ${new Date().toLocaleTimeString("en-GB", { hour12: false })}`; };
tick(); setInterval(tick, 1000);

// Live figures, read from the router's Hedera account (stats) and the ENS records (cameras).
const hbar = (t) => (Number(t) / 1e8).toFixed(2);
fetch(`${API}/api/stats`).then((r) => r.json()).then((s) => {
  $("#f-sales").textContent = s.sales;
  // Dollars first, at the network's live HBAR rate; HBAR underneath in small text.
  const rate = s.usdPerHbar ?? 0.05;
  const dollars = (u) => `$${u >= 1 ? u.toFixed(2) : u >= 0.01 ? u.toFixed(3) : u.toFixed(4)}`;
  $("#f-profit").textContent = dollars((Number(s.profitTinybars) / 1e8) * rate);
  $("#f-profit-unit").textContent = `${hbar(s.profitTinybars)} HBAR`;
  // Outside buyers pay in HBAR or, through the h402 marketplace, in testnet USDC.
  const usdc = (s.outsideUsdcMicro ?? 0) / 1e6;
  $("#f-outside").textContent = dollars(usdc + (Number(s.outsideEarnedTinybars) / 1e8) * rate);
  $("#f-outside-unit").textContent = usdc > 0 ? `${usdc.toFixed(2)} USDC + ${hbar(s.outsideEarnedTinybars)} HBAR` : `${hbar(s.outsideEarnedTinybars)} HBAR`;
  if (Number(s.profitTinybars) > 0) $("#f-profit").parentElement.classList.add("gold");
  if (s.hashscan) $("#f-hashscan").href = s.hashscan;
}).catch(() => $$("#figures dd span, #f-sales").forEach((el) => (el.textContent = "–")));

fetch(`${API}/api/cameras`).then((r) => r.json()).then((d) => {
  const active = d.cameras.filter((c) => c.status === "active");
  $("#f-cams").textContent = active.length;
  for (const li of $$("#places li")) {
    const n = active.filter((c) => c.vertical === li.dataset.kind || (li.dataset.kind === "anywhere" && c.kind === "park")).length;
    const live = $(".live", li);
    if (live) live.textContent = n ? `${n} camera${n === 1 ? "" : "s"} live` : "";
  }
}).catch(() => ($("#f-cams").textContent = "–"));

// Tabs, with arrow keys.
const tabs = $$('[role="tab"]');
function select(tab) {
  tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  });
}
tabs.forEach((t, i) => {
  t.addEventListener("click", () => select(t));
  t.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    select(next); next.focus();
  });
});

// Copy keys.
for (const b of $$(".copy")) {
  b.addEventListener("click", async () => {
    await navigator.clipboard.writeText($("code", b.parentElement).textContent);
    b.textContent = "Copied";
    setTimeout(() => (b.textContent = "Copy"), 1400);
  });
}
