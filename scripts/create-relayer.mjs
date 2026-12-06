// Creates the compute relayer account, paid for by the router from its own earnings, and saves it to data/accounts.json.
import fs from "node:fs";
import { AccountCreateTransaction, Client, Hbar, PrivateKey } from "@hiero-ledger/sdk";

const OUT = new URL("../data/accounts.json", import.meta.url);
const accounts = JSON.parse(fs.readFileSync(OUT, "utf8"));
if (accounts.relayer) { console.log("relayer", accounts.relayer.accountId); process.exit(0); }
const client = Client.forTestnet().setOperator(accounts.router.accountId, PrivateKey.fromStringECDSA(accounts.router.key));
const key = PrivateKey.generateECDSA();
const tx = await new AccountCreateTransaction().setECDSAKeyWithAlias(key).setInitialBalance(new Hbar(0.2)).setAccountMemo("Spotcheck compute relayer").execute(client);
const { accountId } = await tx.getReceipt(client);
accounts.relayer = { accountId: accountId.toString(), key: key.toStringRaw(), evm: key.publicKey.toEvmAddress() };
fs.writeFileSync(OUT, JSON.stringify(accounts, null, 2));
console.log("relayer", accounts.relayer.accountId);
process.exit(0);
