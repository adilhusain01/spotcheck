// ENS (Sepolia, ENSv2): cameras are subnames of the parent, stored as records in the
// parent's Permissioned Resolver and found through wildcard resolution.
import fs from "node:fs";
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseAbi, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize, packetToBytes } from "viem/ens";
import { sepolia } from "viem/chains";
import { config } from "./config.mjs";

const ensState = JSON.parse(fs.readFileSync(new URL("../data/ens.json", import.meta.url), "utf8"));
export const PARENT = config.ens.parent || ensState.name;
const RESOLVER = config.ens.resolver || ensState.resolver;
const transport = http(config.ens.rpcUrl);
export const ensClient = createPublicClient({ chain: sepolia, transport });

const resolverAbi = parseAbi([
  "function setText(bytes name, string key, string value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function multicall(bytes[] data) returns (bytes[])",
]);
const dns = (name) => toHex(packetToBytes(normalize(name)));

let wallet;
function getWallet() {
  if (!wallet) {
    const k = config.ens.ownerKey;
    wallet = createWalletClient({ chain: sepolia, transport, account: privateKeyToAccount(k.startsWith("0x") ? k : `0x${k}`) });
  }
  return wallet;
}

// Writes several text records (and optionally the ETH address) for one name in one transaction.
export async function writeRecords(name, texts, evmAddress) {
  const calls = Object.entries(texts).map(([key, value]) =>
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns(name), key, String(value)] }));
  if (evmAddress) {
    calls.push(encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [dns(name), 60n, evmAddress] }));
  }
  const hash = await getWallet().writeContract({ address: RESOLVER, abi: resolverAbi, functionName: "multicall", args: [calls] });
  await ensClient.waitForTransactionReceipt({ hash });
  return hash;
}

// Writes text records for several names (all in this resolver) in one transaction.
export async function writeMany(byName) {
  const calls = Object.entries(byName).flatMap(([name, texts]) => Object.entries(texts).map(([key, value]) =>
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns(name), key, String(value)] })));
  const hash = await getWallet().writeContract({ address: RESOLVER, abi: resolverAbi, functionName: "multicall", args: [calls] });
  await ensClient.waitForTransactionReceipt({ hash });
  return hash;
}

export const readText = (name, key) => ensClient.getEnsText({ name: normalize(name), key });

export const CAMERA_KEYS = [
  "agent-context", "agent-endpoint[web]", "spotcheck.vertical", "spotcheck.place", "spotcheck.geo",
  "spotcheck.price", "spotcheck.hedera", "spotcheck.status", "spotcheck.score", "spotcheck.checks", "spotcheck.frames", "spotcheck.preview",
];

// Discovery: the parent's index record lists camera labels; each camera's records describe it.
export async function discoverCameras() {
  const list = async (key) => ((await readText(PARENT, key)) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const [active, pruned] = await Promise.all([list("spotcheck.cameras"), list("spotcheck.pruned")]);
  const labels = [...new Set([...active, ...pruned])];
  return Promise.all(labels.map(async (label) => {
    const name = `${label}.${PARENT}`;
    const values = await Promise.all(CAMERA_KEYS.map((k) => readText(name, k).catch(() => null)));
    const r = Object.fromEntries(CAMERA_KEYS.map((k, i) => [k, values[i]]));
    const [lat, lng] = (r["spotcheck.geo"] ?? "").split(",").map(Number);
    return {
      label, name,
      vertical: r["spotcheck.vertical"], place: r["spotcheck.place"], lat, lng,
      price: BigInt(r["spotcheck.price"] ?? "0"), hedera: r["spotcheck.hedera"],
      endpoint: r["agent-endpoint[web]"], status: r["spotcheck.status"] ?? "active",
      frames: r["spotcheck.frames"] === "yes",
      score: Number(r["spotcheck.score"] ?? 0), checks: Number(r["spotcheck.checks"] ?? 0),
      context: r["agent-context"], preview: r["spotcheck.preview"] || null,
    };
  }));
}
