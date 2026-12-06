// The camera list beside the globe. Clicking a camera flies the globe to it.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const state = (c) => (c.status === "pruned" ? "pruned" : c.online ? "live" : "off");
const words = { live: "Live now", off: "Offline", pruned: "Pruned for lying" };
const mark = (label) => document.querySelectorAll(".cam").forEach((b) => b.classList.toggle("on", b.dataset.label === label));

const globe = mountGlobe(document.getElementById("map"), {
  onSelect: mark,
  onCameras(cameras) {
    const list = document.getElementById("list");
    if (!cameras) { list.textContent = "Could not load cameras. Try again in a minute."; return; }
    const order = { live: 0, off: 1, pruned: 2 };
    const n = (c) => (c.questions ?? []).length;
    list.innerHTML = cameras.slice().sort((a, b) => order[state(a)] - order[state(b)]).map((c) => `
      <button class="cam" data-label="${esc(c.label)}">
        <b><span class="dot ${state(c)}"></span>${esc(c.place)}</b>
        <small>${words[state(c)]} · ${n(c)} ${n(c) === 1 ? "question" : "questions"} · ${c.frames ? "sells the frame" : "answers only"}</small>
        <div class="ens">${esc(c.name)}</div>
      </button>`).join("");
    document.querySelectorAll(".cam").forEach((b) => b.addEventListener("click", () => globe.select(b.dataset.label)));
  },
});
