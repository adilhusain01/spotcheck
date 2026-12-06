import { useCallback, useEffect, useState } from "react";
import { AnalyticsDashboard } from "@/components/block/analytics-dashboard";
import type { AnalyticsDashboardData, AnalyticsPullRequest } from "@/components/analytics-dashboard/data";
import { loadSpotcheck, type Camera, type Stats } from "@/spotcheck-data";
import { SpotcheckContext } from "@/spotcheck-store";

// The router agent is the signed-in account: it earns from askers and pays the cameras.
const ROUTER_AVATAR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#d4541c"/><path d="M11 15v-4h4M25 11h4v4M29 25v4h-4M15 29h-4v-4" fill="none" stroke="#fff" stroke-width="2.4"/><circle cx="20" cy="20" r="4.5" fill="#fff"/></svg>')}`;

// The answer panel's assistant explains an answer from what is already on Hedera.
function explain(question: string, pr: AnalyticsPullRequest) {
  const q = question.toLowerCase();
  if (/(proof|verify|trust|real|hash|sign)/.test(q)) return pr.approach.join(" ");
  if (/(pay|cost|price|earn|hbar|money)/.test(q)) return pr.approach.find((p) => p.includes("paid")) ?? "This entry has no payment attached.";
  if (/(people|person|who)/.test(q)) return pr.problem.find((p) => p.startsWith("People")) ?? "Cameras count people and never describe them.";
  return `${pr.title} ${pr.problem.slice(1).join(" ")}`.trim();
}

export default function App() {
  const [state, setState] = useState<{ data: AnalyticsDashboardData; cameras: Camera[]; stats: Stats } | null>(null);
  const [error, setError] = useState(false);
  const hash = decodeURIComponent(location.hash.slice(1));
  const [picked, setPicked] = useState<string | null>(hash || null);
  const refresh = useCallback(() => { loadSpotcheck().then(setState).catch(() => setError(true)); }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 30_000); return () => clearInterval(t); }, [refresh]);

  if (!state) {
    return <div className="sc-loading">{error ? "Could not reach Spotcheck. Retrying…" : "Reading cameras from ENS and the ledger from Hedera…"}</div>;
  }
  return (
    <SpotcheckContext value={{ stats: state.stats, cameras: state.cameras, picked, pick: setPicked, refresh }}>
      <div style={{ height: "100dvh" }}>
        <AnalyticsDashboard
          variant="fill"
          defaultPage={hash ? "ask" : "overview"}
          data={state.data}
          brand={{ name: "Spotcheck", logo: <img src={ROUTER_AVATAR} alt="" width={22} height={22} style={{ borderRadius: 6, display: "block" }} /> }}
          user={{ name: "Router agent", email: `${state.stats.router} · spotcheck.eth`, avatar: ROUTER_AVATAR, role: "Earns from askers, pays cameras" }}
          defaultAccent="orange"
          assistantName="Spotcheck"
          onAsk={explain}
        />
      </div>
    </SpotcheckContext>
  );
}
