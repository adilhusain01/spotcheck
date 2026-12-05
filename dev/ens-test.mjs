import { writeRecords, readText, PARENT } from "../src/ens.mjs";
const t = Date.now();
const h = await writeRecords(`probe.${PARENT}`, { "spotcheck.status": "probe" });
console.log("wrote", h, Date.now() - t, "ms");
console.log("read:", await readText(`probe.${PARENT}`, "spotcheck.status"));
