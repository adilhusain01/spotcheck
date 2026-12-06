// Puts a pruned demo camera back on the active list (for rehearsals).
import { PARENT, writeMany } from "../src/ens.mjs";
import { discoverCameras } from "../src/ens.mjs";
const label = process.argv[2];
const all = await discoverCameras();
const active = [...new Set([...all.filter((c) => c.status === "active").map((c) => c.label), label])];
const pruned = all.filter((c) => c.status !== "active" && c.label !== label).map((c) => c.label);
console.log(await writeMany({
  [`${label}.${PARENT}`]: { "spotcheck.status": "active", "agent-context": all.find((c) => c.label === label)?.context?.startsWith("Pruned") ? `# Demo camera ${label}\nA Spotcheck camera agent, reinstated for a rehearsal.` : all.find((c) => c.label === label).context },
  [PARENT]: { "spotcheck.cameras": active.join(","), "spotcheck.pruned": pruned.join(",") },
}));
