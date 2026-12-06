// Live Spotcheck data in the shape the dashboard block expects: cameras stand in for people and repositories,
import { avatarUrl } from "./kinds";
// paid answers for pull requests. Everything comes from the server's ENS read, the router's books and the
// Hedera topic, so the numbers match HashScan.
import type { AnalyticsDashboardData, AnalyticsKpi, AnalyticsPullRequest } from "@/components/analytics-dashboard/data";

export const API = "https://spotcheck-api.adilhusain.dev";
export const SITE = "https://spotcheck.adilhusain.dev";
export const TOPIC = "0.0.11753322";
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const COLORS = ["#4c9bff", "#2fd0b5", "#f2b54a", "#9d8df5", "#f08a3c", "#e2689b", "#7ccf5b"];

export type Camera = {
  label: string; name: string; vertical: string; place: string; lat: number; lng: number; price: string;
  hedera: string; status: string; frames: boolean; score: number; online: boolean; preview?: string | null; kind?: "phone" | "road" | "park"; publisher?: string | null;
  questions: { id: string; label: string }[];
};
export type Stats = {
  router: string; balanceTinybars: number; earnedTinybars: number; spentTinybars: number; profitTinybars: number;
  outsideEarnedTinybars: number; outsideUsdcMicro: number; outsideBuyers: number; sales: number; purchases: number; hashscan: string;
  compute?: Compute; usdPerHbar?: number | null;
};
export type Compute = {
  creditUsd: number; spentUsd: number; toppedUpUsd: number; toppedUpTinybars: string; neurons: number; calls: number; avgUsdPerCall: number;
  lowUsd: number; topupUsd: number; relayer: string | null;
  topups: { at: string; tinybars: string; usd: number; usdPerHbar: number; routerTx: string; settleTx: string }[];
};
type Msg = { at: Date; seq: number; body: Record<string, any> };

export const hbar = (t: number | string) => (Number(t) / 1e8).toFixed(2);
// Dollars first: amounts here are cents or less, so small values keep more digits.
export const dollars = (usd: number) => `$${usd >= 1 ? usd.toFixed(2) : usd >= 0.01 ? usd.toFixed(3) : usd.toFixed(4)}`;
let RATE = 0.05; // USD per HBAR, replaced by the network's live rate when stats load
export const setRate = (r?: number | null) => { if (r) RATE = r; };
export const usd = (tinybars: number | string) => dollars((Number(tinybars) / 1e8) * RATE);
export const money = (tinybars: number | string) => `${usd(tinybars)} (${hbar(tinybars)} ℏ)`;
const short = (name?: string) => String(name ?? "").replace(/\.spotcheck\.eth$/, "");
const day = 86_400_000;

// A camera has no face, so each gets a small lens mark in its own colour.
function ago(at: Date) {
  const m = Math.max(0, Math.round((Date.now() - at.getTime()) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}

async function topicMessages(pages = 3): Promise<Msg[]> {
  const out: Msg[] = [];
  let url: string | null = `${MIRROR}/topics/${TOPIC}/messages?limit=100&order=desc`;
  for (let i = 0; i < pages && url; i++) {
    const page: any = await fetch(url).then((r) => r.json());
    for (const m of page.messages ?? []) {
      try {
        out.push({ at: new Date(Number(m.consensus_timestamp.split(".")[0]) * 1000), seq: m.sequence_number, body: JSON.parse(atob(m.message)) });
      } catch { /* not ours */ }
    }
    url = page.links?.next ? `https://testnet.mirrornode.hedera.com${page.links.next}` : null;
  }
  return out;
}

function sceneOf(answer: any) {
  if (!answer || typeof answer !== "object") return String(answer ?? "No answer");
  if (answer.scene) return answer.scene;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(answer)) {
    if (k === "confidence" || v === null || v === undefined) continue;
    const name = k.replace(/_/g, " ");
    if (v === true || v === false) parts.push(`${name}: ${v ? "yes" : "no"}`);
    else if (Array.isArray(v)) { if (v.length) parts.push(`${name}: ${v.join(", ")}`); }
    else if (v !== "" && v !== "none" && v !== "None") parts.push(`${name}: ${v}`);
  }
  if (!parts.length) return "Camera couldn't tell from the photo";
  const s = parts.join(" · ");
  return s[0].toUpperCase() + s.slice(1);
}

export async function loadSpotcheck(): Promise<{ data: AnalyticsDashboardData; cameras: Camera[]; stats: Stats }> {
  const [{ cameras }, stats, msgs] = await Promise.all([
    fetch(`${API}/api/cameras`).then((r) => r.json()) as Promise<{ cameras: Camera[] }>,
    fetch(`${API}/api/stats`).then((r) => r.json()) as Promise<Stats>,
    topicMessages().catch(() => [] as Msg[]),
  ]);
  setRate(stats.usdPerHbar);
  const color = new Map(cameras.map((c, i) => [c.label, COLORS[i % COLORS.length]]));
  const answers = msgs.filter((m) => m.body.kind === "answer");
  const sales = msgs.filter((m) => m.body.kind === "sale");
  const checks = msgs.filter((m) => m.body.kind === "spotcheck" || m.body.kind === "prune");

  // Two ranges: today in 2-hour steps, and the last seven days.
  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => new Date(today0.getTime() - (6 - i) * day));
  const usdc = (stats.outsideUsdcMicro ?? 0) / 1e6;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const pct = (a: number[]) => { const half = Math.floor(a.length / 2), h = sum(a.slice(0, half)), t = sum(a.slice(half)); return h ? Math.round(((t - h) / h) * 100) : t ? 100 : 0; };

  function build(starts: Date[], step: number, labels: string[]) {
    const idx = (at: Date) => starts.findIndex((d) => at >= d && at.getTime() < d.getTime() + step);
    const count = (list: Msg[], pick?: (m: Msg) => boolean) => starts.map((_, i) => list.filter((m) => (!pick || pick(m)) && idx(m.at) === i).length);
    const inRange = (m: Msg) => idx(m.at) >= 0;
    const series: Record<string, number[]> = {};
    const lines: Record<string, { added: number; removed: number }> = {};
    for (const c of cameras) {
      series[c.label] = count(answers, (m) => short(m.body.camera) === c.label);
      lines[c.label] = {
        added: answers.filter((m) => inRange(m) && short(m.body.camera) === c.label).length,
        removed: checks.filter((m) => inRange(m) && short(m.body.camera) === c.label && (m.body.verdict === "fail" || m.body.kind === "prune")).length,
      };
    }
    const salesPer = count(sales);
    const profitPer = starts.map((_, i) => sales.filter((m) => idx(m.at) === i).reduce((a, m) => a + Number(m.body.earned ?? 0) - Number(m.body.spent ?? 0), 0) / 1e8);
    const kpis: AnalyticsKpi[] = [
      { id: "sales", label: "Answers sold", icon: "commit", value: String(stats.sales), delta: pct(salesPer), spark: salesPer },
      { id: "profit", label: "Router profit", icon: "merge", value: usd(stats.profitTinybars), badge: `${hbar(stats.profitTinybars)} ℏ`, delta: pct(profitPer), spark: profitPer },
      { id: "outside", label: "Paid by outside agents", icon: "pull", value: dollars(usdc + (Number(stats.outsideEarnedTinybars) / 1e8) * (stats.usdPerHbar ?? 0.05)), delta: 1, badge: `${stats.outsideBuyers} buyer${stats.outsideBuyers === 1 ? "" : "s"}`, spark: starts.map((_, i) => (i === starts.length - 1 ? stats.outsideBuyers : 0)) },
      { id: "compute", label: "Compute credit, self-funded", icon: "clock", value: `$${(stats.compute?.creditUsd ?? 0).toFixed(3)}`, delta: 1, badge: `${stats.compute?.topups.length ?? 0} top-up${stats.compute?.topups.length === 1 ? "" : "s"}`, spark: [...(stats.compute?.topups ?? [])].reverse().map((t) => t.usd) },
    ];
    return { kpis, activity: { labels, series, lines } };
  }
  const hours = Array.from({ length: 12 }, (_, i) => new Date(today0.getTime() + i * 2 * 3_600_000));
  const todayData = build(hours, 2 * 3_600_000, hours.map((d) => d.toLocaleTimeString(undefined, { hour: "numeric" })));
  const weekData = build(days, day, days.map((d) => d.toLocaleDateString(undefined, { weekday: "short" })));
  const perDay = (list: Msg[]) => days.map((d) => list.filter((m) => m.at >= d && m.at.getTime() < d.getTime() + day).length);

  const pullRequests: AnalyticsPullRequest[] = [];
  for (const m of [...answers, ...checks].sort((a, b) => b.seq - a.seq).slice(0, 40)) {
    const label = short(m.body.camera ?? "");
    const cam = cameras.find((c) => c.label === label);
    if (!cam) continue; // answers from retired demo cameras stay on Hedera but not in this list
    const sale = sales.find((s) => short(s.body.camera) === label && s.seq > m.seq && s.seq - m.seq < 4);
    const isAnswer = m.body.kind === "answer";
    const a = m.body.answer ?? {};
    pullRequests.push({
      number: m.seq,
      title: isAnswer ? sceneOf(a) : m.body.kind === "prune" ? `${label} pruned on ENS for lying` : `Spot check: card showed ${m.body.expected ?? "?"}, camera said ${m.body.seen ?? "nothing"}`,
      author: label,
      status: isAnswer ? { kind: "merged", label: "Paid answer" } : m.body.kind === "prune" || m.body.verdict === "fail" ? { kind: "open", label: m.body.kind === "prune" ? "Pruned" : "Failed check" } : { kind: "review", label: "Spot check" },
      repository: cam?.place ?? label,
      opened: m.at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
      age: ago(m.at),
      today: m.at >= today0,
      additions: sale ? Number(sale.body.earned) / 1e6 : 0,
      deletions: sale ? Number(sale.body.spent) / 1e6 : 0,
      comments: Array.isArray(a.things) ? a.things.length : 0,
      problem: isAnswer ? [
        sceneOf(a),
        ...(Array.isArray(a.things) && a.things.length ? [`Things in view: ${a.things.join(", ")}.`] : []),
        ...(a.people_count !== undefined ? [`People in view: ${a.people_count}. People are counted, never described.`] : []),
        ...(a.confidence !== undefined ? [`Confidence ${Math.round(a.confidence * 100)}%.`] : []),
      ] : [`The router paid ${label} to read a code only the router knows. Verdict: ${m.body.verdict ?? m.body.kind}.`],
      approach: [
        `Logged to Hedera topic \`${TOPIC}\` as message #${m.seq}.`,
        ...(m.body.frameHash ? [`Photo SHA-256 \`${String(m.body.frameHash).slice(0, 16)}…\`, signed by the camera's own Hedera key.`] : []),
        ...(sale ? [`Asker paid the router ${money(sale.body.earned)}; the router paid the camera ${money(sale.body.spent)}${sale.body.cameraPaymentTx ? ` in \`${sale.body.cameraPaymentTx}\`` : ""}.`] : []),
      ],
    });
  }

  const data: AnalyticsDashboardData = {
    people: cameras.map((c) => ({ handle: c.label, avatar: avatarUrl(c.label, c.kind), color: color.get(c.label)!, role: c.place })),
    ranges: [
      { id: "today", label: "Today", caption: `${today0.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })} · Hedera testnet` },
      { id: "week", label: "Week", caption: `${days[0].toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${days[6].toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · Hedera testnet` },
    ],
    kpis: { today: todayData.kpis, week: weekData.kpis },
    activity: { today: todayData.activity, week: weekData.activity },
    repositories: cameras.map((c) => {
      const mine = answers.filter((m) => short(m.body.camera) === c.label);
      const last = mine[0]?.at;
      return {
        name: `spotcheck.eth/${c.label}`, description: c.place, language: c.vertical, languageColor: color.get(c.label)!,
        visibility: c.status === "pruned" ? "Pruned" : c.online ? "Live" : "Offline",
        openPrs: c.questions.length, stars: mine.length,
        updated: last ? `Last answer ${ago(last)} ago` : "No answers yet",
        updatedMinutes: last ? (Date.now() - last.getTime()) / 60000 : 1e9,
        activity: perDay(mine),
        image: c.preview ?? null,
        publisher: c.publisher ?? null,
      };
    }),
    pullRequests,
  };
  return { data, cameras, stats };
}
