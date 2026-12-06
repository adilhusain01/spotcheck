// The router's judgement: turn a plain question into which cameras to buy from, then say what they saw.
import { config } from "./config.mjs";
import { ensureCredit, meter } from "./compute.mjs";
import { questionsOf, VERTICALS } from "./verticals.mjs";

async function complete(prompt, maxTokens = 400) {
  await ensureCredit();
  const res = await fetch(
    config.vision.url,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${config.vision.token}`, "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: prompt }], max_tokens: maxTokens, temperature: 0 }),
    },
  );
  const body = await res.json();
  meter(body?.result?.usage);
  return String(body?.result?.choices?.[0]?.message?.content ?? body?.result?.response ?? "");
}

const json = (text) => { const m = text.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; };

export async function plan(question, cameras) {
  const menu = cameras.map((c) => ({ label: c.label, place: c.place, vertical: c.vertical, lat: c.lat, lng: c.lng,
    passed_checks: `${c.score}/${c.checks}`, price_hbar: Number(c.price) / 1e8 }));
  const kinds = Object.fromEntries(Object.keys(VERTICALS).map((k) => [k, Object.fromEntries(Object.entries(questionsOf(k)).map(([q, d]) => [q, d.label]))]));
  const text = await complete(`You route questions about real places to paid cameras. Each camera answer costs its price.
Question: ${JSON.stringify(question)}
Question types by kind of place: ${JSON.stringify(kinds)}
Active cameras: ${JSON.stringify(menu)}
Pick at most 2 cameras that can answer it, nearest to any place named in the question first, then better spot check record. Pick none if no camera fits.
Reply with JSON only. question_id must be one of the ids listed above (for example "status"), never free text; use "describe" when no specific question fits: {"vertical": string or null, "question_id": string or null, "cameras": [labels], "why": short reason}`);
  return json(text) ?? { cameras: [], why: "could not plan" };
}

export async function summarise(question, findings) {
  return (await complete(`Answer this question in one or two plain sentences for someone deciding where to go. Use only these camera findings, name the places, say if a camera saw nothing useful.
Question: ${JSON.stringify(question)}
Findings: ${JSON.stringify(findings)}`, 200)).trim();
}
