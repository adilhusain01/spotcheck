// A 3D globe of every Spotcheck camera, read from the server's ENS lookup. Drag to spin, scroll or pinch to zoom,
// click a camera to fly to it. Used on the landing page, in the app and on /map.
// mountGlobe(el, { askHref(label), onCameras(cameras), onSelect(label) }) returns { select(label) }.
(function () {
const KIND_PATHS = {
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  road: '<rect x="8" y="2.5" width="8" height="19" rx="3"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>',
  park: '<path d="M3 19 9.5 8l4 6.5 2.5-3.5L21 19z"/><circle cx="17" cy="6" r="1.8"/>',
};
const KIND_WORDS = { phone: "Opt-in phone", road: "Public road camera", park: "National park camera" };
const TINT = { phone: "5b8def", road: "ea6a1c", park: "2f9e5b" };
  const avatarUrl = (label, kind) => `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(label)}&backgroundColor=transparent&shapeColor=${TINT[kind] ?? TINT.road}`;
const kindIcon = (kind, color = "currentColor", size = 14) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_PATHS[kind] ?? KIND_PATHS.road}</svg>`;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const hbar = (t) => (Number(t) / 1e8).toFixed(2);
  const state = (c) => (c.status === "pruned" ? "pruned" : c.online ? "live" : "off");
  const words = { live: "Live now", off: "Offline", pruned: "Pruned for lying" };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Dark globe, no labels: land is drawn as small shaded spheres from a precomputed dot grid (Natural Earth land).
  const STYLE = {
    version: 8,
    projection: { type: "globe" },
    sources: { land: { type: "geojson", data: "/land-dots.json" } },
    layers: [
      { id: "ocean", type: "background", paint: { "background-color": "#141a1d" } },
      { id: "land", type: "symbol", source: "land", layout: {
        "icon-image": "sphere", "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-pitch-alignment": "map",
        "icon-size": ["interpolate", ["exponential", 2], ["zoom"], 0, 0.16, 3, 0.42, 6, 1.6],
      } },
    ],
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.35, 5, 0], "sky-color": "#0b0f11", "horizon-color": "#26343a", "fog-color": "#0b0f11" },
  };

  // One small sphere, lit from the top left, drawn once on a canvas.
  function sphere() {
    const n = 32, c = document.createElement("canvas"); c.width = c.height = n;
    const g = c.getContext("2d"), r = g.createRadialGradient(n * 0.36, n * 0.34, 1, n / 2, n / 2, n / 2);
    r.addColorStop(0, "#e8eeec"); r.addColorStop(0.55, "#8a979c"); r.addColorStop(1, "#3c474c");
    g.fillStyle = r; g.beginPath(); g.arc(n / 2, n / 2, n / 2 - 1, 0, Math.PI * 2); g.fill();
    return g.getImageData(0, 0, n, n);
  }

  window.mountGlobe = function mountGlobe(el, opts = {}) {
    const askHref = opts.askHref ?? ((label) => `/dashboard/#${encodeURIComponent(label)}`);
    const map = new maplibregl.Map({
      container: el, style: STYLE, center: [78.5, 22], zoom: el.clientWidth > 900 ? 2.1 : 1.4, minZoom: 0.8, maxZoom: 6.5,
      attributionControl: { compact: true }, scrollZoom: opts.scrollZoom !== false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("styleimagemissing", (e) => { if (e.id === "sphere" && !map.hasImage("sphere")) map.addImage("sphere", sphere(), { pixelRatio: 2 }); });

    const markers = {};
    function select(label) {
      const m = markers[label];
      if (!m) return;
      map.flyTo({ center: m.getLngLat(), zoom: 5.5, duration: reduceMotion ? 0 : 1800, essential: true });
      if (!m.getPopup().isOpen()) m.togglePopup();
      opts.onSelect?.(label);
    }

    // Cameras a few kilometres apart share a pixel at every zoom, so each close group fans into a ring of faces.
    function spread(cams) {
      const groups = [], out = {};
      for (const c of cams) {
        if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
        const g = groups.find((g) => Math.abs(g.lat - c.lat) < 0.6 && Math.abs(g.lng - c.lng) < 0.6);
        if (g) g.labels.push(c.label); else groups.push({ lat: c.lat, lng: c.lng, labels: [c.label] });
      }
      for (const { labels } of groups) {
        const n = labels.length, r = n > 1 ? 22 / Math.sin(Math.PI / n) : 0;
        labels.forEach((l, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; out[l] = [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]; });
      }
      return out;
    }

    fetch(`${window.SPOTCHECK_API}/api/cameras`).then((r) => r.json()).then(({ cameras }) => {
      const offsets = spread(cameras);
      for (const c of cameras) {
        if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
        const s = state(c);
        const pin = document.createElement("button");
        pin.className = `globe-pin ${s}`;
        pin.innerHTML = `<img src="${avatarUrl(c.label, c.kind ?? "road")}" alt="" width="30" height="30">`;
        pin.setAttribute("aria-label", `${c.place}: ${words[s]}`);
        const qs = (c.questions ?? []).map((q) => `<li>${esc(q.label)}</li>`).join("");
        const off = offsets[c.label] ?? [0, 0];
        const popup = new maplibregl.Popup({ offset: [off[0], off[1] - 14], maxWidth: "280px" }).setHTML(
          `<div class="globe-pop">${c.preview ? `<img src="${esc(c.preview)}" alt="Preview still of ${esc(c.place)}">` : ""}<b>${esc(c.place)}</b><span class="mono">${esc(c.name)}</span><span class="kind">${KIND_WORDS[c.kind ?? "road"]}${c.publisher ? ` · ${esc(c.publisher)}` : ""}</span>` +
          `<span class="st ${s}">${words[s]} · ${hbar(c.price)} HBAR to the camera</span><ul>${qs}</ul>` +
          (s === "live" ? `<a class="key" href="${askHref(c.label)}">Ask this camera</a>` : "") + `</div>`);
        markers[c.label] = new maplibregl.Marker({ element: pin, offset: off }).setLngLat([c.lng, c.lat]).setPopup(popup).addTo(map);
        pin.addEventListener("click", () => opts.onSelect?.(c.label));
      }
      opts.onCameras?.(cameras);
    }).catch(() => opts.onCameras?.(null));

    return { map, select };
  };
})();
