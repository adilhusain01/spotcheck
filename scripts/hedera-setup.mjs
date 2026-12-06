// Creates the router, camera and test asker accounts and the HCS topic on testnet.
// Keys are written to data/accounts.json, which is gitignored.
import "dotenv/config";
import fs from "node:fs";
import {
  AccountCreateTransaction, Client, Hbar, PrivateKey, TopicCreateTransaction,
} from "@hiero-ledger/sdk";

const OUT = "data/accounts.json";
const client = Client.forTestnet().setOperator(
  process.env.HEDERA_OPERATOR_ID,
  PrivateKey.fromStringECDSA(process.env.HEDERA_OPERATOR_KEY),
);

const plan = [
  { role: "router", hbar: 8 },
  { role: "cam-ev-1", hbar: 2 },
  { role: "cam-ev-2", hbar: 2 },
  { role: "cam-liar", hbar: 2 },
  { role: "test-asker", hbar: 4 },
  { role: "cam-site-1", hbar: 1.5 },
  { role: "cam-phone-1", hbar: 1.5 },
  { role: "relayer", hbar: 1 }, // compute relayer: turns router HBAR into compute credit
];

async function createAccount(hbar) {
  const key = PrivateKey.generateECDSA();
  const tx = await new AccountCreateTransaction()
    .setECDSAKeyWithAlias(key)
    .setInitialBalance(new Hbar(hbar))
    .setMaxAutomaticTokenAssociations(-1)
    .execute(client);
  const receipt = await tx.getReceipt(client);
  return { accountId: receipt.accountId.toString(), key: key.toStringRaw(), evm: key.publicKey.toEvmAddress() };
}

const state = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
for (const { role, hbar } of plan) {
  if (state[role]) continue;
  state[role] = await createAccount(hbar);
  fs.writeFileSync(OUT, JSON.stringify(state, null, 2));
  console.log(role, state[role].accountId);
}
if (!state.topicId) {
  const tx = await new TopicCreateTransaction().setTopicMemo("Spotcheck answers and spot checks").execute(client);
  state.topicId = (await tx.getReceipt(client)).topicId.toString();
  fs.writeFileSync(OUT, JSON.stringify(state, null, 2));
}
console.log("topic", state.topicId);
client.close();
