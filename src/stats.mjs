// The router's books, read from the Hedera mirror node: what it earned, spent and holds.
import { config } from "./config.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

export async function routerStats() {
  const id = config.router.accountId;
  const [acct, txs] = await Promise.all([
    fetch(`${MIRROR}/accounts/${id}`).then((r) => r.json()),
    fetch(`${MIRROR}/transactions?account.id=${id}&transactiontype=CRYPTOTRANSFER&limit=100&order=desc`).then((r) => r.json()),
  ]);
  let earned = 0, spent = 0, sales = 0, purchases = 0;
  const own = new Set(Object.values(config.accounts).filter((a) => a?.accountId).map((a) => a.accountId));
  let outsideEarned = 0;
  for (const t of txs.transactions ?? []) {
    if (t.result !== "SUCCESS") continue;
    const memo = Buffer.from(t.memo_base64 ?? "", "base64").toString();
    // Bonds are held for cameras, and refunds return a slashed bond to askers: neither is trade.
    if (memo.startsWith("Spotcheck bond") || memo.startsWith("Spotcheck refund")) continue;
    const mine = t.transfers.find((x) => x.account === id)?.amount ?? 0;
    if (mine > 0) {
      earned += mine; sales++;
      const payer = t.transfers.find((x) => x.amount < 0 && x.account !== "0.0.9185802")?.account;
      if (payer && !own.has(payer) && payer !== process.env.HEDERA_OPERATOR_ID) outsideEarned += mine;
    } else if (mine < 0) { spent += -mine; purchases++; }
  }
  return {
    router: id, balanceTinybars: acct.balance?.balance ?? 0,
    earnedTinybars: earned, spentTinybars: spent, profitTinybars: earned - spent,
    outsideEarnedTinybars: outsideEarned, sales, purchases,
    hashscan: `https://hashscan.io/testnet/account/${id}`,
  };
}
