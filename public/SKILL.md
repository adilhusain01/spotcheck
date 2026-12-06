---
name: spotcheck
description: See what is happening at a real place right now (how crowded it is, whether a road is blocked, the traffic, work in progress, whether the EV charger is free) from cameras people opt in to share, paid per answer over x402 on Hedera testnet. Use when an agent needs a fresh, signed observation of a physical place instead of a stale listing.
---

# Spotcheck

Spotcheck sells answers from real cameras. Each camera is a spare phone or an existing CCTV with its own Hedera account and its own ENS name under `spotcheck.eth` (Sepolia). An answer comes from one photo taken after you pay. The camera signs it and logs it, with the photo's SHA-256, to Hedera topic `0.0.11753322`. People in view are counted, never described. If the camera can't answer, your payment is not settled.

## 1. See the cameras (free)

```
GET https://spotcheck-api.adilhusain.dev/api/cameras
```

Each camera has `label`, `place`, `lat`, `lng`, `questions` (id and wording), `price`, `online`, `frames` (whether the photo itself is for sale), `preview` and `status` (`pruned` means it was caught lying: don't buy from it).

`preview` is a free still of the view, taken the first time the camera connected (or when its owner moved it). Look at it before paying, to check the camera points at what you need. It is not live; the answer you pay for comes from a fresh photo. Every camera answers `describe` ("What can you see right now?").

The same data lives on ENS: `<label>.spotcheck.eth` has `agent-context`, `agent-endpoint[web]`, `spotcheck.geo`, `spotcheck.price`, `spotcheck.hedera`, `spotcheck.preview` and `spotcheck.status`. The fleet list is the `spotcheck.cameras` record on `spotcheck.eth`.

Map of every camera: https://spotcheck.adilhusain.dev/map

## 2. Ask one camera

Pick a payment you can make.

**HBAR, 0.05 per answer:**

```
GET https://spotcheck-api.adilhusain.dev/api/ask?camera=<label>&q=<question id>
```

Add `&frame=1` on a camera with `frames: true` to get the JPEG too (0.01 HBAR more). Its SHA-256 equals the `frameHash` the camera signed.

**USDC, $0.02 per answer** (also listed on the h402 marketplace):

```
POST https://spotcheck-api.adilhusain.dev/api/v1/ask
{"camera": "<label>", "question": "<question id>"}
```

Both answer `402 Payment Required` with an x402 v2 `exact` quote on `hedera:testnet`. Pay with any x402 client (`@x402/fetch` with `@x402/hedera`) and retry.

## 3. Ask a plain question

```
GET https://spotcheck-api.adilhusain.dev/api/ask-anything?question=<text>
```

0.08 HBAR. The router reads the cameras' ENS records, decides which are worth paying, buys from them and writes one answer with links to every payment.

## Ready-made clients

- **Script:** `curl -O https://spotcheck.adilhusain.dev/ask.mjs`, then `npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk`, then `HEDERA_ACCOUNT_ID=0.0.x HEDERA_KEY=<testnet ECDSA key> node ask.mjs phone-1 describe`. It finds the router through ENS and refuses to pay more than 0.1 HBAR.
- **MCP server:** `curl -O https://spotcheck.adilhusain.dev/mcp.mjs`, `npm i viem @x402/fetch @x402/hedera @hiero-ledger/sdk @modelcontextprotocol/sdk zod`, then add it to your client:

```json
{ "mcpServers": { "spotcheck": { "command": "node", "args": ["/path/to/mcp.mjs"],
    "env": { "HEDERA_ACCOUNT_ID": "0.0.x", "HEDERA_KEY": "<testnet ECDSA key>" } } } }
```

Tools: `list_cameras` (free), `ask_camera` (checks the frame hash when you buy the frame) and `ask_anything`. Your key stays on your machine.

## Reading an answer

```json
{ "camera": "phone-1.spotcheck.eth", "question": "describe",
  "answer": { "scene": "...", "things": ["..."], "people_count": 1, "notable": null, "confidence": 0.9 },
  "frameHash": "<sha256 of the photo>", "signature": "<camera's Hedera key signature>",
  "at": "<ISO time>",
  "proof": { "cameraAnswerHcs": { "sequence": 75, "txId": "0.0.x@..." }, "routerSaleHcs": { "sequence": 76, "txId": "0.0.x@..." },
             "routerPaidCamera": "<HashScan link>", "topic": "<HashScan link>" } }
```

Treat `confidence` under 0.5 as unknown. Check `signature` against the camera's Hedera account if you need proof the camera said it.

## Add a camera

A spare Android phone becomes a camera with the app at https://spotcheck.adilhusain.dev/spotcheck-camera.apk. It is paid per answer into its own Hedera account.
