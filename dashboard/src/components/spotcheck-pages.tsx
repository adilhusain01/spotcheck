// Spotcheck's own pages inside the dashboard block, built from the block's classes so they look the same.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useDashboard } from "@/components/analytics-dashboard/context";
import { API, SITE, dollars, hbar, usd, type Camera } from "@/spotcheck-data";
import { useSpotcheck } from "@/spotcheck-store";
import { avatarUrl, KIND_WORDS, spread } from "@/kinds";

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

/* ───────────── Preview still ───────────── */

// The owner of a camera that was moved retakes its preview still; the pairing code proves ownership.
export function RetakeStill({ label, online }: { label: string; online: boolean }) {
  const { refresh } = useSpotcheck();
  const [open, setOpen] = useState(false);
  const [pair, setPair] = useState("");
  const [state, setState] = useState<{ busy?: boolean; msg?: string; ok?: boolean }>({});
  async function go() {
    setState({ busy: true });
    try {
      const r = await fetch(`${API}/api/preview/${label}/retake`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pair: pair.trim() }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Could not update the still.");
      setState({ ok: true, msg: "Updated with a fresh photo from the camera." });
      setOpen(false); setPair(""); refresh();
    } catch (e) { setState({ ok: false, msg: (e as Error).message }); }
  }
  if (!open) return (
    <div className="sc-retake">
      <button type="button" className="btn press" disabled={!online} onClick={() => { setOpen(true); setState({}); }}>Update still</button>
      <span className="field-hint" data-error={state.ok === false}>{state.msg ?? (online ? "Moved the camera? Take a new still." : "The camera must be online to take a new still.")}</span>
    </div>
  );
  return (
    <div className="sc-retake">
      <input value={pair} onChange={(e) => setPair(e.target.value)} placeholder="Pairing code" aria-label="Pairing code" autoComplete="off" />
      <button type="button" className="btn btn-primary press" disabled={!pair.trim() || state.busy} onClick={go}>{state.busy ? "Taking photo…" : "Take new still"}</button>
      <button type="button" className="btn press" onClick={() => setOpen(false)}>Cancel</button>
      {state.msg && <span className="field-hint" data-error={state.ok === false}>{state.msg}</span>}
    </div>
  );
}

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
    const offsets = spread(cameras);
    for (const c of cameras) {
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
      const s = stateOf(c);
      const pin = document.createElement("button");
      pin.className = `sc-pin ${s}`;
      pin.innerHTML = `<img src="${avatarUrl(c.label, c.kind ?? "road")}" alt="" width="30" height="30">`;
      pin.setAttribute("aria-label", `${c.place}: ${WORDS[s]}`);
      const box = document.createElement("div");
      box.className = "sc-pop";
      box.innerHTML = `<b></b><span class="st"></span>`;
      if (c.preview) { const img = document.createElement("img"); img.src = c.preview; img.alt = `Preview still of ${c.place}`; box.prepend(img); }
      box.querySelector("b")!.textContent = c.place;
      box.querySelector(".st")!.textContent = `${KIND_WORDS[c.kind ?? "road"]} · ${WORDS[s]}`;
      if (s === "live") {
        const go = document.createElement("button");
        go.className = "btn btn-primary press"; go.textContent = "Ask this camera";
        go.onclick = () => onAsk(c.label);
        box.append(go);
      }
      new maplibregl.Marker({ element: pin, offset: offsets[c.label] ?? [0, 0] }).setLngLat([c.lng, c.lat]).setPopup(new maplibregl.Popup({ offset: [(offsets[c.label] ?? [0, 0])[0], (offsets[c.label] ?? [0, 0])[1] - 14], maxWidth: "260px" }).setDOMContent(box)).addTo(map);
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

type Result = { answer?: any; error?: string; thumbnail?: string; frameHash?: string; frameAt?: string; at?: string; label?: string; proof?: Record<string, any>; camera?: string; place?: string; findings?: any[]; plan?: any; question?: string };

// Proof entries are either a URL or a topic message {sequence, txId}; both become a HashScan link.
const proofUrl = (v: any): string | null => {
  if (typeof v === "string") return v;
  if (v?.txId) { const [acct, ts] = String(v.txId).split("@"); return `https://hashscan.io/testnet/transaction/${acct}-${ts.replace(".", "-")}`; }
  return null;
};

const HEADLINE = ["summary", "description", "scene", "answer"];
const nice = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") || "None" : v === null || v === undefined || v === "" ? "None" : v === true ? "Yes" : v === false ? "No" : String(v));
const clock = (t?: string) => (t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null);

function AnswerCard({ r, busy, cam, price, any }: { r: Result | null; busy: boolean; cam?: Camera; price: number; any: boolean }) {
  if (busy) {
    return (
      <section className="card sc-result enter" aria-live="polite" aria-busy="true">
        <div className="sc-result-photo sc-skel" />
        <div className="sc-result-body">
          <p className="sc-result-kicker">{any ? "Asking the cameras worth paying…" : `${cam?.place ?? "The camera"} is taking a photo…`}</p>
          <div className="sc-skel sc-skel-line" style={{ width: "70%" }} />
          <div className="sc-tiles">{[0, 1, 2].map((i) => <div key={i} className="sc-tile sc-skel" style={{ height: 64 }} />)}</div>
        </div>
      </section>
    );
  }
  if (!r) return null;
  if (r.error) {
    return (
      <section className="card sc-result sc-result-error enter" aria-live="polite">
        <div className="sc-result-body">
          <p className="sc-result-kicker">No answer</p>
          <p className="sc-result-head">{r.error}</p>
        </div>
      </section>
    );
  }
  const a = r.answer;
  const obj = a && typeof a === "object" ? (a as Record<string, unknown>) : null;
  const headKey = obj ? HEADLINE.find((k) => typeof obj[k] === "string") : undefined;
  const head = typeof a === "string" ? a : headKey ? String(obj![headKey]) : r.label ?? "Answer";
  const rows = obj ? Object.entries(obj).filter(([k]) => k !== "confidence" && k !== headKey) : [];
  const short = rows.filter(([, v]) => show(v).length <= 28);
  const long = rows.filter(([, v]) => show(v).length > 28);
  const conf = typeof obj?.confidence === "number" ? Math.round((obj.confidence as number) * 100) : null;
  const taken = clock(r.frameAt) ?? clock(r.at);
  return (
    <section className="card sc-result enter" aria-live="polite">
      {r.thumbnail ? (
        <figure className="sc-result-photo">
          <img src={r.thumbnail} alt={`The photo ${r.place ?? "the camera"} answered from`} />
          {taken && <figcaption className="sc-still-tag">Photo taken {taken}</figcaption>}
        </figure>
      ) : null}
      <div className="sc-result-body">
        <p className="sc-result-kicker"><span className="sc-dot" aria-hidden="true" /> {any ? "Answer from the fleet" : r.place ?? cam?.place}</p>
        <p className="sc-result-head">{head}</p>
        {short.length > 0 && (
          <dl className="sc-tiles">
            {short.map(([k, v]) => <div key={k} className="sc-tile"><dt>{nice(k)}</dt><dd>{show(v)}</dd></div>)}
          </dl>
        )}
        {long.length > 0 && (
          <dl className="sc-rows">
            {long.map(([k, v]) => <div key={k}><dt>{nice(k)}</dt><dd>{show(v)}</dd></div>)}
          </dl>
        )}
        {any && r.findings?.length ? (
          <ul className="sc-rows sc-findings">
            {r.findings.map((f, i) => <li key={i}><b>{f.place ?? f.camera}</b><span>{typeof f.answer === "string" ? f.answer : f.answer?.summary ?? f.error ?? ""}</span></li>)}
          </ul>
        ) : null}
        {conf !== null && (
          <div className="sc-conf" aria-label={`Confidence ${conf}%`}>
            <span>Confidence</span><div className="sc-conf-bar"><i style={{ width: `${conf}%` }} /></div><b>{conf}%</b>
          </div>
        )}
        <footer className="sc-result-foot">
          <span>Paid {usd(price)} from the demo wallet{!any ? <> · the camera earned {usd(2_000_000)}</> : null}</span>
          {r.proof && (
            <span className="sc-result-links">
              {proofUrl(r.proof.cameraAnswerHcs) && <a href={proofUrl(r.proof.cameraAnswerHcs)!} target="_blank" rel="noreferrer">Signed answer</a>}
              {proofUrl(r.proof.routerPaidCamera) && <a href={proofUrl(r.proof.routerPaidCamera)!} target="_blank" rel="noreferrer">Camera payment</a>}
              {proofUrl(r.proof.routerSaleHcs) && <a href={proofUrl(r.proof.routerSaleHcs)!} target="_blank" rel="noreferrer">Sale record</a>}
            </span>
          )}
        </footer>
      </div>
    </section>
  );
}

const ANY = "__any";

export function AskPage() {
  const id = useId();
  const { cameras, picked, pick, refresh } = useSpotcheck();
  const usable = cameras.filter((c) => c.status !== "pruned");
  const any = picked === ANY;
  const cam = any ? undefined : usable.find((c) => c.label === picked) ?? usable.find((c) => c.online) ?? usable[0];
  const [q, setQ] = useState("");
  const question = cam?.questions.find((x) => x.id === q)?.id ?? cam?.questions[0]?.id ?? "describe";
  const [frame, setFrame] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [plain, setPlain] = useState("Is the traffic moving near Piccadilly Circus right now?");
  const price = any ? 8_000_000 : 5_000_000 + (frame && cam?.frames ? 1_000_000 : 0);
  const stills = usable.filter((c) => c.preview).slice(0, 6);

  async function ask() {
    setBusy(true); setResult(null);
    try {
      const r: Result = any
        ? await fetch(`${API}/api/demo-ask-anything`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: plain }) }).then((x) => x.json())
        : await fetch(`${API}/api/demo-ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ camera: cam?.label, q: question, frame: frame && cam?.frames }) }).then((x) => x.json());
      setResult(any ? { ...r, thumbnail: r.findings?.find((f) => f.thumbnail)?.thumbnail } : r); refresh();
    } catch { setResult({ error: "Could not reach the router. Try again." }); }
    setBusy(false);
  }

  return (
    <div className="page-content">
      <header className="page-head enter" style={enter(1)}>
        <div className="page-head-text">
          <h1 className="page-title">Ask a camera</h1>
          <p className="page-sub">Pick a camera, or let the router choose. It takes one fresh photo and answers. Paid from a demo wallet on Hedera testnet.</p>
        </div>
      </header>

      <section className="card settings-card enter sc-ask" style={enter(2)} aria-labelledby={`${id}-ask`}>
        <div className="sc-ask-view">
          {cam ? (
            <figure className="sc-still sc-still-big" data-empty={!cam.preview}>
              {cam.preview ? <img src={cam.preview} alt={`Preview still of ${cam.place}`} /> : <span>No preview yet for this camera.</span>}
              <figcaption className="sc-still-tag">Preview still · {cam.place}</figcaption>
            </figure>
          ) : (
            <div className="sc-mosaic" aria-label="Some of the cameras the router can ask">
              {stills.map((c) => (
                <button type="button" key={c.label} className="sc-still press" onClick={() => { pick(c.label); setQ(""); setResult(null); }} title={`Ask ${c.place}`}>
                  <img src={c.preview!} alt="" /><span className="sc-still-tag">{c.place}</span>
                </button>
              ))}
            </div>
          )}
          {cam && (cam.publisher ? <p className="field-hint">Public feed: {cam.publisher}. It refreshes every few minutes; each answer carries its frame time.</p> : <RetakeStill key={cam.label} label={cam.label} online={cam.online} />)}
        </div>

        <div className="sc-ask-form">
          <h2 id={`${id}-ask`} className="card-title">Your question · {usd(price)} <small className="sc-hbar">{hbar(price)} HBAR</small></h2>
          <div className="fields">
            <label className="field">
              <span className="field-label">Camera</span>
              <select value={any ? ANY : cam?.label ?? ""} onChange={(e) => { pick(e.target.value); setQ(""); setResult(null); }}>
                <option value={ANY}>Any camera: the router picks which to pay</option>
                {usable.map((c) => <option key={c.label} value={c.label}>{c.place}{c.online ? "" : " (offline)"}</option>)}
              </select>
            </label>
            {any ? (
              <label className="field">
                <span className="field-label">Ask in plain words</span>
                <textarea rows={3} value={plain} onChange={(e) => setPlain(e.target.value)} />
                <span className="field-hint">The router reads every camera's ENS records, pays the ones worth asking, and writes one answer.</span>
              </label>
            ) : (
              <label className="field">
                <span className="field-label">Question</span>
                <select value={question} onChange={(e) => setQ(e.target.value)}>
                  {cam?.questions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
              </label>
            )}
            {cam?.frames && (
              <label className="sc-check"><input type="checkbox" checked={frame} onChange={(e) => setFrame(e.target.checked)} /> Buy the photo too ({usd(1_000_000)} more, 0.01 HBAR). Its hash is checked against the signed answer.</label>
            )}
          </div>
          <div className="sc-actions">
            <button type="button" className="btn btn-primary press" disabled={busy || (any ? !plain.trim() : !cam)} onClick={ask}>{busy ? (any ? "Asking cameras…" : "The camera is looking…") : "Ask"}</button>
            {cam && !cam.online && <span className="field-hint">This camera is offline. You won't be charged if it can't answer.</span>}
          </div>
        </div>
      </section>
      <AnswerCard r={result} busy={busy} cam={cam} price={price} any={any} />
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
      <p className="setting-detail">Below ${c.lowUsd.toFixed(2)} of credit, it tops up from its earnings. Every top-up is on Hedera.</p>
      <dl className="sc-figs">
        <div><dt>Credit left</dt><dd>${c.creditUsd.toFixed(4)}</dd></div>
        <div><dt>Compute spent</dt><dd>${c.spentUsd.toFixed(4)}</dd></div>
        <div><dt>Per model call</dt><dd>${c.avgUsdPerCall.toFixed(5)}</dd></div>
        <div><dt>Router profit per sale</dt><dd>{dollars(perSale * (rate || 0.05))} <small className="sc-hbar">{perSale.toFixed(3)} ℏ</small></dd></div>
        <div><dt>Bought from profit</dt><dd>{dollars(c.toppedUpUsd)} <small className="sc-hbar">{hbar(c.toppedUpTinybars)} ℏ · {c.topups.length} top-up{c.topups.length === 1 ? "" : "s"}</small></dd></div>
      </dl>
      {c.topups.length > 0 && (
        <ul className="sc-topups">
          {c.topups.slice(0, 5).map((t) => (
            <li key={t.routerTx}>
              <span>{new Date(t.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
              <span>{dollars(t.usd)} of credit <small className="sc-hbar">{hbar(t.tinybars)} ℏ at ${t.usdPerHbar.toFixed(4)}/ℏ</small></span>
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
          <p className="setting-detail">Everything an agent needs, in one file.</p>
          <Code>{`curl -O ${SITE}/SKILL.md`}</Code>
          <p className="sc-links"><a href={`${SITE}/SKILL.md`} target="_blank" rel="noreferrer">Read SKILL.md</a><a href={`${SITE}/llms.txt`} target="_blank" rel="noreferrer">llms.txt</a></p>
        </section>

        <section className="card settings-card enter" style={enter(2.3)} aria-labelledby={`${id}-mcp`}>
          <h2 id={`${id}-mcp`} className="card-title">MCP server</h2>
          <p className="setting-detail">Three tools. Runs locally, so your key stays with you.</p>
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
          <p className="setting-detail">Pays {usd(5_000_000)} (0.05 HBAR). Refuses anything over {usd(10_000_000)}.</p>
          <Code>{`curl -O ${SITE}/ask.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<testnet key> \
  node ask.mjs phone-1 describe`}</Code>
        </section>

        <section className="card settings-card enter" style={enter(2.9)} aria-labelledby={`${id}-usdc`}>
          <h2 id={`${id}-usdc`} className="card-title">HTTP · USDC on h402</h2>
          <p className="setting-detail">Any x402 client, $0.02 in testnet USDC.</p>
          <Code>{`POST ${API}/api/v1/ask
{"camera": "phone-1", "question": "describe"}`}</Code>
          <p className="sc-links"><a href={`${API}/api/cameras`} target="_blank" rel="noreferrer">Camera list (free JSON)</a><a href="https://api.h402.007575.xyz/listings" target="_blank" rel="noreferrer">h402 listings</a></p>
        </section>
      </div>
    </div>
  );
}
