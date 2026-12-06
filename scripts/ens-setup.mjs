// Registers the Spotcheck parent name on Sepolia (ENSv2), with its own Permissioned Resolver.
// Camera subnames live as records in that resolver (wildcard resolution), written by the router.
import "dotenv/config";
import fs from "node:fs";
import {
  createPublicClient, createWalletClient, encodeAbiParameters, encodeFunctionData, erc20Abi,
  http, keccak256, parseAbi, parseEventLogs, stringToHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { getChainContractAddress } from "@ensdomains/ensjs/contracts";
import { getAvailable, getRegisterPrice } from "@ensdomains/ensjs/public";
import { randomSecret } from "@ensdomains/ensjs/utils";
import { commitName, registerName } from "@ensdomains/ensjs/wallet";

const OUT = "data/ens.json";
const LABELS = (process.argv[2] ?? "spotcheck,spotcheck-agents,spotcheckhq").split(",");
const chain = addEnsContracts(sepolia);
const transport = http(process.env.SEPOLIA_RPC_URL);
const account = privateKeyToAccount(process.env.ENS_OWNER_KEY.startsWith("0x") ? process.env.ENS_OWNER_KEY : `0x${process.env.ENS_OWNER_KEY}`);
const pub = createPublicClient({ chain, transport });
const wallet = createWalletClient({ account, chain, transport });
const addr = (contract) => getChainContractAddress({ client: pub, contract });
const state = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
const save = () => fs.writeFileSync(OUT, JSON.stringify(state, null, 2));
const wait = (hash) => pub.waitForTransactionReceipt({ hash });

if (!state.resolver) {
  const factoryAbi = parseAbi([
    "function deployProxy(address implementation, uint256 salt, bytes data)",
    "event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)",
  ]);
  const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n;
  const salt = BigInt(keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }],
    [keccak256(stringToHex("OwnedResolver")), account.address, 0n],
  )));
  const data = encodeFunctionData({
    abi: parseAbi(["function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)"]),
    functionName: "initialize",
    args: [[{ account: account.address, roleBitmap: ALL_ROLES }], []],
  });
  const hash = await wallet.writeContract({
    address: addr("ensVerifiableFactory"), abi: factoryAbi, functionName: "deployProxy",
    args: [addr("ensPermissionedResolverImpl"), salt, data],
  });
  const [log] = parseEventLogs({ abi: factoryAbi, eventName: "ProxyDeployed", logs: (await wait(hash)).logs });
  state.resolver = log.args.proxyAddress;
  save();
  console.log("resolver", state.resolver);
}

if (!state.name) {
  let label;
  for (const l of LABELS) if (await getAvailable(pub, { name: `${l}.eth` })) { label = l; break; }
  if (!label) throw new Error(`none available: ${LABELS}`);
  const duration = 31536000;
  const usdc = addr("usdc");
  const registrar = addr("ensEthRegistrar");
  const { base, premium } = await getRegisterPrice(pub, { label, duration: BigInt(duration), paymentToken: usdc });
  await wait(await wallet.writeContract({ address: usdc, abi: parseAbi(["function mint(address to, uint256 amount)"]), functionName: "mint", args: [account.address, (base + premium) * 2n] }));
  await wait(await wallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "approve", args: [registrar, base + premium] }));
  const params = { label, owner: account.address, duration, secret: randomSecret(), resolverAddress: state.resolver };
  await wait(await commitName(wallet, params));
  console.log("committed", label, "- waiting 70s");
  await new Promise((r) => setTimeout(r, 70_000));
  const hash = await registerName(wallet, params);
  await wait(hash);
  state.name = `${label}.eth`;
  state.registerTx = hash;
  save();
  console.log("registered", state.name, hash);
}
