// The router pays for its own inference out of what it earns.
// Every model call reports its usage in the provider's billing unit (neurons); the router keeps a compute credit in USD
// and takes each call off it at list price. When the credit runs low, the router sends HBAR to the compute relayer.
// The relayer converts it at the network's live HBAR/USD rate, adds that much credit, and passes the HBAR on to the
// settlement account that pays the compute bill. Every top-up is logged to the Hedera topic, so the books are public.
import fs from "node:fs";
import { config } from "./config.mjs";
import { logToHcs, sendHbar } from "./hedera.mjs";

const FILE = new URL("../data/compute.json", import.meta.url);
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
export const USD_PER_NEURON = 0.011 / 1000; // list price: $0.011 per 1,000 neurons
const LOW_USD = Number(process.env.COMPUTE_LOW_USD ?? 0.01);
const TOPUP_USD = Number(process.env.COMPUTE_TOPUP_USD ?? 0.05);

const EMPTY = { creditUsd: 0, spentUsd: 0, neurons: 0, calls: 0, unmetered: 0, toppedUpUsd: 0, toppedUpTinybars: "0", topups: [] };
let book = (() => { try { return { ...EMPTY, ...JSON.parse(fs.readFileSync(FILE, "utf8")) }; } catch { return { ...EMPTY }; } })();
const save = () => fs.writeFileSync(FILE, JSON.stringify(book, null, 2));

export async function usdPerHbar() {
  const r = await fetch(`${MIRROR}/network/exchangerate`).then((x) => x.json());
  const { cent_equivalent, hbar_equivalent } = r.current_rate;
  return cent_equivalent / hbar_equivalent / 100;
}

export async function topUp() {
  const relayer = config.accounts.relayer;
  if (!relayer) throw new Error("no compute relayer account");
  const settlement = process.env.SETTLEMENT_ACCOUNT_ID ?? process.env.HEDERA_OPERATOR_ID;
  const rate = await usdPerHbar();
  const tinybars = BigInt(Math.ceil((TOPUP_USD / rate) * 1e8));
  const routerTx = await sendHbar(config.router, relayer.accountId, tinybars, "Spotcheck compute top-up");
  const usd = (Number(tinybars) / 1e8) * rate;
  book.creditUsd += usd;
  book.toppedUpUsd += usd;
  book.toppedUpTinybars = (BigInt(book.toppedUpTinybars) + tinybars).toString();
  const settleTx = await sendHbar(relayer, settlement, tinybars, "Spotcheck compute settlement");
  const entry = { at: new Date().toISOString(), tinybars: tinybars.toString(), usd: Number(usd.toFixed(6)), usdPerHbar: rate, routerTx, settleTx };
  book.topups = [entry, ...book.topups].slice(0, 50);
  save();
  logToHcs(config.router, { kind: "topup", ...entry, creditUsd: Number(book.creditUsd.toFixed(6)) }).catch(() => {});
  return entry;
}

let pending = null;
// Called before every model call: tops up when credit is low, and refuses when it is gone and can't be refilled.
export async function ensureCredit() {
  if (book.creditUsd >= LOW_USD) return;
  pending ??= topUp().finally(() => { pending = null; });
  try { await pending; } catch (e) {
    if (book.creditUsd <= 0) throw Object.assign(new Error(`The router is out of compute credit and could not top up (${e.message}). You were not charged.`), { status: 503 });
  }
}

// Called after every model call with the usage it reported.
export function meter(usage) {
  const neurons = Number(usage?.neurons ?? 0);
  book.calls += 1;
  if (!neurons) book.unmetered += 1;
  book.neurons += neurons;
  const usd = neurons * USD_PER_NEURON;
  book.spentUsd += usd;
  book.creditUsd -= usd;
  save();
}

export const computeStats = () => ({
  creditUsd: Number(book.creditUsd.toFixed(6)),
  spentUsd: Number(book.spentUsd.toFixed(6)),
  toppedUpUsd: Number(book.toppedUpUsd.toFixed(6)),
  toppedUpTinybars: book.toppedUpTinybars,
  neurons: Math.round(book.neurons),
  calls: book.calls,
  avgUsdPerCall: book.calls ? Number((book.spentUsd / book.calls).toFixed(6)) : 0,
  usdPerNeuron: USD_PER_NEURON,
  lowUsd: LOW_USD,
  topupUsd: TOPUP_USD,
  relayer: config.accounts.relayer?.accountId ?? null,
  topups: book.topups.slice(0, 10),
});
