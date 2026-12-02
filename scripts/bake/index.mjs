// Bake all site data into public/data/. Usage: npm run bake [-- zones roads buildings]
import { bakeZones } from "./zones.mjs";
import { bakeRoadsAndPlatforms } from "./roads.mjs";
import { bakeBuildings } from "./buildings.mjs";

const steps = { zones: bakeZones, roads: bakeRoadsAndPlatforms, buildings: bakeBuildings };
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(steps);
let failed = 0;
for (const name of wanted) {
  if (!steps[name]) { console.error(`unknown step ${name}; choose from ${Object.keys(steps).join(", ")}`); process.exit(2); }
  console.log(`\n== ${name} ==`);
  try { await steps[name](); } catch (e) { failed++; console.error(`${name} FAILED: ${e.stack || e.message}`); }
}
if (failed) { console.error(`\n${failed} step(s) failed; existing files in public/data/ were left as they were.`); process.exit(1); }
