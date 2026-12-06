// A 3D globe of every Spotcheck camera, read from the server's ENS lookup. Drag to spin, scroll or pinch to zoom,
// click a camera to fly to it. Used on the landing page, in the app and on /map.
// mountGlobe(el, { askHref(label), onCameras(cameras), onSelect(label) }) returns { select(label) }.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const hbar = (t) => (Number(t) / 1e8).toFixed(2);
  const state = (c) => (c.status === "pruned" ? "pruned" : c.online ? "live" : "off");
  const words = { live: "Live now", off: "Offline", pruned: "Pruned for lying" };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const STYLE = {
    version: 8,
    projection: { type: "globe" },
    sources: {
      osm: {
        type: "raster", tileSize: 256, maxzoom: 19,
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    },
    layers: [
      { id: "space", type: "background", paint: { "background-color": "#eef0ec" } },
      { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.45, "raster-contrast": 0.05 } },
    ],
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 5, 0] },
  };

  window.mountGlobe = function mountGlobe(el, opts = {}) {
    const askHref = opts.askHref ?? ((label) => `/app#${encodeURIComponent(label)}`);
    const map = new maplibregl.Map({
      container: el, style: STYLE, center: [78.5, 22], zoom: el.clientWidth > 700 ? 2.3 : 1.6, minZoom: 0.8, maxZoom: 17,
      attributionControl: { compact: true }, cooperativeGestures: !!opts.cooperative,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    const markers = {};
    function select(label) {
      const m = markers[label];
      if (!m) return;
      map.flyTo({ center: m.getLngLat(), zoom: 13, duration: reduceMotion ? 0 : 1800, essential: true });
      if (!m.getPopup().isOpen()) m.togglePopup();
      opts.onSelect?.(label);
    }

    fetch(`${window.SPOTCHECK_API}/api/cameras`).then((r) => r.json()).then(({ cameras }) => {
      for (const c of cameras) {
        if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
        const s = state(c);
        const pin = document.createElement("button");
        pin.className = `globe-pin ${s}`;
        pin.setAttribute("aria-label", `${c.place}: ${words[s]}`);
        const qs = (c.questions ?? []).map((q) => `<li>${esc(q.label)}</li>`).join("");
        const popup = new maplibregl.Popup({ offset: 14, maxWidth: "280px" }).setHTML(
          `<div class="globe-pop"><b>${esc(c.place)}</b><span class="mono">${esc(c.name)}</span>` +
          `<span class="st ${s}">${words[s]} · ${hbar(c.price)} HBAR to the camera</span><ul>${qs}</ul>` +
          (s === "live" ? `<a class="key" href="${askHref(c.label)}">Ask this camera</a>` : "") + `</div>`);
        markers[c.label] = new maplibregl.Marker({ element: pin }).setLngLat([c.lng, c.lat]).setPopup(popup).addTo(map);
        pin.addEventListener("click", () => opts.onSelect?.(c.label));
      }
      opts.onCameras?.(cameras);
    }).catch(() => opts.onCameras?.(null));

    return { map, select };
  };
})();
