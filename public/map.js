// Cameras on a map, from the server's ENS read. Each pin links into the app with that camera chosen.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const hbar = (t) => (Number(t) / 1e8).toFixed(2);
const state = (c) => (c.status === "pruned" ? "pruned" : c.online ? "live" : "off");
const words = { live: "Live now", off: "Offline", pruned: "Pruned for lying" };
const colour = { live: "#2f9e5b", off: "#8c969b", pruned: "#d4541c" };

const map = L.map("map", { worldCopyJump: true }).setView([20, 78], 4);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

const pins = {};
function select(label) {
  document.querySelectorAll(".cam").forEach((b) => b.classList.toggle("on", b.dataset.label === label));
  const pin = pins[label];
  if (pin) { map.setView(pin.getLatLng(), Math.max(map.getZoom(), 12)); pin.openPopup(); }
}

fetch(`${window.SPOTCHECK_API}/api/cameras`).then((r) => r.json()).then(({ cameras }) => {
  const placed = cameras.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  for (const c of placed) {
    const s = state(c);
    const qs = (c.questions ?? []).map((q) => esc(q.label)).join("<br>");
    pins[c.label] = L.circleMarker([c.lat, c.lng], { radius: 9, weight: 2, color: "#161b1e", fillColor: colour[s], fillOpacity: 1 })
      .addTo(map)
      .bindPopup(`<b>${esc(c.place)}</b><br><span class="mono">${esc(c.name)}</span><br>${words[s]} · ${hbar(c.price)} HBAR to the camera<br><br>${qs}${s === "live" ? `<br><a class="key" href="/app#${encodeURIComponent(c.label)}">Ask this camera</a>` : ""}`);
  }
  // Nearby cameras sit on top of each other at world zoom, so fit to all of them.
  if (placed.length) map.fitBounds(L.latLngBounds(placed.map((c) => [c.lat, c.lng])).pad(0.6), { maxZoom: 11 });
  const order = { live: 0, off: 1, pruned: 2 };
  document.getElementById("list").innerHTML = cameras.slice().sort((a, b) => order[state(a)] - order[state(b)]).map((c) => `
    <button class="cam" data-label="${esc(c.label)}">
      <b><span class="dot ${state(c)}"></span>${esc(c.place)}</b>
      <small>${words[state(c)]} · ${(c.questions ?? []).length} ${(c.questions ?? []).length === 1 ? "question" : "questions"} · ${c.frames ? "sells the frame" : "answers only"}</small>
      <div class="ens">${esc(c.name)}</div>
    </button>`).join("");
  document.querySelectorAll(".cam").forEach((b) => b.addEventListener("click", () => select(b.dataset.label)));
}).catch(() => { document.getElementById("list").textContent = "Could not load cameras. Try again in a minute."; });
