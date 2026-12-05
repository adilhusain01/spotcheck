// x402 on Hedera: a resource server for the paid routes and a paying fetch for agents.
import { HTTPFacilitatorClient } from "@x402/core/server";
import { x402ResourceServer } from "@x402/express";
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme as ClientScheme } from "@x402/hedera/exact/client";
import { ExactHederaScheme as ServerScheme } from "@x402/hedera/exact/server";
import { PrivateKey } from "@hiero-ledger/sdk";
import { config } from "./config.mjs";

export function createResourceServer() {
  const facilitator = new HTTPFacilitatorClient({ url: config.facilitatorUrl });
  return new x402ResourceServer(facilitator).register(config.network, new ServerScheme());
}

// A price in tinybars of HBAR, the asset Hedera's x402 scheme calls 0.0.0.
export const hbar = (tinybars) => ({ amount: tinybars.toString(), asset: "0.0.0" });

// maxTinybars caps every single payment this agent will sign: its spending guardrail.
export function payingFetch(accountId, rawKey, maxTinybars = 10_000_000n) {
  const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(rawKey), {
    network: config.network,
  });
  return wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: config.network, client: new ClientScheme(signer) }],
    spendControls: {
      allowedAssets: [{ network: config.network, asset: "0.0.0", maxAmountPerPayment: maxTinybars.toString() }],
    },
  });
}
