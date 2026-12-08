import { A } from './activities.ts';
import { hearth } from './behavior.ts';
import { BT } from './buildings.ts';
import { foodTotal, G, GOODS, N_GOODS, takeFood } from './goods.ts';
import { infect } from './health.ts';
import { spark, teachFrom } from './knowledge.ts';
import { deityName } from './names.ts';
import { bond, killPerson, remember } from './people.ts';
import { adultCount, hasBuilding } from './settlement.ts';
import type { Sim } from './sim.ts';
import { SK } from './skills.ts';
import { T } from './tech.ts';
import type { Person, Settlement } from './types.ts';
import { clamp, dist, overDays } from './util.ts';

export interface Raid {
  from: number;
  to: number;
  party: number[];
  day: number;
}

const REACH = 80;

function neighbours(sim: Sim, s: Settlement): Settlement[] {
  const out: Settlement[] = [];
  const region = sim.world.region[sim.world.at(s.x, s.y)];
  for (const o of sim.settlements.values()) {
    if (o === s || dist(o.x, o.y, s.x, s.y) > REACH) continue;
    if (sim.world.region[sim.world.at(o.x, o.y)] === region || s.knows[T.canoe]) out.push(o);
  }
  return out;
}

export function relationBetween(a: Settlement, b: Settlement): number {
  return a.relations.get(b.id) ?? 0;
}

function shift(a: Settlement, b: Settlement, by: number): void {
  const v = clamp(relationBetween(a, b) + by, -1, 1);
  a.relations.set(b.id, v);
  b.relations.set(a.id, v);
}

export function societyDaily(sim: Sim, dt: number): void {
  const rng = sim.rng;
  for (const raid of sim.raids.slice()) if (sim.day > raid.day) resolveRaid(sim, raid);
  sim.errands.clear();

  const list = [...sim.settlements.values()];
  for (const s of list) {
    if (!sim.settlements.has(s.id) || !s.members.length) continue;
    const near = neighbours(sim, s);

    for (const o of near) {
      if (o.id < s.id) continue;
      const kin = s.cultureId === o.cultureId;
      const crowded = dist(s.x, s.y, o.x, o.y) < 30;
      const hunger = s.foodDays < 5 || o.foodDays < 5;
      const rest = kin ? 0.35 : crowded ? -0.2 : 0;
      const pull = (rest - relationBetween(s, o)) * Math.min(1, 0.0015 * dt) - (crowded && hunger ? 0.0012 * dt : 0);
      shift(s, o, pull + rng.gauss(0, 0.004) * Math.sqrt(dt));
    }

    const trading = near.filter((o) => relationBetween(s, o) > -0.2);
    const tradeRate = s.knows[T.currency] ? 1 / 12 : s.knows[T.wheel] ? 1 / 22 : 1 / 40;
    if (trading.length && s.members.length >= 12 && rng.chance(overDays(tradeRate, dt))) startTrade(sim, s, rng.pick(trading));

    if (trading.length && rng.chance(overDays(1 / 30, dt))) {
      const other = rng.pick(trading);
      const a = sim.people.get(rng.pick(s.members));
      const b = sim.people.get(rng.pick(other.members));
      if (a && b && sim.age(a) >= 14) {
        teachFrom(sim, b, a, 0.7);
        bond(a, b, 0.05, 0.1);
      }
    }

    if (sim.day - s.lastRaid > 300 && adultCount(sim, s) >= 10 && !sim.raids.some((r) => r.from === s.id)) {
      const hungry = s.foodDays < 5;
      const leader = sim.people.get(s.leaderId);
      const temper = leader ? leader.traits.neuroticism + (1 - leader.traits.agreeableness) - 1 : 0;
      for (const o of near) {
        if (o.overlordId === s.id || s.overlordId === o.id) continue;
        const rel = relationBetween(s, o);
        let p = 0;
        if (hungry && rel < 0.25 && o.foodDays > s.foodDays * 1.6) p = 0.006 * (1 + temper);
        else if (rel < -0.4) p = 0.0012 * (1 + temper);
        if (rng.chance(overDays(Math.max(0, p), dt))) {
          declareRaid(sim, s, o);
          break;
        }
      }
    }

    faith(sim, s, dt);
    if (s.overlordId >= 0) tribute(sim, s, dt);
  }
}

/* ---------- Trade ---------- */

function desired(sim: Sim, s: Settlement, g: number, adults: number): number {
  const n = s.members.length;
  switch (g) {
    case G.Grain:
      return n * 80;
    case G.Dried:
      return n * 10;
    case G.Wood:
      return n * 3;
    case G.Stone:
      return s.knows[T.masonry] ? n * 0.6 : 0;
    case G.Flint:
      return s.knows[T.bronze] || s.knows[T.iron] ? 2 : adults * 0.8;
    case G.Clay:
      return s.knows[T.pottery] ? n * 0.4 : 0;
    case G.Hide:
      return n * 0.3;
    case G.Tools:
      return adults;
    case G.MetalTools:
      return adults;
    case G.Clothing:
      return n;
    case G.Pottery:
      return n * 0.4;
    case G.Copper:
      return s.knows[T.copper] ? 10 : 0;
    case G.Tin:
      return s.knows[T.bronze] ? 5 : 0;
    case G.IronOre:
      return s.knows[T.iron] ? 16 : 0;
    case G.Salt:
      return n * 0.1;
    case G.Ornaments:
      return n * 0.15;
    default:
      return 0;
  }
}

function bestOffer(sim: Sim, from: Settlement, to: Settlement, adultsFrom: number, adultsTo: number): { g: number; n: number } | null {
  let best: { g: number; n: number } | null = null;
  let worth = 0.5;
  for (let g = 0; g < N_GOODS; g++) {
    const surplus = from.stores[g] - desired(sim, from, g, adultsFrom) * 1.15;
    const lack = desired(sim, to, g, adultsTo) - to.stores[g];
    if (surplus <= 0 || lack <= 0) continue;
    const n = Math.min(surplus, lack);
    const v = n * GOODS[g].value * (0.7 + sim.rng.next() * 0.6);
    if (v > worth) {
      worth = v;
      best = { g, n };
    }
  }
  return best;
}

function exchange(sim: Sim, a: Settlement, b: Settlement, trader: Person | undefined): void {
  const adultsA = adultCount(sim, a);
  const adultsB = adultCount(sim, b);
  const give = bestOffer(sim, a, b, adultsA, adultsB);
  const take = bestOffer(sim, b, a, adultsB, adultsA);
  const cargo = a.knows[T.wheel] || a.knows[T.sail] ? 400 : 100;
  const worth = (o: { g: number; n: number } | null) => (o ? o.n * GOODS[o.g].value : 0);
  const value = Math.min(cargo, give && take ? Math.min(worth(give), worth(take)) : Math.max(worth(give), worth(take)) * 0.4);
  if (value > 0) {
    for (const [o, from, to] of [
      [give, a, b],
      [take, b, a],
    ] as const) {
      if (!o) continue;
      const n = Math.min(o.n, value / GOODS[o.g].value);
      from.stores[o.g] -= n;
      to.stores[o.g] += n;
    }
  }
  shift(a, b, 0.04);

  const host = sim.people.get(sim.rng.pick(b.members));
  if (trader && host && sim.people.has(trader.id)) {
    teachFrom(sim, host, trader, 0.9);
    teachFrom(sim, trader, host, 0.9);
    bond(trader, host, 0.08, 0.15);
    trader.skills[SK.Trade] += (1 - trader.skills[SK.Trade]) * 0.04;
    trader.work[A.Trade] += 12;
    sim.stats.hours[A.Trade] += 12;
    spark(sim, trader, A.Trade, 12);
    if (trader.disease >= 0 && sim.rng.chance(0.4)) infect(sim, host, trader.disease);
    if (host.disease >= 0 && sim.rng.chance(0.4)) infect(sim, trader, host.disease);
    const got = take ? GOODS[take.g].name.toLowerCase() : 'news';
    const gave = give ? GOODS[give.g].name.toLowerCase() : 'gifts';
    if (sim.rng.chance(0.25)) remember(sim, trader, `Traded ${gave} for ${got} at ${b.name}.`, 'travel', 0.08);
    if (sim.rng.chance(0.06)) {
      sim.chronicle.add(sim.day, 'trade', 0, `${trader.name} of ${a.name} trades ${gave} for ${got} at ${b.name}.`, {
        x: b.x,
        y: b.y,
        personId: trader.id,
        settlementId: b.id,
      });
    }
  }
}

function startTrade(sim: Sim, a: Settlement, b: Settlement): void {
  let trader: Person | undefined;
  let score = 0;
  for (let k = 0; k < 16; k++) {
    const p = sim.people.get(sim.rng.pick(a.members));
    if (!p) continue;
    const age = sim.age(p);
    if (age < 17 || age > 55 || p.disease >= 0 || p.task.act === A.Raid) continue;
    const v = 0.2 + p.skills[SK.Trade] + p.traits.extraversion + sim.rng.next() * 0.5;
    if (v > score) {
      score = v;
      trader = p;
    }
  }
  if (sim.mode === 'micro' && trader) {
    const f = hearth(sim, b);
    sim.errands.set(trader.id, { act: A.Trade, label: `Carrying goods to ${b.name}`, x: f.x + sim.rng.range(-1.5, 1.5), y: f.y + 1, minutes: 60, target: b.id });
  } else exchange(sim, a, b, trader);
}

export function tradeArrive(sim: Sim, p: Person): void {
  const a = sim.settlements.get(p.settlementId);
  const b = sim.settlements.get(p.task.target);
  if (!a || !b) return;
  exchange(sim, a, b, p);
  sim.say(p, 'I bring good things to trade.', 15);
}

/* ---------- War ---------- */

function weaponPower(s: Settlement): number {
  if (s.knows[T.gunpowder]) return 2.8;
  if (s.knows[T.steel]) return 1.9;
  if (s.knows[T.iron]) return 1.7;
  if (s.knows[T.bronze]) return 1.5;
  if (s.knows[T.bow]) return 1.2;
  return 1;
}

function declareRaid(sim: Sim, a: Settlement, b: Settlement): void {
  const warriors = a.members
    .map((id) => sim.people.get(id)!)
    .filter((p) => {
      const age = sim.age(p);
      return age >= 16 && age < 45 && p.health > 0.6 && p.pregnantDay < 0 && (!p.female || p.traits.neuroticism > 0.75);
    })
    .sort((x, y) => y.skills[SK.Fight] + y.genes.strength - (x.skills[SK.Fight] + x.genes.strength));
  const party = warriors.slice(0, Math.max(4, Math.floor(warriors.length * 0.6)));
  if (party.length < 4) return;
  a.lastRaid = sim.day;
  sim.raids.push({ from: a.id, to: b.id, party: party.map((p) => p.id), day: sim.day });
  sim.chronicle.add(sim.day, 'war', 1, `${party.length} warriors of ${a.name} set out against ${b.name}.`, {
    x: a.x,
    y: a.y,
    settlementId: a.id,
  });
  if (sim.mode === 'micro') {
    const f = hearth(sim, b);
    for (const p of party) {
      sim.errands.set(p.id, { act: A.Raid, label: `Raiding ${b.name}`, x: f.x + sim.rng.range(-3, 3), y: f.y + sim.rng.range(-2, 2), minutes: 40, target: b.id });
    }
  }
}

export function raidArrive(sim: Sim, p: Person): void {
  const raid = sim.raids.find((r) => r.party.includes(p.id));
  if (raid) resolveRaid(sim, raid);
}

function resolveRaid(sim: Sim, raid: Raid): void {
  const i = sim.raids.indexOf(raid);
  if (i < 0) return;
  sim.raids.splice(i, 1);
  const a = sim.settlements.get(raid.from);
  const b = sim.settlements.get(raid.to);
  if (!a || !b) return;
  const rng = sim.rng;
  const attackers = raid.party.map((id) => sim.people.get(id)).filter((p): p is Person => !!p);
  const defenders = b.members
    .map((id) => sim.people.get(id)!)
    .filter((p) => {
      const age = sim.age(p);
      return age >= 15 && age < 55 && p.health > 0.4;
    });
  if (!attackers.length) return;
  const power = (p: Person) => (0.4 + p.skills[SK.Fight] * 1.5 + p.genes.strength * 0.6) * p.health;
  const attack = attackers.reduce((s, p) => s + power(p), 0) * weaponPower(a) * rng.range(0.7, 1.4);
  const defend = defenders.reduce((s, p) => s + power(p) * (p.female ? 0.5 : 1), 0) * weaponPower(b) * rng.range(0.9, 1.5);
  const won = attack > defend;

  const casualties = (group: Person[], share: number): number => {
    let dead = 0;
    for (const p of group) {
      p.skills[SK.Fight] += (1 - p.skills[SK.Fight]) * 0.08;
      p.work[A.Raid] += 4;
      if (!rng.chance(share)) continue;
      if (rng.chance(0.55)) {
        killPerson(sim, p, 'war');
        dead++;
      } else {
        p.injury = Math.min(0.95, p.injury + rng.range(0.25, 0.6));
        p.injuryCause = 'wounded in battle';
        remember(sim, p, `Was wounded in the fighting between ${a.name} and ${b.name}.`, 'conflict', -0.2);
      }
    }
    return dead;
  };
  const lostA = casualties(attackers, won ? 0.08 : 0.2);
  const lostB = casualties(defenders, won ? 0.14 : 0.06);
  shift(a, b, -0.45);

  let loot = 0;
  if (won) {
    loot = takeFood(b.stores, foodTotal(b.stores) * 0.35);
    a.stores[G.Dried] += loot * 0.8;
    for (const g of [G.Tools, G.MetalTools, G.Clothing]) {
      a.stores[g] += b.stores[g] * 0.25;
      b.stores[g] *= 0.75;
    }
    const taken = Math.floor(b.livestock * 0.3);
    b.livestock -= taken;
    a.livestock += taken;
  }
  for (const p of attackers) {
    if (sim.people.has(p.id)) remember(sim, p, `Raided ${b.name} and ${won ? 'came home with food' : 'were driven off'}.`, 'conflict', won ? 0.05 : -0.15);
  }
  for (const p of defenders) {
    if (sim.people.has(p.id) && rng.chance(0.5)) remember(sim, p, `Fought off raiders from ${a.name}${won ? ', but they took our food' : ''}.`, 'conflict', -0.2);
  }
  const dead = lostA + lostB;
  const result = won ? `The raiders of ${a.name} carry off food from ${b.name}.` : `${b.name} drives off the raiders from ${a.name}.`;
  sim.chronicle.add(sim.day, 'war', dead > 2 ? 2 : 1, `${result}${dead ? ` ${dead} ${dead === 1 ? 'person dies' : 'people die'}.` : ''}`, {
    x: b.x,
    y: b.y,
    settlementId: b.id,
  });
  if (won && a.knows[T.law] && b.members.length < a.members.length * 0.6 && rng.chance(0.45)) {
    b.overlordId = a.id;
    a.overlordId = -1;
    sim.chronicle.add(sim.day, 'rule', 2, `${b.name} bows to ${a.name} and will pay tribute. A realm takes shape.`, {
      x: b.x,
      y: b.y,
      settlementId: b.id,
    });
  }
}

function tribute(sim: Sim, s: Settlement, dt: number): void {
  const lord = sim.settlements.get(s.overlordId);
  if (!lord) {
    s.overlordId = -1;
    return;
  }
  if (!sim.passed(285, dt)) return;
  const grain = s.stores[G.Grain] * 0.15;
  s.stores[G.Grain] -= grain;
  lord.stores[G.Grain] += grain;
  shift(s, lord, -0.04);
  if (s.members.length > lord.members.length * 0.75 && sim.rng.chance(0.25)) {
    s.overlordId = -1;
    shift(s, lord, -0.3);
    sim.chronicle.add(sim.day, 'rule', 2, `${s.name} refuses to pay tribute and breaks free of ${lord.name}.`, { x: s.x, y: s.y, settlementId: s.id });
  }
}

/* ---------- Faith ---------- */

const EPITHETS = ['Mother of Rivers', 'Father of the Sky', 'Keeper of the Dead', 'the Great Stag', 'Lady of the Harvest', 'the Sleeping Mountain', 'the Serpent of the Deep', 'the First Flame', 'the Moon who Watches'];

function faith(sim: Sim, s: Settlement, dt: number): void {
  const rng = sim.rng;
  if (s.religionId < 0) {
    if (!s.knows[T.ritual]) return;
    const urge = sim.weather.omen > 0 ? 0.02 : sim.weather.droughtDays > 0 ? 0.002 : 0.0004;
    if (!rng.chance(overDays(urge, dt))) return;
    let prophet: Person | undefined;
    let score = 0;
    for (const id of s.members) {
      const p = sim.people.get(id)!;
      if (sim.age(p) < 18) continue;
      const v = p.traits.openness + p.skills[SK.Ritual] * 2 + rng.next() * 0.6;
      if (v > score) {
        score = v;
        prophet = p;
      }
    }
    if (!prophet) return;
    const deity = deityName(rng, sim.cultures[s.cultureId]);
    const epithet = rng.pick(EPITHETS);
    const id = sim.religions.length;
    sim.religions.push({
      id,
      deity,
      name: `the way of ${deity}`,
      founderId: prophet.id,
      founderName: prophet.name,
      founded: sim.day,
      festivalDoy: rng.pick([80, 172, 265, 355]),
    });
    s.religionId = id;
    prophet.religionId = id;
    for (const pid of sim.households.get(prophet.householdId)?.members ?? []) sim.people.get(pid)!.religionId = id;
    remember(sim, prophet, `Dreamed of ${deity}, ${epithet}, and told the others.`, 'faith', 0.4);
    sim.chronicle.add(sim.day, 'faith', 2, `${prophet.name} of ${s.name} speaks of ${deity}, ${epithet}. Many listen.`, {
      x: prophet.x,
      y: prophet.y,
      personId: prophet.id,
      settlementId: s.id,
    });
    return;
  }
  const spread = overDays(hasBuilding(sim, s, BT.Temple) ? 0.006 : 0.0025, dt);
  const counts = new Map<number, number>();
  for (const id of s.members) {
    const p = sim.people.get(id)!;
    if (p.religionId < 0 && rng.chance(spread)) p.religionId = s.religionId;
    if (p.religionId >= 0) counts.set(p.religionId, (counts.get(p.religionId) ?? 0) + 1);
  }
  for (const [rid, n] of counts) {
    if (rid !== s.religionId && n > (counts.get(s.religionId) ?? 0) * 1.3 && n > s.members.length * 0.35) {
      s.religionId = rid;
      sim.chronicle.add(sim.day, 'faith', 1, `${s.name} turns to ${sim.religions[rid].name}.`, { x: s.x, y: s.y, settlementId: s.id });
    }
  }
  if (sim.passed(sim.religions[s.religionId].festivalDoy, dt) && sim.mode === 'macro') {
    for (const id of s.members) {
      const p = sim.people.get(id)!;
      p.moodShift = Math.min(1, p.moodShift + 0.1);
    }
  }
}
