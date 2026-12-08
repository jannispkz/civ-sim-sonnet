/** Prints what the derived geography looks like: bun scripts/history-geo.ts */
import { readEarth } from '../src/earth/node.ts';
import { EdgeKind, geoOf } from '../src/history/geo.ts';

const earth = readEarth();
const t0 = performance.now();
const geo = geoOf(earth);
console.log(`built in ${(performance.now() - t0).toFixed(0)} ms`);
const sizes = Array.from({ length: geo.P }, (_, p) => geo.provStart[p + 1] - geo.provStart[p]).sort((a, b) => a - b);
console.log(`cells ${geo.n}, provinces ${geo.P}, median size ${sizes[geo.P >> 1]}, largest ${sizes[geo.P - 1]}, single cell ${sizes.filter((s) => s === 1).length}`);
const kinds = [0, 0, 0, 0, 0];
for (let e = 0; e < geo.E; e++) kinds[geo.edgeKind[e]]++;
console.log(`links ${geo.E / 2}: land ${kinds[EdgeKind.Land] / 2}, river ${kinds[EdgeKind.River] / 2}, coast ${kinds[EdgeKind.Coast] / 2}, sail ${kinds[EdgeKind.Sail] / 2}, ocean ${kinds[EdgeKind.Ocean] / 2}`);
console.log(`invention groups ${geo.groups}, sea course points ${geo.seaPath.length / 2}`);
let forage = 0;
for (let l = 0; l < geo.n; l++) forage += geo.forage[l];
console.log(`forager capacity ${(forage / 1e6).toFixed(2)} million`);
const peopled = Array.from({ length: geo.P }, (_, p) => p).filter((p) => geo.pPeopled[p]).length;
console.log(`peopled provinces ${peopled}, with wild crops ${Array.from(geo.pWildCrops).filter((x) => x).length}, coal ${Array.from(geo.pRes).filter((x) => x & 64).length}`);
let longest = 0;
for (let e = 0; e < geo.E; e++) if (geo.edgeKind[e] === EdgeKind.Ocean && geo.edgeKm[e] > longest) longest = geo.edgeKm[e];
console.log(`longest ocean link ${longest.toFixed(0)} km`);
for (let e = 0; e < geo.E; e++) {
  const to = geo.edgeTo[e];
  if (geo.edgeKind[e] !== EdgeKind.Ocean || geo.edgePath[e] < 0) continue;
  let from = 0;
  while (geo.edgeStart[from + 1] <= e) from++;
  console.log(`  ocean ${geo.pLon[from].toFixed(0)},${geo.pLat[from].toFixed(0)} to ${geo.pLon[to].toFixed(0)},${geo.pLat[to].toFixed(0)}  ${geo.edgeKm[e].toFixed(0)} km`);
}
