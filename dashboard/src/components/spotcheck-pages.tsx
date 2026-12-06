// Spotcheck's own pages inside the dashboard block, built from the block's classes so they look the same.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useDashboard } from "@/components/analytics-dashboard/context";
import { API, SITE, TOPIC, hbar, type Camera } from "@/spotcheck-data";
import { useSpotcheck } from "@/spotcheck-store";

type IconProps = { size?: number; strokeWidth?: number; className?: string };
const Svg = ({ size = 19, strokeWidth = 1.7, className, children }: IconProps & { children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>{children}</svg>
);
export const GlobeNavIcon = (p: IconProps) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" /></Svg>;
export const AskNavIcon = (p: IconProps) => <Svg {...p}><path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" /><circle cx="12" cy="12" r="3.2" /></Svg>;
export const AgentNavIcon = (p: IconProps) => <Svg {...p}><rect x="4" y="7" width="16" height="12" rx="3" /><path d="M12 7V4M9 12h.01M15 12h.01M9 16h6" /></Svg>;

const enter = (i: number) => ({ "--i": i }) as CSSProperties;
const stateOf = (c: Camera) => (c.status === "pruned" ? "pruned" : c.online ? "live" : "off");
const WORDS = { live: "Live now", off: "Offline", pruned: "Pruned for lying" } as const;

/* ───────────── Globe ───────────── */

function sphere() {
  const n = 32, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d")!, r = g.createRadialGradient(n * 0.36, n * 0.34, 1, n / 2, n / 2, n / 2);
  r.addColorStop(0, "#e8eeec"); r.addColorStop(0.55, "#8a979c"); r.addColorStop(1, "#3c474c");
  g.fillStyle = r; g.beginPath(); g.arc(n / 2, n / 2, n / 2 - 1, 0, Math.PI * 2); g.fill();
  return g.getImageData(0, 0, n, n);
}

export function CameraGlobe({ cameras, onAsk, height }: { cameras: Camera[]; onAsk: (label: string) => void; height: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: {
        version: 8, projection: { type: "globe" },
        sources: { land: { type: "geojson", data: `${import.meta.env.BASE_URL}land-dots.json` } },
        layers: [
          { id: "ocean", type: "background", paint: { "background-color": "#141a1d" } },
          { id: "land", type: "symbol", source: "land", layout: {
            "icon-image": "sphere", "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-pitch-alignment": "map",
            "icon-size": ["interpolate", ["exponential", 2], ["zoom"], 0, 0.16, 3, 0.42, 6, 1.6],
          } },
        ],
        sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.35, 5, 0], "sky-color": "#0b0f11", "horizon-color": "#26343a", "fog-color": "#0b0f11" },
      },
      center: [78.5, 22], zoom: el.current.clientWidth > 900 ? 2.1 : 1.4, minZoom: 0.8, maxZoom: 6.5, attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("styleimagemissing", (e) => { if (e.id === "sphere" && !map.hasImage("sphere")) map.addImage("sphere", sphere(), { pixelRatio: 2 }); });
    for (const c of cameras) {
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
      const s = stateOf(c);
      const pin = document.createElement("button");
      pin.className = `sc-pin ${s}`;
      pin.setAttribute("aria-label", `${c.place}: ${WORDS[s]}`);
      const box = document.createElement("div");
      box.className = "sc-pop";
      box.innerHTML = `<b></b><span class="mono"></span><span class="st"></span>`;
      if (c.preview) { const img = document.createElement("img"); img.src = c.preview; img.alt = `Preview still of ${c.place}`; box.prepend(img); }
      box.querySelector("b")!.textContent = c.place;
      box.querySelector(".mono")!.textContent = c.name;
      box.querySelector(".st")!.textContent = `${WORDS[s]} · ${c.questions.length} question${c.questions.length === 1 ? "" : "s"}`;
      if (s === "live") {
        const go = document.createElement("button");
        go.className = "btn btn-primary press"; go.textContent = "Ask this camera";
        go.onclick = () => onAsk(c.label);
        box.append(go);
      }
      new maplibregl.Marker({ element: pin }).setLngLat([c.lng, c.lat]).setPopup(new maplibregl.Popup({ offset: 14, maxWidth: "260px" }).setDOMContent(box)).addTo(map);
      pin.addEventListener("click", () => map.flyTo({ center: [c.lng, c.lat], zoom: 5.5, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1600 }));
    }
    return () => map.remove();
  }, [cameras, onAsk]);
  return <div ref={el} className="sc-globe" style={{ height }} role="region" aria-label="Globe of cameras" />;
}

export function GlobePage() {
  const { navigate } = useDashboard();
  const { cameras, pick } = useSpotcheck();
  const live = cameras.filter((c) => stateOf(c) === "live").length;
  return (
    <div className="page-content">
      <header className="page-head enter" style={enter(1)}>
        <div className="page-head-text">
          <h1 className="page-title">Globe</h1>
          <p className="page-sub">{cameras.length} cameras on spotcheck.eth, {live} live now. Drag to spin, zoom in, click a camera.</p>
        </div>
      </header>
      <section className="card enter" style={{ ...enter(2), padding: 0, overflow: "hidden" }}>
        <CameraGlobe cameras={cameras} height="min(72vh, 760px)" onAsk={(label) => { pick(label); navigate("ask"); }} />
      </section>
    </div>
  );
}

/* ───────────── Ask a camera ───────────── */

type Result = { answer?: any; error?: string; thumbnail?: string; frameHash?: string; proof?: Record<string, string>; camera?: string; place?: string; findings?: any[]; plan?: any; question?: string };

function AnswerView({ r }: { r: Result }) {
  if (r.error) return <p className="field-hint" data-error="true">{r.error}</p>;
  const a = r.answer;
  const rows = a && typeof a === "object" ? Object.entries(a).filter(([k]) => k !== "confidence") : [];
  return (
    <div className="sc-answer">
      {r.thumbnail && <img src={r.thumbnail} alt="The photo the camera answered from" />}
      <div>
        {typeof a === "string" ? <p className="sc-big">{a}</p> : (
          <dl className="sc-dl">
            {rows.map(([k, v]) => (<div key={k}><dt>{k.replace(/_/g, " ")}</dt><dd>{Array.isArray(v) ? v.join(", ") : v === null ? "nothing" : String(v)}</dd></div>))}
            {a?.confidence !== undefined && <div><dt>confidence</dt><dd>{Math.round(a.confidence * 100)}%</dd></div>}
          </dl>
        )}
        {r.proof && (
          <p className="sc-links">
            {r.proof.cameraAnswerHcs && <a href={r.proof.cameraAnswerHcs} target="_blank" rel="noreferrer">Camera's signed answer on Hedera</a>}
            {r.proof.routerPaidCamera && <a href={r.proof.routerPaidCamera} target="_blank" rel="noreferrer">Router paid the camera</a>}
            {r.proof.topic && <a href={r.proof.topic} target="_blank" rel="noreferrer">Topic {TOPIC}</a>}
          </p>
        )}
      </div>
    </div>
  );
}

export function AskPage() {
  const id = useId();
  const { cameras, picked, pick, refresh } = useSpotcheck();
  const usable = cameras.filter((c) => c.status !== "pruned");
  const cam = usable.find((c) => c.label === picked) ?? usable.find((c) => c.online) ?? usable[0];
  const [q, setQ] = useState("");
  const question = cam?.questions.find((x) => x.id === q)?.id ?? cam?.questions[0]?.id ?? "describe";
  const [frame, setFrame] = useState(false);
  const [busy, setBusy] = useState<"" | "one" | "any">("");
  const [result, setResult] = useState<Result | null>(null);
  const [plain, setPlain] = useState("Is there a working EV charger free near Connaught Place right now?");
  const [plainResult, setPlainResult] = useState<Result | null>(null);

  async function askOne() {
    if (!cam) return;
    setBusy("one"); setResult(null);
    try {
      const r = await fetch(`${API}/api/demo-ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ camera: cam.label, q: question, frame: frame && cam.frames }) }).then((x) => x.json());
      setResult(r); refresh();
    } catch { setResult({ error: "Could not reach the router. Try again." }); }
    setBusy("");
  }
  async function askAny() {
    setBusy("any"); setPlainResult(null);
    try {
      const r = await fetch(`${API}/api/demo-ask-anything`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: plain }) }).then((x) => x.json());
      setPlainResult(r); refresh();
    } catch { setPlainResult({ error: "Could not reach the router. Try again." }); }
    setBusy("");
  }

  return (
    <div className="page-content">
      <header className="page-head enter" style={enter(1)}>
        <div className="page-head-text">
          <h1 className="page-title">Ask a camera</h1>
          <p className="page-sub">A camera takes one fresh photo and answers. Paid here from a demo wallet on Hedera testnet.</p>
        </div>
      </header>

      <div className="sc-two">
        <section className="card settings-card enter" style={enter(2)} aria-labelledby={`${id}-one`}>
          <h2 id={`${id}-one`} className="card-title">One camera · {hbar(5_000_000 + (frame && cam?.frames ? 1_000_000 : 0))} HBAR</h2>
          {cam && (
            <figure className="sc-still sc-still-ask">
              {cam.preview ? <img src={cam.preview} alt={`Preview still of ${cam.place}`} /> : <span>No preview yet for this camera.</span>}
              <figcaption className="sc-still-tag">Preview still: what this camera looks at. Your answer comes from a fresh photo.</figcaption>
            </figure>
          )}
          <div className="fields">
            <label className="field">
              <span className="field-label">Camera</span>
              <select value={cam?.label ?? ""} onChange={(e) => { pick(e.target.value); setQ(""); }}>
                {usable.map((c) => <option key={c.label} value={c.label}>{c.place}{c.online ? "" : " (offline)"}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Question</span>
              <select value={question} onChange={(e) => setQ(e.target.value)}>
                {cam?.questions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            {cam?.frames && (
              <label className="sc-check"><input type="checkbox" checked={frame} onChange={(e) => setFrame(e.target.checked)} /> Buy the photo too (0.01 HBAR more). Its hash is checked against the signed answer.</label>
            )}
          </div>
          <div className="sc-actions">
            <button type="button" className="btn btn-primary press" disabled={!cam || !!busy} onClick={askOne}>{busy === "one" ? "The camera is looking…" : "Ask"}</button>
            {cam && !cam.online && <span className="field-hint">This camera is offline. You won't be charged if it can't answer.</span>}
          </div>
          {result && <AnswerView r={result} />}
        </section>

        <section className="card settings-card enter" style={enter(2.5)} aria-labelledby={`${id}-any`}>
          <h2 id={`${id}-any`} className="card-title">Any question · 0.08 HBAR</h2>
          <div className="fields">
            <label className="field">
              <span className="field-label">Ask in plain words</span>
              <input value={plain} onChange={(e) => setPlain(e.target.value)} />
              <span className="field-hint">The router reads every camera's ENS records, decides which are worth paying, and writes one answer.</span>
            </label>
          </div>
          <div className="sc-actions">
            <button type="button" className="btn btn-primary press" disabled={!plain.trim() || !!busy} onClick={askAny}>{busy === "any" ? "Asking cameras…" : "Ask"}</button>
          </div>
          {plainResult && <AnswerView r={{ ...plainResult, thumbnail: plainResult.findings?.find((f) => f.thumbnail)?.thumbnail }} />}
        </section>
      </div>
    </div>
  );
}

/* ───────────── For agents ───────────── */

function Code({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="sc-code">
      <pre>{children}</pre>
      <button type="button" className="btn press" onClick={() => { navigator.clipboard?.writeText(children); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

function ComputeCard() {
  const { stats } = useSpotcheck();
  const c = stats?.compute;
  if (!c) return null;
  const tx = (id: string) => { const [a, t] = id.split("@"); return `https://hashscan.io/testnet/transaction/${a}-${t.replace(".", "-")}`; };
  const perSale = stats.sales ? Number(stats.profitTinybars) / 1e8 / stats.sales : 0;
  const rate = c.topups[0]?.usdPerHbar ?? 0;
  return (
    <section className="card settings-card enter sc-wide" style={enter(1.6)} aria-label="Compute paid from profit">
      <h2 className="card-title">The router pays for its own compute</h2>
      <p className="setting-detail">Every model call is metered at list price. When credit falls under ${c.lowUsd.toFixed(2)}, the router sends HBAR from its earnings to the compute relayer{c.relayer ? ` (${c.relayer})` : ""}, which adds ${c.topupUsd.toFixed(2)} of credit at the live HBAR/USD rate and settles the compute bill. Each top-up is logged to Hedera.</p>
      <dl className="sc-figs">
        <div><dt>Credit left</dt><dd>${c.creditUsd.toFixed(4)}</dd></div>
        <div><dt>Compute spent</dt><dd>${c.spentUsd.toFixed(4)}</dd></div>
        <div><dt>Per model call</dt><dd>${c.avgUsdPerCall.toFixed(5)}</dd></div>
        <div><dt>Router profit per sale</dt><dd>{perSale.toFixed(3)} ℏ{rate ? ` · $${(perSale * rate).toFixed(5)}` : ""}</dd></div>
        <div><dt>Bought from profit</dt><dd>{hbar(c.toppedUpTinybars)} ℏ · {c.topups.length} top-up{c.topups.length === 1 ? "" : "s"}</dd></div>
      </dl>
      {c.topups.length > 0 && (
        <ul className="sc-topups">
          {c.topups.slice(0, 5).map((t) => (
            <li key={t.routerTx}>
              <span>{new Date(t.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
              <span>{hbar(t.tinybars)} ℏ → ${t.usd.toFixed(2)} credit at ${t.usdPerHbar.toFixed(4)}/ℏ</span>
              <a href={tx(t.routerTx)} target="_blank" rel="noreferrer">Router paid relayer</a>
              <a href={tx(t.settleTx)} target="_blank" rel="noreferrer">Relayer settled</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AgentsPage() {
  const id = useId();
  return (
    <div className="page-content">
      <header className="page-head enter" style={enter(1)}>
        <div className="page-head-text">
          <h1 className="page-title">For agents</h1>
          <p className="page-sub">Any agent can find cameras by ENS name and pay per answer over x402. Nothing to sign up for.</p>
        </div>
      </header>

      <div className="sc-two">
        <ComputeCard />
        <section className="card settings-card enter" style={enter(2)} aria-labelledby={`${id}-skill`}>
          <h2 id={`${id}-skill`} className="card-title">Skill file</h2>
          <p className="setting-detail">One file that teaches an agent everything: listing cameras, asking, paying and reading the proof.</p>
          <Code>{`curl -O ${SITE}/SKILL.md`}</Code>
          <p className="sc-links"><a href={`${SITE}/SKILL.md`} target="_blank" rel="noreferrer">Read SKILL.md</a><a href={`${SITE}/llms.txt`} target="_blank" rel="noreferrer">llms.txt</a></p>
        </section>

        <section className="card settings-card enter" style={enter(2.3)} aria-labelledby={`${id}-mcp`}>
          <h2 id={`${id}-mcp`} className="card-title">MCP server</h2>
          <p className="setting-detail">Three tools: list_cameras (free), ask_camera and ask_anything. It runs on your machine, so your key stays there.</p>
          <Code>{`curl -O ${SITE}/mcp.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk @modelcontextprotocol/sdk zod`}</Code>
          <Code>{`{
  "mcpServers": {
    "spotcheck": {
      "command": "node",
      "args": ["/path/to/mcp.mjs"],
      "env": { "HEDERA_ACCOUNT_ID": "0.0.x", "HEDERA_KEY": "<testnet key>" }
    }
  }
}`}</Code>
        </section>

        <section className="card settings-card enter" style={enter(2.6)} aria-labelledby={`${id}-cli`}>
          <h2 id={`${id}-cli`} className="card-title">Script · HBAR</h2>
          <p className="setting-detail">Finds the router through spotcheck.eth, pays 0.05 HBAR and refuses to pay more than 0.1.</p>
          <Code>{`curl -O ${SITE}/ask.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<testnet key> \
  node ask.mjs phone-1 describe`}</Code>
        </section>

        <section className="card settings-card enter" style={enter(2.9)} aria-labelledby={`${id}-usdc`}>
          <h2 id={`${id}-usdc`} className="card-title">HTTP · USDC on h402</h2>
          <p className="setting-detail">Listed on the h402 marketplace. Any x402 client can pay $0.02 in testnet USDC.</p>
          <Code>{`POST ${API}/api/v1/ask
{"camera": "phone-1", "question": "describe"}`}</Code>
          <p className="sc-links"><a href={`${API}/api/cameras`} target="_blank" rel="noreferrer">Camera list (free JSON)</a><a href="https://api.h402.007575.xyz/listings" target="_blank" rel="noreferrer">h402 listings</a></p>
        </section>
      </div>
    </div>
  );
}
