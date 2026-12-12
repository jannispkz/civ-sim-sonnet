/** Markets, the goods that are traded through them, and the money they are paid in. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { EdgeKind } from '../src/history/geo.ts';
import { GOOD_DEFS, lodesOf, wantedBy } from '../src/history/goods.ts';
import { coinage, dismay, easeOf, partnersOf, slumpOf } from '../src/history/money.ts';
import { network } from '../src/history/network.ts';
import { fleets, touch } from '../src/history/polity.ts';
import { gatesOf, bitOf, shoresOf } from '../src/history/straits.ts';
import { T } from '../src/history/techs.ts';
import { reckon, tradeOf, type Reckoning } from '../src/history/trade.ts';
import type { Polity, World } from '../src/history/world.ts';
import { G, GOODS, GOOD_COUNT, STRAITS, type Good } from '../src/shared/goods.ts';
import { cellAt } from '../src/shared/grid.ts';

const earth = readEarth();

describe('the reach of markets', () => {
  test('every province passes on the pull of its market, and all its trade gets there', () => {
    const engine = createEngine(earth, 'hearth');
    const w = engine.world;
    const geo = w.geo;
    // A peopled world with ships, so that markets reach far.
    for (let p = 0; p < geo.P; p++) {
      w.useLo[p] = 0xffffffff;
      w.urb[p] = 0.02 + 0.2 * w.fixed(1, p);
    }
    network(w, 0);
    let late = 0;
    for (let p = 0; p < geo.P; p++) {
      if (w.access[p] <= 0) continue;
      for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
        const x = w.edgeDays[e] / 25;
        if (w.edgeDays[e] < 1e8 && w.access[p] / (1 + x + 0.5 * x * x) > w.access[geo.edgeTo[e]] * 1.000001) late++;
      }
    }
    expect(late).toBe(0);
    // What reaches the markets is what everyone sends.
    let sent = 0;
    let arrived = 0;
    for (let p = 0; p < geo.P; p++) {
      if (w.pPop[p] >= 1) sent += (w.urb[p] + 0.01) * w.pPop[p];
      if (w.parent[p] < 0) arrived += w.flow[p];
    }
    expect(arrived / sent).toBeCloseTo(1, 3);
  });
});

describe('where goods come from', () => {
  const w = createEngine(earth, 'hearth').world;
  const { geo } = w;
  const { found, suits } = lodesOf(w);
  /** Whether a good lies, or would grow, within so many degrees of a place. */
  const near = (good: Good, lon: number, lat: number, within = 3): boolean => {
    for (let p = 0; p < geo.P; p++) if (Math.abs(geo.pLon[p] - lon) <= within && Math.abs(geo.pLat[p] - lat) <= within && ((found[p] | suits[p]) >>> G[good]) & 1) return true;
    return false;
  };

  test('each is where it was in history, and not where it was not', () => {
    for (const [good, lon, lat] of [
      ['tin', -5, 50.3], ['amber', 20.5, 54.8], ['obsidian', 34.5, 38.3], ['spices', 127.5, 0], ['spices', 76, 10],
      ['incense', 48, 14], ['silk', 119, 31], ['tea', 118, 28], ['coffee', 37, 7.5], ['cotton', 70, 28], ['furs', 100, 62], ['horses', 65, 48],
      ['oil', 49, 28], ['rubber', -60, -4], ['silver', -65.7, -19.6],
    ] as const) expect(`${good} ${near(good, lon, lat)}`).toBe(`${good} true`);
    expect(near('tin', 31, 28)).toBe(false);
    expect(near('amber', 10, 5, 8)).toBe(false);
    expect(near('spices', 5, 50, 8)).toBe(false);
    expect(near('tea', -5, 52)).toBe(false);
  });

  test('nobody wants a good before there is a use for it', () => {
    expect(wantedBy(0, 0) & (1 << G.oil)).toBe(0);
    expect(wantedBy(0, 0) & (1 << G.chips)).toBe(0);
    expect(wantedBy(0xffffffff, 0xffffffff)).not.toBe(0);
    for (const def of GOOD_DEFS) expect(def.bulk).toBeGreaterThan(0);
  });
});

describe('a world that trades', () => {
  let engine: Engine;
  let w: World;
  let r: Reckoning;
  const year = 200;

  beforeAll(() => {
    engine = createEngine(earth, 'hearth');
    while (engine.year < year) engine.step();
    w = engine.world;
    r = reckon(w);
  }, 240_000);

  test('what is bought is what is sold, and it costs more the farther it has come', () => {
    let carried = 0;
    for (let g = 0; g < GOOD_COUNT; g++) {
      let sold = 0;
      let bought = 0;
      for (let m = 0; m < r.M; m++) {
        const at = g * r.M + m;
        sold += r.sells[at];
        bought += r.buys[at];
        const source = r.from[at];
        if (source >= 0 && source !== m) {
          carried++;
          expect(r.price[at]).toBeGreaterThan(r.price[g * r.M + source]);
        }
      }
      expect(Math.abs(sold - bought)).toBeLessThanOrEqual(1e-3 * bought + 1);
    }
    expect(carried).toBeGreaterThan(500);
    // Nobody trades in what has not been thought of.
    for (const good of ['coal', 'oil', 'machines', 'chips', 'rubber'] as const) expect(r.total[G[good]]).toBe(0);
  });

  test('a lane tells which way its goods go', () => {
    for (const good of ['salt', 'spices', 'tin'] as const) {
      const g = G[good];
      for (let lane = 0; lane < r.L; lane++) {
        const flow = r.flow[g * r.L + lane];
        if (flow === 0) continue;
        const [from, to] = flow > 0 ? [r.laneA[lane], r.laneB[lane]] : [r.laneB[lane], r.laneA[lane]];
        expect(r.price[g * r.M + to]).toBeGreaterThan(r.price[g * r.M + from]);
      }
    }
  });

  test('trade makes the towns on the way richer than the country about them', () => {
    let seats = 0;
    let country = 0;
    let ns = 0;
    let nc = 0;
    for (let p = 0; p < w.geo.P; p++) {
      if (w.pPop[p] < 1000 || r.mart[p] < 0) continue;
      if (r.way[p] < 0) (seats += w.trade[p]), ns++;
      else (country += w.trade[p]), nc++;
    }
    expect(seats / ns).toBeGreaterThan((2 * country) / nc);
  });

  test('a strait that is shut sends trade round or stops it, and prices rise beyond it', () => {
    const straits = w.s.straits!;
    const busiest = straits.filter((x) => x.dug === undefined && x.id !== 'suez' && x.id !== 'panama').sort((a, b) => r.gates[STRAITS.indexOf(b.id)].trade - r.gates[STRAITS.indexOf(a.id)].trade)[0];
    const i = STRAITS.indexOf(busiest.id);
    expect(r.gates[i].trade).toBeGreaterThan(0);
    const before = busiest.state;
    busiest.state = 'shut';
    const shut = reckon(w);
    busiest.state = 'toll';
    const taxed = reckon(w);
    if (before) busiest.state = before;
    else delete busiest.state;
    expect(shut.gates[i].trade).toBe(0);
    expect(taxed.gates[i].trade).toBeLessThanOrEqual(r.gates[i].trade);
    let dearer = 0;
    let gone = 0;
    for (let at = 0; at < r.price.length; at++) {
      if (r.buys[at] <= 0) continue;
      if (shut.buys[at] <= 0) gone++;
      else if (shut.price[at] > r.price[at] * 1.01) dearer++;
    }
    expect(dearer + gone).toBeGreaterThan(3);
    // Nothing was changed by asking.
    const again = reckon(w);
    expect(again.total).toEqual(r.total);
  });

  test('a state that lives by a strait it is taxed at sends its ships to war for it, and may take the shore', () => {
    const copy = createEngine(earth, 'hearth', engine.save()).world;
    const strait = copy.s.straits!.find((x) => x.id === 'bosporus')!;
    const shore = shoresOf(copy.geo, 'bosporus').find((p) => copy.owner[p])!;
    const them = copy.s.polities[copy.owner[shore] - 1];
    const pol = copy.s.alive
      .map((id) => copy.s.polities[id - 1])
      .find((x) => x !== them && x.government !== 'colony' && !x.overlord && !them.overlord && !x.wars.length && copy.uses(x.capital, T.sail) && !touch(copy, x, them) && copy.owner.some((id, p) => id === x.id && copy.geo.pCoast[p] > 0) && copy.km(x.capital, shore) < 4000)!;
    expect(pol).toBeDefined();
    copy.s.ties = [];
    copy.s.truces = {};
    Object.assign(strait, { state: 'toll', holder: them.id, users: [[pol.id, 0.5]] });
    Object.assign(pol, { power: them.power * 50, martial: 1, exhaustion: 0 });
    for (let i = 0; i < 200 && copy.owner[shore] !== pol.id; i++) {
      copy.s.step++;
      fleets(copy, 10);
    }
    expect(pol.wars).toContain(them.id);
    expect(copy.s.warLog!.findLast((x) => x.sides[0] === pol.id)!.why).toMatchObject({ by: 'quarrel', strait: 'bosporus' });
    expect(copy.owner[shore]).toBe(pol.id);
  });

  test('ships pass from sea to sea at Suez only once there is a canal', () => {
    const gates = gatesOf(w.geo);
    const times = gates.portage.get(bitOf('suez'))!;
    const links = [...times.keys()].filter((e) => times[e] > 0);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((e) => w.geo.edgeKind[e] >= EdgeKind.Coast)).toBe(true);
    expect(w.s.straits!.filter((x) => x.dug !== undefined)).toEqual([]);
  });

  test('the first coins were struck where metal, towns and a state met, and there are no banks yet', () => {
    const struck = engine.events.find((e) => e.kind === 'trade' && /first coins/.test(e.text));
    expect(struck).toBeDefined();
    expect(struck!.importance).toBe(3);
    expect(struck!.year).toBeGreaterThan(-1500);
    const kinds = new Set(w.s.alive.map((id) => w.s.polities[id - 1].money?.kind));
    expect(kinds.has('coins')).toBe(true);
    for (const late of ['bills', 'paper', 'electronic'] as const) expect(kinds.has(late)).toBe(false);
  });

  test('a ruler short of money waters the coin down, prices rise, and people mind', () => {
    const pol = w.s.polities.find((p) => !p.ended && p.provinces > 0 && p.money?.kind === 'coins' && p.money.worth > 0.98)!;
    const kept = { money: { ...pol.money! }, exhaustion: pol.exhaustion, admin: pol.admin };
    const ease = easeOf(w, pol);
    pol.exhaustion = 1;
    pol.admin = 0;
    for (let i = 0; i < 12; i++) coinage(w, r, partnersOf(w, r), 15);
    expect(pol.money!.worth).toBeLessThan(0.7);
    expect(pol.money!.prices).toBeGreaterThan(1.15);
    expect(pol.money!.why === 'watered' || pol.money!.why === 'silver').toBe(true);
    expect(easeOf(w, pol)).toBeGreaterThan(ease * 0.999);
    Object.assign(pol, kept);
  });

  test('a crash runs along trade, cuts what people earn, and passes', () => {
    // Banks for everyone, and more credit than there is anything behind it.
    const states = w.s.alive.map((id) => w.s.polities[id - 1]).filter((p) => p.provinces > 0);
    const kept = new Map<Polity, Polity['money']>(states.map((p) => [p, p.money && { ...p.money }]));
    for (const pol of states) if (pol.money) Object.assign(pol.money, { kind: 'paper', credit: 2 });
    const partners = partnersOf(w, r);
    coinage(w, r, partners, 18);
    const fallen = states.filter((p) => (p.money?.crash ?? -Infinity) > w.s.year);
    expect(fallen.length).toBeGreaterThan(1);
    expect(fallen.some((p) => [...(partners.get(p.id)?.keys() ?? [])].some((id) => fallen.includes(w.s.polities[id - 1])))).toBe(true);
    const one = fallen[0];
    expect(slumpOf(one, w.s.year, 0.7)).toBeLessThan(0.85);
    expect(dismay(one, w.s.year)).toBeGreaterThan(0);
    expect(slumpOf(one, one.money!.crash! + 1, 0.7)).toBe(1);
    expect(one.money!.crash! - w.s.year).toBeLessThan(8);
    for (const [pol, money] of kept) pol.money = money;
  });

  test('looking changes nothing, and the books hold together', () => {
    const fresh = createEngine(earth, 'hearth', engine.save());
    const hash = fresh.hash();
    const shown = fresh.snapshot();
    const trade = shown.trade!;
    expect(trade.lanes.length).toBeGreaterThan(50);
    expect(trade.goods.length).toBeGreaterThan(8);
    expect(trade.canals).toEqual([]);
    for (const lane of trade.lanes) {
      expect(lane.points.length).toBeGreaterThanOrEqual(4);
      expect(lane.goods.length).toBeGreaterThan(0);
    }
    const spices = trade.sources.filter((s) => s.good === G.spices);
    expect(spices.length).toBeGreaterThan(0);
    // Pepper, nutmeg and cloves came from India and the islands beyond.
    expect(spices.every((s) => s.lon > 68 && s.lon < 135 && s.lat < 25)).toBe(true);
    const rich = shown.polities.filter((p) => p.trade && p.trade.buys.length > 0);
    expect(rich.length).toBeGreaterThan(10);
    for (const { trade: books } of rich) {
      for (const [good, , km] of books!.origins ?? []) {
        expect(GOODS[good]).toBeDefined();
        expect(km).toBeGreaterThanOrEqual(0);
      }
    }
    const city = [...shown.cities].sort((a, b) => b.population - a.population)[0];
    const there = fresh.place(city.cell).trade!;
    expect(there.sold!.length).toBeGreaterThan(0);
    expect(there.money).toBeDefined();
    expect(fresh.place(cellAt(-150, 0)).trade).toBeUndefined();
    expect(fresh.hash()).toBe(hash);
    expect(tradeOf(fresh.world)).toBeDefined();
  });

  test('saved and opened, it goes on the same', () => {
    const copy = createEngine(earth, 'hearth', engine.save());
    const other = createEngine(earth, 'hearth', engine.save());
    other.snapshot();
    for (let i = 0; i < 12; i++) {
      copy.step();
      other.step();
    }
    expect(other.hash()).toBe(copy.hash());
  }, 60_000);

  test('another world reckoned in between leaves no trace', () => {
    const before = createEngine(earth, 'hearth', engine.save());
    for (let i = 0; i < 12; i++) before.step();
    // A world where every state there ever was pays with numbers in machines, and all are at war.
    const other = createEngine(earth, 'hearth', engine.save()).world;
    for (const pol of other.s.polities) pol.money = { kind: 'electronic', since: 0, worth: 1, used: 1, silver: 1, prices: 1 };
    other.s.alive = other.s.polities.map((pol) => pol.id);
    reckon(other);
    const after = createEngine(earth, 'hearth', engine.save());
    for (let i = 0; i < 12; i++) after.step();
    expect(after.hash()).toBe(before.hash());
  }, 60_000);

  test('a world from before there was trade plays on, and begins to trade', () => {
    const old = createEngine(earth, 'hearth', engine.save());
    const s = old.world.s;
    delete s.trade;
    delete s.straits;
    for (const pol of s.polities) delete pol.money;
    old.world.makes.fill(0);
    old.world.sold.fill(0);
    old.world.trade.fill(0);
    const opened = createEngine(earth, 'hearth', old.save());
    expect(opened.snapshot().trade).toBeUndefined();
    expect(opened.place(cellAt(31, 30)).trade).toBeUndefined();
    for (let i = 0; i < 3; i++) opened.step();
    expect(opened.snapshot().trade!.lanes.length).toBeGreaterThan(50);
    expect(opened.world.s.alive.some((id) => opened.world.s.polities[id - 1].money)).toBe(true);
  }, 60_000);
});
