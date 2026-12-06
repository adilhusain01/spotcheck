// Makes the fleet real cameras only: phones people opt in with, plus public live cameras whose publishers release them
// for reuse (Transport for London JamCams, Hong Kong Transport Department, US National Park Service). The public cameras
// reuse the Hedera accounts and bonds of the retired demo cameras. Re-runnable: ENS is written only for new cameras.
// Each public camera gets ENS records, a preview still taken from its feed, and its place in spotcheck.cameras.
import crypto from "node:crypto";
import fs from "node:fs";
import { config } from "../src/config.mjs";
import { PARENT, writeRecords } from "../src/ens.mjs";
import { capturePreview, localCameras, saveLocalCameras } from "../src/cameras.mjs";
import { questionsOf } from "../src/verticals.mjs";

import { readText } from "../src/ens.mjs";

const PRICE = 2_000_000;
const TFL = "https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk";
const HKTD = "https://tdcctv.data.one.gov.hk";
const PUB = {
  tfl: "Transport for London JamCams (Powered by TfL Open Data)",
  hk: "Hong Kong Transport Department traffic snapshots (DATA.GOV.HK)",
  nps: "US National Park Service webcam (public domain)",
};
const PUBLIC = [
  { label: "london-piccadilly-1", role: "cam-ev-1", place: "Piccadilly Circus, London", geo: "51.5096,-0.13484", pub: "tfl", source: `${TFL}/00001.07450.jpg` },
  { label: "london-towerbridge-1", role: "cam-ev-2", place: "Tower Bridge approach, London", geo: "51.509,-0.07368", pub: "tfl", source: `${TFL}/00001.03500.jpg` },
  { label: "london-westminster-1", role: "cam-site-1", place: "Westminster Bridge, London", geo: "51.5009,-0.11762", pub: "tfl", source: `${TFL}/00001.04502.jpg` },
  { label: "london-oxfordst-1", role: "cam-liar", place: "Oxford Street at Orchard Street, London", geo: "51.514,-0.15409", pub: "tfl", source: `${TFL}/00001.08858.jpg` },
  { label: "hk-central-1", role: "cam-ev-1", place: "Connaught Road Central near Exchange Square, Hong Kong", geo: "22.2859674,114.1557495", pub: "hk", source: `${HKTD}/H106F.JPG` },
  { label: "hk-queensroad-1", role: "cam-ev-2", place: "Queen's Road Central near Garden Road, Hong Kong", geo: "22.27982723,114.1616694", pub: "hk", source: `${HKTD}/H109F.JPG` },
  { label: "hk-harbourtunnel-1", role: "cam-site-1", place: "Cross Harbour Tunnel, Hong Kong side", geo: "22.28128179,114.1819201", pub: "hk", source: `${HKTD}/H207F.JPG` },
  { label: "hk-kowloon-1", role: "cam-liar", place: "Cross Harbour Tunnel, Kowloon side, Hong Kong", geo: "22.30349,114.18073", pub: "hk", source: `${HKTD}/K107F.JPG` },
  { label: "yellowstone-north-1", role: "cam-ev-1", place: "Yellowstone North Entrance road, Gardiner, Montana", geo: "45.0294,-110.7086", pub: "nps", source: "https://www.nps.gov/webcams-yell/mammoth_arch.jpg" },
];
const RETIRED = ["ev-cp-1", "chai-janpath-1", "ev-cyberhub-1", "site-faridabad-1"];
const PHONES = ["phone-1", "phone-2"];

const local = localCameras();
for (const cam of PUBLIC) {
  const old = Object.values(local).find((c) => c.role === cam.role) ?? {};
  local[cam.label] = {
    role: cam.role, pair: local[cam.label]?.pair ?? crypto.randomBytes(4).toString("hex"), price: PRICE, liar: false, frames: false,
    source: cam.source, bond: old.bond, bondTx: old.bondTx, public: PUB[cam.pub],
  };
}
for (const label of RETIRED) delete local[label];
saveLocalCameras(local);
for (const label of RETIRED) fs.rmSync(new URL(`../data/previews/${label}.jpg`, import.meta.url), { force: true });

const listed = ((await readText(PARENT, "spotcheck.cameras")) ?? "").split(",").map((x) => x.trim());
for (const cam of PUBLIC.filter((c) => !listed.includes(c.label))) {
  const acct = config.accounts[cam.role];
  const context = [
    `# ${cam.place}`,
    `A public live camera from ${PUB[cam.pub]}, run as a Spotcheck camera agent.`,
    `It answers questions about this place from the feed's latest frame (it refreshes every few minutes; each answer carries the frame's time), signs each answer and logs it to Hedera topic ${config.topicId}. It never identifies people.`,
    `Questions: ${Object.entries(questionsOf("road")).map(([id, q]) => `${id} (${q.label})`).join("; ")}.`,
    `Price: ${PRICE / 1e8} HBAR per answer over x402 on hedera:testnet, paid to ${acct.accountId}.`,
  ].join("\n");
  const tx = await writeRecords(`${cam.label}.${PARENT}`, {
    "agent-context": context,
    "agent-endpoint[web]": `${config.publicUrl}/cam/${cam.label}/answer`,
    "spotcheck.vertical": "road", "spotcheck.place": cam.place, "spotcheck.geo": cam.geo, "spotcheck.price": PRICE,
    "spotcheck.hedera": acct.accountId, "spotcheck.status": "active", "spotcheck.frames": "no",
  }, `0x${acct.evm.replace(/^0x/, "")}`);
  console.log(cam.label, acct.accountId, tx);
  await capturePreview(cam.label, { force: true }).then(() => console.log("  preview ok")).catch((e) => console.log("  preview failed", e.message));
}

const fleet = [...PHONES, ...PUBLIC.map((c) => c.label)];
console.log(PARENT, await writeRecords(PARENT, { "spotcheck.cameras": fleet.join(","), "spotcheck.pruned": "" }));
await new Promise((r) => setTimeout(r, 8000)); // let the preview records land
process.exit(0);
