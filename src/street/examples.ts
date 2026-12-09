import type { Notable } from '../shared/world.ts';
import { cellAt } from '../shared/grid.ts';
import { createCulture } from '../shared/names.ts';
import { Rng } from '../shared/rng.ts';
import {
  type CellLayers,
  type HistoryClient,
  type HistoryStatus,
  type HistoryUpdate,
  type PlaceContext,
  type SettlementKind,
  TECHNIQUES,
  type WorldSnapshot,
} from '../shared/world.ts';

export const examples = [
  { title: 'Forest camp', name: 'Oren', year: -7999, cell: cellAt(2.3, 46.6), kind: 'camp', population: 94, end: -1 },
  { title: 'River village', name: 'Keshet', year: -2999, cell: cellAt(44.4, 32.5), kind: 'village', population: 366, end: 9 },
  { title: 'Walled town', name: 'Tavora', year: 1, cell: cellAt(12.5, 41.9), kind: 'town', population: 1480, end: 18 },
  { title: 'Sailing port', name: 'Velas', year: 1500, cell: cellAt(-9.14, 38.7), kind: 'town', population: 2000, end: 26 },
  { title: 'Industrial city', name: 'Dunmar', year: 1880, cell: cellAt(-2.2, 53.5), kind: 'city', population: 46000, end: 32 },
  { title: 'Modern city', name: 'Iseta', year: 2026, cell: cellAt(139.7, 35.6), kind: 'metropolis', population: 1660000, end: 48 },
] as const;

const scholar = (year: number): Notable => ({
  id: 43,
  name: 'Taren Olen',
  female: false,
  role: 'scholar',
  born: -39,
  died: year >= 36.4 ? 36.4 : -1,
  cell: examples[2].cell,
  polity: 1,
  deed: 'Teaching geometry in the courtyard',
});

export function examplePlace(index: number, year = examples[index].year + .39, cell: number = examples[index].cell, seed = 'hearth-street'): PlaceContext {
  const x = examples[index], modern = index === 5, industrial = index >= 4, port = index === 3 || modern;
  const culture = createCulture(new Rng(seed + ':culture:' + index), index + 1, 40 + index * 39, -9999);
  return {
    seed,
    cell,
    year,
    population: x.population,
    settlement: {
      id: index + 1,
      name: x.name,
      cell,
      population: x.population,
      kind: x.kind as SettlementKind,
      polity: index > 1 ? 1 : 0,
      founded: x.year - 100,
      capital: index === 2,
      port,
      walled: index === 2,
      ruined: false,
    },
    nearestCity: null,
    culture,
    polity: index < 2 ? null : {
      id: 1,
      name: ['', '', 'The Tavor League', 'Marivan', 'Dunmar Union', 'Sotai Federation'][index],
      hue: 188,
      government: modern ? 'federation' : index === 2 ? 'city-state' : 'kingdom',
      capital: cell,
      ruler: 'Munora',
      founded: x.year - 140,
      population: x.population * 6,
      areaKm2: 2400,
      overlord: 0,
      atWarWith: [],
    },
    faith: {
      id: index + 1,
      name: ['The Old Grove', 'The River Mothers', 'The Seven Lamps', 'The Tideward Faith', 'The Open Book', 'The Sun Court'][index],
      kind: (['ancestral', 'ancestral', 'temple', 'prophetic', 'philosophical', 'secular'] as const)[index],
      hue: 114,
      founded: x.year - 300,
      founder: '',
      deity: '',
      followers: x.population,
    },
    techniques: TECHNIQUES.slice(0, x.end + 1),
    economy: {
      incomePerHead: [400, 520, 1100, 1800, 3900, 37000][index],
      farmShare: [.85, .61, .41, .13, .09, .015][index],
      industryShare: [.11, .34, .29, .26, .61, .18][index],
      serviceShare: [.04, .05, .30, .61, .30, .805][index],
    },
    health: {
      lifeExpectancy: [25, 28, 30, 33, 42, 79][index],
      childMortality: modern ? .005 : industrial ? .17 : .38,
      birthsPerWoman: modern ? 1.9 : 5.1,
      literacy: [0, 0, .12, .27, .68, .99][index],
    },
    land: { farmed: [0, .54, .39, .27, .21, .08][index], forest: [.84, .12, .27, .35, .28, .18][index], urban: [.001, .03, .24, .46, .69, .95][index] },
    transport: { road: index >= 2, rail: industrial, port, airport: modern },
    has: { electricity: modern ? .996 : index === 4 ? .13 : 0, car: modern ? .65 : 0, phone: modern ? .98 : 0, internet: modern ? .94 : 0 },
    strife: { war: false, famine: false, plague: false },
    grows: index === 0 ? [] : modern ? ['rice', 'millet'] : ['wheat', 'millet'],
    keeps: index === 0 ? [] : modern ? ['chicken', 'cattle'] : ['sheep', 'cattle'],
    notables: index === 2 && cell === examples[2].cell && year >= -39 && year < 36.4 ? [scholar(year)] : [],
  };
}

/** A paused client for the independent street workbench. Its only clock change is an explicit skip. */
export function exampleHistory(index: number, seed = 'hearth-street'): HistoryClient & { notable: (id: number) => Promise<Notable | null> } {
  const status: HistoryStatus = { year: examples[index].year + .39, pace: 'paused', finished: false };
  const listeners = new Set<(update: HistoryUpdate) => void>();
  const layers: CellLayers = {
    population: new Float32Array(),
    polity: new Uint16Array(),
    culture: new Uint16Array(),
    faith: new Uint16Array(),
    farmed: new Uint8Array(),
    forest: new Uint8Array(),
    urban: new Uint8Array(),
    light: new Uint8Array(),
    wealth: new Uint8Array(),
    strife: new Uint8Array(),
  };
  const snapshot: WorldSnapshot = {
    year: status.year,
    cells: layers,
    polities: [],
    cities: [],
    cultures: [],
    faiths: [],
    routes: [],
    stats: {
      population: examples[index].population,
      urbanShare: 0,
      lifeExpectancy: 30,
      literacy: 0,
      incomePerHead: 0,
      states: 0,
      largestStateKm2: 0,
      farmingOrigins: 0,
      internetShare: 0,
      warming: 0,
    },
  };
  return {
    seed,
    status,
    snapshot,
    events: [],
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    setPace(pace) {
      status.pace = pace;
    },
    async notable(id) {
      return index === 2 && id === 43 ? scholar(status.year) : null;
    },
    async advanceTo(year) {
      if (year < status.year) throw new Error('History can only advance.');
      status.year = year;
      snapshot.year = year;
      for (const f of listeners) f({ status, snapshot });
    },
    async act() {
      return { ok: false as const, reason: 'These examples are not a world to change.' };
    },
    async preview() {
      return { reason: 'These examples are not a world to change.', where: '', people: 0, states: [], notes: [] };
    },
    async teachable() {
      return [];
    },
    async place(cell) {
      const p = examplePlace(index, status.year, cell, seed);
      if (cell !== examples[index].cell) {
        p.settlement = null;
        p.population = Math.min(210, p.population);
        p.notables = [];
      }
      return p;
    },
    async somewhere() {
      return examples[index].cell;
    },
    async save() {
      return new TextEncoder().encode(JSON.stringify(status));
    },
    async fingerprint() {
      return { year: status.year, hash: 0 };
    },
    checkpoints() {
      return () => {};
    },
    dispose() {
      listeners.clear();
    },
  };
}
