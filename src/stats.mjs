// The router's books, read from the Hedera mirror node: what it earned, spent and holds.
import { config } from "./config.mjs";
import { computeStats, usdPerHbar } from "./compute.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const USDC = "0.0.429274"; // testnet USDC, paid through the h402 marketplace's facilitator
const FEE_PAYERS = new Set(["0.0.9185802", "0.0.11722455"]); // facilitators that pay network fees, never buyers
// No answer costs more than 0.08 HBAR or a few cents of USDC; anything larger coming in is funding (a faucet or the
// owner topping the router up), never a sale.
const MAX_SALE_TINYBARS = 100_000_000, MAX_SALE_USDC_MICRO = 1_000_000;

export async function routerStats() {
  const id = config.router.accountId;
  const [acct, txs] = await Promise.all([
    fetch(`${MIRROR}/accounts/${id}`).then((r) => r.json()),
    fetch(`${MIRROR}/transactions?account.id=${id}&transactiontype=CRYPTOTRANSFER&limit=100&order=desc`).then((r) => r.json()),
  ]);
  let earned = 0, spent = 0, sales = 0, purchases = 0;
  const own = new Set(Object.values(config.accounts).filter((a) => a?.accountId).map((a) => a.accountId));
  let outsideEarned = 0, outsideUsdc = 0;
  const outsideBuyers = new Set();
  for (const t of txs.transactions ?? []) {
    if (t.result !== "SUCCESS") continue;
    const memo = Buffer.from(t.memo_base64 ?? "", "base64").toString();
    // Bonds are held for cameras, and refunds return a slashed bond to askers: neither is trade.
    if (memo.startsWith("Spotcheck bond") || memo.startsWith("Spotcheck refund")) continue;
    // Compute top-ups buy prepaid credit; only the part used is a cost, counted below.
    if (memo.startsWith("Spotcheck compute")) continue;
    // A camera owner withdrawing to the router, or the router giving a camera float for its logging fees, is not trade.
    if (memo.startsWith("Spotcheck withdrawal") || memo.startsWith("Spotcheck float")) continue;
    const usdcIn = (t.token_transfers ?? []).find((x) => x.token_id === USDC && x.account === id && x.amount > 0);
    if (usdcIn && usdcIn.amount > MAX_SALE_USDC_MICRO) continue;
    if (usdcIn) {
      const payer = t.token_transfers.find((x) => x.token_id === USDC && x.amount < 0)?.account;
      if (payer && !own.has(payer)) { outsideUsdc += usdcIn.amount; outsideBuyers.add(payer); }
      sales++;
      continue;
    }
    const mine = t.transfers.find((x) => x.account === id)?.amount ?? 0;
    if (mine > MAX_SALE_TINYBARS) continue;
    if (mine > 0) {
      earned += mine; sales++;
      const payer = t.transfers.find((x) => x.amount < 0 && !FEE_PAYERS.has(x.account))?.account;
      if (payer && !own.has(payer) && payer !== process.env.HEDERA_OPERATOR_ID) { outsideEarned += mine; outsideBuyers.add(payer); }
    } else if (mine < 0) { spent += -mine; purchases++; }
  }
  const c = computeStats();
  const live = await usdPerHbar().catch(() => null);
  const rate = c.topups[0]?.usdPerHbar ?? live;
  const computeTinybars = rate ? Math.round((c.spentUsd / rate) * 1e8) : 0;
  return {
    usdPerHbar: live ?? rate ?? null,
    router: id, balanceTinybars: acct.balance?.balance ?? 0,
    earnedTinybars: earned, spentTinybars: spent, computeTinybars, profitTinybars: earned - spent - computeTinybars,
    outsideEarnedTinybars: outsideEarned, outsideUsdcMicro: outsideUsdc, outsideBuyers: outsideBuyers.size, sales, purchases,
    hashscan: `https://hashscan.io/testnet/account/${id}`,
  };
}
