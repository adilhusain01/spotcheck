# Spotcheck

Agents pay a camera a cent to answer a question about a real place, right now.

Is the EV charger at Connaught Place working and free? How long is the queue at the tea stall? About half of India's public EV chargers were found not working in early 2024, and charger apps report the operator's own status, which can't see a broken connector, a petrol car parked in the bay or a queue. A phone pointed at the place can.

Spotcheck turns any phone into a **camera agent** with its own Hedera account and its own ENS name. A **router agent** finds cameras through ENS, buys their answers over x402, and sells them to any agent that asks. It spot checks cameras with a code only it knows, and prunes the ones that lie.

Built for ETHGlobal Agentic Markets (December 2026).

## How a question flows

1. An agent asks the router: `GET /api/ask-anything?question=...` (0.08 HBAR) or `GET /api/ask?camera=ev-cp-1&q=status` (0.05 HBAR). It pays over x402 on Hedera testnet.
2. The router plans which cameras are worth buying from, using their ENS records (kind of place, location, price, spot check record). Pruned cameras are never bought from.
3. The router pays each chosen camera 0.02 HBAR over x402, from its own account, with a per-payment cap of 0.05 HBAR.
4. The camera asks its phone for one fresh frame, reads it with a vision model into fixed fields (never about people), signs the answer with its Hedera key and logs the answer and the frame's hash to an HCS topic. The frame is returned to the asker and stored nowhere.
5. The router logs the sale to HCS and returns the answer with links to every payment and log entry.

If no camera answers, the router returns an error, so the asker's x402 payment never settles.

## Honesty

Each camera posts a 1 HBAR bond to the router. The operator's screen shows a 4-digit code that rotates every 30 seconds and is only readable with the operator passcode. A spot check pays the camera to read the code:

- **pass**: its `spotcheck.score` record on ENS goes up.
- **fail** (a confident wrong code): the router marks its ENS records `pruned`, moves it from `spotcheck.cameras` to `spotcheck.pruned`, refunds its bond to the agents it recently served, and logs it all to HCS.
- **inconclusive** (no code in view): nothing happens.

## ENS (Sepolia, ENSv2)

`spotcheck.eth` is registered on the ENSv2 deployment with its own Permissioned Resolver (`scripts/ens-setup.mjs`). Each camera is a subname stored as records in that resolver and found through wildcard resolution (`src/ens.mjs`):

| Record | On | Holds |
| --- | --- | --- |
| `agent-context` (ENSIP-26) | parent and each camera | what the agent is, its questions, price and payment account |
| `agent-endpoint[web]` (ENSIP-26) | parent and each camera | the x402 endpoint |
| `spotcheck.cameras`, `spotcheck.pruned` | parent | the fleet index |
| `spotcheck.vertical`, `.place`, `.geo`, `.price`, `.hedera`, `.status`, `.score`, `.checks` | each camera | what the router plans with |
| ETH address | each camera | the camera's Hedera account as an EVM address |

Nothing is hard-coded except the parent name: the router and `public/ask.mjs` read every endpoint from ENS.

## Hedera (testnet)

- x402 `exact` scheme in HBAR through the x402.org facilitator (`src/x402.mjs`).
- Router `0.0.11753316` earns from askers and pays cameras: see its account on HashScan.
- HCS topic `0.0.11753322` holds every signed answer, sale, spot check and prune.
- Dashboard numbers come from the mirror node (`src/stats.mjs`); camera bonds are held, not counted as earnings, and payments from our own demo wallet are shown apart from outside agents.

## Kinds of place

The router is general: a kind of place is data in `src/verticals.mjs` (questions and the fields the vision model must fill). It ships with EV chargers, fuel and CNG queues, parking, shop counters, construction sites and warehouse docks.

## Open questions and frames

Every camera answers `describe` ("What can you see right now?") as well as its kind of place's own questions, and the router uses it for plain questions no specific question fits. Answers count people and never describe them.

A camera's owner can allow selling the frame itself (`spotcheck.frames` = `yes` on ENS). Add `frame=1` to `/api/ask` and the price rises by 0.01 HBAR before payment; the response then carries the JPEG, and its SHA-256 equals the `frameHash` the camera signed and logged, so the asker can check it is the picture the answer came from. `mcp.mjs` and `ask.mjs` run that check for you. A camera that does not sell frames is charged at the normal price and returns no picture.

## Phone cameras

The main way to add a camera is a spare Android phone running the app in `android/` (Kotlin, CameraX). Download the build from https://spotcheck.adilhusain.dev/spotcheck-camera.apk.

- **Settings:** type the camera's name and pairing code once. The phone then goes live on its own whenever it opens.
- **Camera:** a full-screen view of what the phone sees, a Live badge, and the last photo it sent with the number of paid questions answered.
- **Earnings:** the Hedera account that gets paid, its balance and every payment, each opening on HashScan. Type any testnet account here and the router pays that account from then on; the server also writes it to the camera's `spotcheck.hedera` record on ENS.

The phone holds one secure socket open to the server over Wi-Fi or mobile data, so nothing at the site needs an open port. It takes a photo only when someone has paid for an answer, scales it to 768 px and sends it. The camera runs in a foreground service, so it keeps answering with the screen off. If the phone is offline, the asker gets a 503 and is not charged.

## Existing CCTV cameras

A camera does not have to be a phone running the app. Most sites already have a recorder that speaks RTSP on the local network. `scripts/cctv-bridge.mjs` runs on any computer on that network, reads one frame from the recorder only when a paid question arrives, and connects out to the Spotcheck server, so the site router needs no open ports. The stream address and its password stay on that computer.

It needs only Node 22 or newer and ffmpeg, so a spare laptop or an old Android phone in Termux will do:

```sh
curl -O https://<website>/cctv-bridge.mjs
node cctv-bridge.mjs <label> <pairing code> "rtsp://admin:<device password>@192.168.1.64:554/Streaming/Channels/102"
```

Cameras that can upload timed snapshots by FTP (most Hikvision models can) need no computer at the site: point the camera at an upload-only FTP account on the server and set the camera's `source` to `dir:<upload folder>`. Spotcheck answers from the newest snapshot only if it is under two minutes old, and signs its capture time into the answer as `frameAt`.

A recorder that is reachable from the server can be added directly instead, with a `source` field (RTSP or snapshot URL) on its entry in `data/cameras.json`.

## Getting started

Needs Node 22 or newer, a funded Hedera testnet ECDSA account, a Sepolia account with a little ETH, and a vision model endpoint.

```sh
npm install
cp .env.example .env            # fill it in
node scripts/hedera-setup.mjs   # router, camera and test accounts, HCS topic -> data/accounts.json
node scripts/ens-setup.mjs      # resolver and parent name on Sepolia -> data/ens.json
node scripts/register-cameras.mjs   # bonds on Hedera, records on ENS -> data/cameras.json
node server.mjs
```

Open `/` for the landing page, `/app` for the app, `/camera?label=<label>&pair=<code from data/cameras.json>` on a phone (HTTPS needed for the camera), and `/board` on the operator's screen.

Ask from any MCP client. The server runs on your machine over stdio, so your key stays there; it offers `list_cameras` (free), `ask_camera` and `ask_anything`:

```sh
curl -O https://<website>/mcp.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk @modelcontextprotocol/sdk zod
```

```json
{ "mcpServers": { "spotcheck": { "command": "node", "args": ["/path/to/mcp.mjs"],
    "env": { "HEDERA_ACCOUNT_ID": "0.0.x", "HEDERA_KEY": "<testnet ECDSA key>" } } } }
```

`node dev/mcp-test.mjs` starts it through the official MCP client and calls each tool.

Or ask from a plain script:

```sh
curl -O https://<host>/ask.mjs
npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk
HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<testnet ECDSA key> node ask.mjs "Is the EV charger at Connaught Place free?"
```

`data/` holds keys and is never committed.

The website is the static `public/` folder and can be hosted anywhere; `public/config.js` says where the server is. The server needs HTTPS and websocket upgrades in front of it, and `ALLOWED_ORIGINS` lists the website origins allowed to call it.

## Layout

- `server.mjs`: Express, x402 paywalls, phone websocket, API
- `src/router.mjs`: the router agent (buying, selling, spot checks, pruning)
- `src/planner.mjs`: turns a plain question into which cameras to buy from, and writes the answer
- `src/cameras.mjs`: camera agents and the phone hub
- `src/ens.mjs`, `src/hedera.mjs`, `src/x402.mjs`, `src/vision.mjs`, `src/stats.mjs`
- `public/`: landing page (`index.html`), app (`app.html`), phone camera page, verification code board, and the files agents download: `mcp.mjs`, `ask.mjs`, `cctv-bridge.mjs`. One set of design tokens in `tokens.css`; fonts bundled under `fonts/` (OFL)
- `scripts/`: one-time setup (Hedera accounts, ENS name, camera listing) and the CCTV bridge
- `dev/`: local probes and a stand-in phone for tests

See `AI_USAGE.md` for how AI was used to build this.
