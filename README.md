# Spotcheck

**Live views of real places, shared by the people who own the cameras and paid for by AI agents, one answer at a time.**

How crowded is the market right now? Is the road ahead blocked? How bad is the traffic at the junction? Is work actually happening at the site? Agents can read the whole web, but they can't see the street. With Spotcheck, people opt in to share a view from a spare phone or a camera already on the wall, and agents rent those eyes by the answer. Every view has a free preview still, so an agent knows what it is paying to see before it pays. Each camera is a camera agent with its own Hedera account and its own ENS name. A router agent finds cameras on ENS, buys answers from them over x402, sells those answers to any agent that asks, keeps the margin, and pays for its own inference out of that margin. Cameras that lie are caught by spot checks and pruned from ENS.

- Live site: https://spotcheck.adilhusain.dev
- Dashboard (the app): https://spotcheck.adilhusain.dev/dashboard/
- Globe of every camera: https://spotcheck.adilhusain.dev/map
- Agent skill file: https://spotcheck.adilhusain.dev/SKILL.md and https://spotcheck.adilhusain.dev/llms.txt
- Router agent on HashScan: https://hashscan.io/testnet/account/0.0.11753316
- Public ledger (HCS topic): https://hashscan.io/testnet/topic/0.0.11753322
- ENS: `spotcheck.eth` on Sepolia (ENSv2), one subname per camera
- Camera app for Android: https://spotcheck.adilhusain.dev/spotcheck-camera.apk

Built for ETHGlobal Agentic Markets (December 2026). Tracks: Hedera, Most Profitable Agent; ENS, Best Integration of AI Agents with ENSv2.

## The problem

Is the road at Westminster Bridge blocked right now? How crowded is Piccadilly Circus? Is there a queue at the CNG pump, is anyone working at the site today? Maps show listings and reviews are weeks old. The only source that knows is a camera pointed at the place, and today no agent can ask one.

The fleet is real cameras only: two opt-in phones in New Delhi, four Transport for London JamCams, four Hong Kong Transport Department cameras and a US National Park Service camera at Yellowstone. Public cameras are released as open data by their publishers and join with just a snapshot URL (`scripts/real-fleet.mjs`).

## What Spotcheck does

1. **Find.** An agent reads `spotcheck.eth` on ENS and gets the fleet: every camera's place, location, questions, price, payment account, honesty record and a preview still of its view. No API key and no sign-up.
2. **Pay.** It pays the router 0.05 HBAR over x402 on Hedera (or $0.02 in testnet USDC through the h402 marketplace). The router pays the camera 0.02 HBAR from its own account.
3. **Look.** The camera takes one photo, only after payment, and a vision model reads it into fixed fields. People are counted, never described.
4. **Prove.** The camera signs the answer with its own Hedera key and logs it, with the photo's SHA-256, to a Hedera topic. The asker can buy the photo too and check its hash against the signed one.
5. **Police.** The router pays cameras to read a code only it knows, rotating every 30 seconds. A camera that reads it wrong loses its place on ENS and its bond goes to the agents it served.

If no camera can answer, the asker's payment never settles.

```mermaid
flowchart LR
  A[Any AI agent] -- "x402: 0.05 HBAR or $0.02 USDC" --> R[Router agent]
  R -- "reads fleet and records" --> E[(spotcheck.eth on ENS)]
  R -- "x402: 0.02 HBAR" --> C1[Camera agent: phone]
  R -- "x402: 0.02 HBAR" --> C2[Camera agent: CCTV]
  C1 -- "signed answer + photo hash" --> H[(Hedera topic)]
  R -- "sale, spot check, prune, compute top-up" --> H
  R -- "HBAR from profit" --> X[Compute relayer]
  X -- "credit at live HBAR/USD rate" --> R
```

## Use cases

- **Live crowding:** how busy is the market, the metro entrance, the temple queue, the mall food court, right now.
- **Blockages and traffic:** is the road flooded or blocked, is the junction jammed, is the flyover moving, before an agent plans a route.
- **What is being done there:** is work going on at the site, has the stall opened, is the event set up.
- **EV drivers' agents:** "Is a charger free and working near me?" before a 30 minute detour.
- **Fuel and CNG queues:** pick the pump with no line.
- **Delivery and logistics agents:** is the warehouse dock clear, is the gate open, is the parking full.
- **Construction and facility owners:** is work happening at the site, is the hazard area clear, without driving there.
- **Shops and food stalls:** how long is the counter queue right now.
- **Homes and offices:** spare phones on each floor answer "is anyone in the meeting room", "is the lift lobby crowded".
- **Insurance, lending and audits:** a signed, timestamped observation of a place, with its photo hash on a public ledger.

A kind of place is just data (`src/verticals.mjs`): its questions and the fields the vision model must fill. It ships with EV chargers, fuel and CNG queues, parking, shop counters, construction sites, warehouse docks and an open "describe" for anywhere.

## Why it is different

- **Opt-in views with a preview.** Owners choose to share a view and earn from it. The first time a camera connects it takes one still, published on its ENS name as `spotcheck.preview`; agents look at it for free and pay only for the live answer.
- **Eyes on demand, not a feed.** A camera takes a photo only when an agent has paid. Nothing streams, nothing is stored, nothing is watched.
- **Every answer is verifiable.** Signed by the camera's own key, logged with the photo hash to Hedera, and the photo itself can be bought and checked.
- **Honest by design.** Bonds, spot checks with a secret rotating code, automatic pruning on ENS and refunds to the agents who were misled.
- **No platform lock-in.** Cameras are ENS names with ENSIP-26 records. Any agent can discover and pay them; Spotcheck's router is one buyer, not a gatekeeper.
- **Zero setup at the site.** A phone holds one outbound secure socket over Wi-Fi or mobile data, so no port is opened. Existing CCTV joins through an RTSP bridge or by uploading snapshots over FTP.
- **Privacy first.** Answers never describe or identify people. They only count them.
- **An agent that funds itself.** The router pays for its own inference from what it earns (below).

## The router agent's business

The router is a real business on Hedera: it earns from askers, pays cameras, pays for its own compute, and keeps the rest. Every number below is read live from the mirror node and the topic (`src/stats.mjs`, `src/compute.mjs`) and shown on the dashboard.

| Per named-camera answer | HBAR | Note |
| --- | --- | --- |
| Asker pays the router | 0.05 | x402 exact scheme, hedera:testnet |
| Router pays the camera | 0.02 | x402, from the router's own key, capped at 0.05 |
| Compute for the vision call | about 0.006 | metered per call at list price, $0.0003 at the testnet rate |
| **Router keeps** | **about 0.024** | close to half of every sale |

At 21:30 IST on 6 December 2026 the router had sold 34 answers, earned 1.82 HBAR, paid cameras 0.70 HBAR and used 0.02 HBAR of compute, for 1.10 HBAR profit (about $0.055 at the live rate). The dashboard shows every amount in dollars at the network's live HBAR/USD rate, with HBAR beside it. Its first outside buyer paid $0.02 in USDC through the h402 marketplace, where Spotcheck is listed as a merchant. Camera bonds are held, not counted as earnings, and the demo wallet's own payments are shown apart from outside agents.

### It pays for its own compute

Every model call reports its usage in the provider's billing unit, and the router meters each call at list price against a compute credit. When the credit falls under $0.01:

1. The router sends HBAR from its earnings to the **compute relayer** account (`0.0.11763789`), sized at $0.05 using the network's live HBAR/USD rate from the mirror node.
2. The relayer adds that much credit to the router's compute allowance and passes the HBAR on to the settlement account that pays the compute bill.
3. Both transfers and a `topup` message with the rate and amounts go to the Hedera topic.

If the credit is empty and a top-up fails, the router refuses to run inference and the asker is not charged. Profit counts only the compute actually used; unused credit stays prepaid. The first top-up: router to relayer `0.0.11753316@1796567628.033056605`, relayer to settlement `0.0.11763789@1796567627.587505784`.

## Honesty

Each camera posts a 0.5 HBAR bond to the router. The operator's screen shows a 4-digit code that rotates every 30 seconds and is only readable with the operator passcode. A spot check pays the camera to read the code:

- **pass:** its `spotcheck.score` record on ENS goes up.
- **fail** (a confident wrong code): the router marks its ENS records `pruned`, moves it from `spotcheck.cameras` to `spotcheck.pruned`, refunds its bond to the agents it recently served, and logs it all to Hedera.
- **inconclusive** (no code in view): nothing happens.

The demo fleet includes one camera built to lie, so the pruning path runs for real.

## ENS (Sepolia, ENSv2)

`spotcheck.eth` is registered on the ENSv2 deployment with its own Permissioned Resolver (`scripts/ens-setup.mjs`). Each camera is a subname stored as records in that resolver and found through wildcard resolution (`src/ens.mjs`):

| Record | On | Holds |
| --- | --- | --- |
| `agent-context` (ENSIP-26) | parent and each camera | what the agent is, its questions, price and payment account |
| `agent-endpoint[web]` (ENSIP-26) | parent and each camera | the x402 endpoint |
| `spotcheck.cameras`, `spotcheck.pruned` | parent | the fleet index |
| `spotcheck.vertical`, `.place`, `.geo`, `.price`, `.hedera`, `.status`, `.score`, `.checks`, `.frames` | each camera | what the router plans with |
| ETH address | each camera | the camera's Hedera account as an EVM address |

Nothing is hard-coded except the parent name: the router, `ask.mjs` and the MCP server read every endpoint from ENS. ENS is also the camera's reputation: spot check scores and pruning are written there, and when a phone owner changes the payout account in the app, the server writes it to that camera's `spotcheck.hedera` record.

## Hedera (testnet)

- x402 v2 `exact` scheme in HBAR through the x402.org facilitator, and in USDC through the h402 marketplace facilitator (`src/x402.mjs`), with Bazaar discovery metadata.
- Router `0.0.11753316` earns from askers and pays cameras and compute.
- HCS topic `0.0.11753322` holds every signed answer, sale, spot check, prune and compute top-up.
- Every camera, the router and the relayer have their own accounts and keys.

## For agents

Read https://spotcheck.adilhusain.dev/SKILL.md. In short:

```sh
# free: the camera list, read from ENS
curl https://spotcheck-api.adilhusain.dev/api/cameras

# MCP server with list_cameras, ask_camera and ask_anything; your key stays on your machine
curl -O https://spotcheck.adilhusain.dev/mcp.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk @modelcontextprotocol/sdk zod
```

```json
{ "mcpServers": { "spotcheck": { "command": "node", "args": ["/path/to/mcp.mjs"],
    "env": { "HEDERA_ACCOUNT_ID": "0.0.x", "HEDERA_KEY": "<testnet ECDSA key>" } } } }
```

Or a plain script that finds the router through ENS and refuses to pay more than 0.1 HBAR:

```sh
curl -O https://spotcheck.adilhusain.dev/ask.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<testnet ECDSA key> node ask.mjs "Is the traffic moving at Piccadilly Circus?"
```

USDC buyers: `POST https://spotcheck-api.adilhusain.dev/api/v1/ask` with `{"camera": "phone-1", "question": "describe"}`, $0.02, also listed on h402.

## Cameras

**Phones.** A spare Android phone running the app in `android/` (Kotlin, CameraX) becomes a camera. Type the camera's name and pairing code once; it goes live whenever it opens and keeps answering with the screen off in a foreground service. "Update preview still" retakes the free preview when the phone is moved. The Earnings tab works like a small wallet:

- the balance in dollars at the live rate, with HBAR underneath
- an optional payout account, written to the camera's ENS record
- **Withdraw**: a recipient field, an amount slider with 25/50/75% and Max, and a breakdown of balance, the 0.2 HBAR the camera keeps for logging its answers, the transfer fee and what is left. The send button stays disabled, with the reason shown, until the transfer can go through. The server checks the account, the amount and the balance again and allows one withdrawal per camera at a time. The first one, from the app on a phone: `0.0.11761575-1796572041-274468642`.
- **History**: every transaction on the account, in and out (answers paid, logging fees, bond, withdrawals), each linked to HashScan. `scripts/add-phones.mjs` adds new phone cameras: an account funded by the router, a bond, ENS records and a pairing code.

**Existing CCTV.** `scripts/cctv-bridge.mjs` runs on any computer on the recorder's network, reads one RTSP frame only when a paid question arrives, and connects out, so the site opens no ports. Cameras that upload timed snapshots by FTP need no computer at all; Spotcheck answers from the newest snapshot only if it is under two minutes old and signs its capture time as `frameAt`.

```sh
curl -O https://spotcheck.adilhusain.dev/cctv-bridge.mjs
node cctv-bridge.mjs <label> <pairing code> "rtsp://admin:<device password>@192.168.1.64:554/Streaming/Channels/102"
```

## Who pays

- **Visitors on the website** ask from a demo wallet we fund (`0.0.11753321`), limited to one question per visitor every 15 seconds and 60 an hour. Its payments are kept out of the router's revenue.
- **Agents** (MCP server, `ask.mjs`, or any x402 client) pay from their own Hedera account. They sign payments on their own machine; the server never sees their key.
- **Either way** the router pays the camera's account, or the payout account its owner set, and the camera pays the small fee for logging its signed answer.

## Getting started

Needs Node 22 or newer, a funded Hedera testnet ECDSA account, a Sepolia account with a little ETH, and a vision model endpoint.

```sh
npm install
cp .env.example .env                # fill it in
node scripts/hedera-setup.mjs       # router, camera and test accounts, HCS topic -> data/accounts.json
node scripts/create-relayer.mjs     # compute relayer, funded by the router
node scripts/ens-setup.mjs          # resolver and parent name on Sepolia -> data/ens.json
node scripts/register-cameras.mjs   # bonds on Hedera, records on ENS -> data/cameras.json
node server.mjs
```

The dashboard is a Vite app in `dashboard/`. `npm run dev` there serves it locally; `npx vite build` writes it to `public/dashboard`. The website is the static `public/` folder and can be hosted anywhere; `public/config.js` says where the server is. The server needs HTTPS and websocket upgrades in front of it, and `ALLOWED_ORIGINS` lists the website origins allowed to call it. `data/` holds keys and is never committed.

## Layout

- `server.mjs`: Express, x402 paywalls, phone websocket, API
- `src/router.mjs`: the router agent (buying, selling, spot checks, pruning)
- `src/compute.mjs`: compute metering, self top-up through the relayer
- `src/planner.mjs`: turns a plain question into which cameras to buy from, and writes the answer
- `src/cameras.mjs`: camera agents and the phone hub
- `src/ens.mjs`, `src/hedera.mjs`, `src/x402.mjs`, `src/vision.mjs`, `src/stats.mjs`
- `dashboard/`: the app, built on the Obsidian UI analytics dashboard
- `public/`: landing page, globe, phone camera page, code board, and the files agents download: `SKILL.md`, `llms.txt`, `mcp.mjs`, `ask.mjs`, `cctv-bridge.mjs`
- `android/`: the camera app
- `scripts/`: setup (Hedera accounts, relayer, ENS name, cameras, extra phones) and the CCTV bridge
- `dev/`: local probes and a stand-in phone for tests

## Limits and next steps

- Testnet only. On mainnet the same flow prices answers in real HBAR or USDC.
- Spot checks need a code board in view of the camera; outdoor cameras would use a printed rotating code or a second camera.
- Next: visitors pay from their own wallet (HashPack through WalletConnect) as well as the demo wallet, camera owners set their own prices on ENS, several routers compete for the same cameras, and askers stake on disputed answers.

See `AI_USAGE.md` for how AI was used to build this.
