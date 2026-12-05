// Hedera helpers: per-account clients, HCS messages, HBAR transfers and answer signatures.
import crypto from "node:crypto";
import {
  Client, Hbar, HbarUnit, PrivateKey, TopicMessageSubmitTransaction, TransferTransaction,
} from "@hiero-ledger/sdk";
import { config } from "./config.mjs";

const clients = new Map();
export function clientFor(acct) {
  if (!clients.has(acct.accountId)) {
    clients.set(acct.accountId, Client.forTestnet().setOperator(acct.accountId, PrivateKey.fromStringECDSA(acct.key)));
  }
  return clients.get(acct.accountId);
}

export async function logToHcs(acct, message) {
  const client = clientFor(acct);
  const tx = await new TopicMessageSubmitTransaction()
    .setTopicId(config.topicId)
    .setMessage(JSON.stringify(message))
    .execute(client);
  const receipt = await tx.getReceipt(client);
  return { sequence: Number(receipt.topicSequenceNumber), txId: tx.transactionId.toString() };
}

export async function sendHbar(from, toAccountId, tinybars, memo) {
  const client = clientFor(from);
  const amount = Hbar.from(Number(tinybars), HbarUnit.Tinybar);
  const tx = await new TransferTransaction()
    .addHbarTransfer(from.accountId, amount.negated())
    .addHbarTransfer(toAccountId, amount)
    .setTransactionMemo(memo.slice(0, 100))
    .execute(client);
  await tx.getReceipt(client);
  return tx.transactionId.toString();
}

export const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// The camera signs the answer it gives, so anyone can check it later against its public key.
export function signAnswer(acct, payload) {
  const bytes = Buffer.from(JSON.stringify(payload));
  return Buffer.from(PrivateKey.fromStringECDSA(acct.key).sign(bytes)).toString("hex");
}

export const hashscanTx = (txId) => {
  const [acct, ts] = txId.split("@");
  return `https://hashscan.io/testnet/transaction/${acct}-${ts.replace(".", "-")}`;
};
