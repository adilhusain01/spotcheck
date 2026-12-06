// One icon per kind of camera, shared by the landing globe and the dashboard: a phone someone opted in,
// a public road camera, or a national park camera. Stroke icons on a 24 grid.
export type Kind = "phone" | "road" | "park";
export const KIND_PATHS: Record<Kind, string> = {
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  road: '<rect x="8" y="2.5" width="8" height="19" rx="3"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>',
  park: '<path d="M3 19 9.5 8l4 6.5 2.5-3.5L21 19z"/><circle cx="17" cy="6" r="1.8"/>',
};
export const KIND_WORDS: Record<Kind, string> = { phone: "Opt-in phone", road: "Public road camera", park: "National park camera" };
export const kindIcon = (kind: Kind, color = "currentColor", size = 14) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_PATHS[kind]}</svg>`;
// A face per camera from DiceBear's Thumbs style (CC0), seeded by the camera's name and tinted by its kind.
export const KIND_TINT: Record<Kind, string> = { phone: "5b8def", road: "ea6a1c", park: "2f9e5b" };
export const avatarUrl = (label: string, kind: Kind = "road") =>
  `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(label)}&backgroundColor=transparent&shapeColor=${KIND_TINT[kind]}`;

// Cameras a few kilometres apart land on the same pixel at any zoom the globe allows, so each group that close is
// fanned into a small ring of faces, 44 px apart, around its real spot. Returns a pixel offset per camera label.
export function spread(cams: { label: string; lat: number; lng: number }[]): Record<string, [number, number]> {
  const groups: { lat: number; lng: number; labels: string[] }[] = [];
  for (const c of cams) {
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
    const g = groups.find((g) => Math.abs(g.lat - c.lat) < 0.6 && Math.abs(g.lng - c.lng) < 0.6);
    if (g) g.labels.push(c.label); else groups.push({ lat: c.lat, lng: c.lng, labels: [c.label] });
  }
  const out: Record<string, [number, number]> = {};
  for (const { labels } of groups) {
    const n = labels.length;
    const r = n > 1 ? 22 / Math.sin(Math.PI / n) : 0;
    labels.forEach((l, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; out[l] = [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]; });
  }
  return out;
}
