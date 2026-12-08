import { A, type Activity } from './activities.ts';
import { removeAnimal, SPECIES } from './animals.ts';
import { BT, BUILDINGS } from './buildings.ts';
import { G } from './goods.ts';
import { spark } from './knowledge.ts';
import { killPerson, remember } from './people.ts';
import { adultCount, finishHarvest } from './settlement.ts';
import type { Sim } from './sim.ts';
import { SK, type Skill } from './skills.ts';
import { T } from './tech.ts';
import type { Animal, Building, Person, Settlement } from './types.ts';
import { clamp01, dist2 } from './util.ts';
import { M } from './world.ts';

export interface Yield {
  good: number;
  amount: number;
}

export const NOTHING: Yield = { good: -1, amount: 0 };

const MINERAL_GOOD: number[] = [-1, G.Stone, G.Flint, G.Clay, G.Copper, G.Tin, G.IronOre, G.Gold, G.Coal, G.Salt];

export function bodyFactor(sim: Sim, p: Person): number {
  const age = sim.age(p);
  const byAge = age < 7 ? 0.2 : age < 12 ? 0.4 : age < 16 ? 0.75 : age < 48 ? 1 : age < 60 ? 0.85 : age < 70 ? 0.65 : 0.45;
  return byAge * (0.8 + p.genes.strength * 0.4) * (0.4 + p.health * 0.6) * (1 - p.injury * 0.5);
}

const TOOL_BONUS = [0.7, 1, 1.2, 1.5, 1.8, 2.2];

export function toolBonus(p: Person): number {
  return TOOL_BONUS[p.tool];
}

function equip(p: Person, s: Settlement): void {
  if (s.stores[G.MetalTools] >= 0.5) p.tool = s.knows[T.steel] ? 5 : s.knows[T.iron] ? 4 : 3;
  else if (s.stores[G.Tools] >= 0.5) p.tool = s.knows[T.groundaxe] ? 2 : 1;
  else p.tool = 0;
}

function wear(p: Person, s: Settlement, hours: number): void {
  if (p.tool >= 3) s.stores[G.MetalTools] = Math.max(0, s.stores[G.MetalTools] - hours * 0.0012);
  else if (p.tool >= 1) s.stores[G.Tools] = Math.max(0, s.stores[G.Tools] - hours * 0.004);
}

export function efficiency(sim: Sim, p: Person, skill: Skill): number {
  return (0.45 + p.skills[skill] * 1.2) * bodyFactor(sim, p) * (0.85 + p.traits.conscientiousness * 0.3);
}

export function practice(sim: Sim, p: Person, skill: Skill, hours: number): void {
  const young = sim.age(p) < 18 ? 1.5 : 1;
  const rate = 0.0007 * (0.5 + p.genes.intellect) * young;
  const before = p.skills[skill];
  p.skills[skill] = 1 - (1 - before) * Math.exp(-rate * hours);
  if (before < 0.75 && p.skills[skill] >= 0.75) {
    remember(sim, p, `Became known as a master of ${SKILL_PHRASE[skill]}.`, 'skill', 0.2);
  }
}

const SKILL_PHRASE = [
  'foraging',
  'the hunt',
  'fishing',
  'the fields',
  'the herds',
  'woodcraft',
  'the quarry',
  'building',
  'toolmaking',
  'clothmaking',
  'pottery',
  'metalwork',
  'cooking',
  'healing',
  'teaching',
  'trade',
  'leadership',
  'combat',
  'learning',
  'ritual',
];

function hurt(sim: Sim, p: Person, severity: number, how: string, cause = 'accident'): void {
  p.injury = Math.min(1, p.injury + severity);
  p.injuryCause = how;
  remember(sim, p, `Was ${how}.`, 'health', -0.15);
  if (p.injury >= 1) killPerson(sim, p, cause);
}

/**
 * Harvest from living resources. A single outing drains one spot; a long stretch of work in fast
 * forward draws on the whole neighbourhood and only partly drains it, since plants regrow meanwhile.
 */
function reap(stock: Float32Array, tiles: number[], wanted: number, richness: number, drain: number): number {
  if (drain >= 1 && tiles.length === 1) {
    const i = tiles[0];
    const got = Math.min(stock[i], wanted);
    stock[i] -= got;
    return got;
  }
  const output = wanted * richness;
  let left = output * drain;
  for (let k = 0; k < tiles.length && left > 0; k++) {
    const i = tiles[k];
    const take = Math.min(stock[i] * 0.6, left);
    stock[i] -= take;
    left -= take;
  }
  return output;
}

export interface WorkSite {
  /** Tiles worked, in order. */
  tiles?: number[];
  animal?: Animal;
  building?: Building;
  /** Person being healed or taught. */
  other?: Person;
  /** Share of the harvest actually removed from the land (1 for a single outing). */
  drain?: number;
}

/** Apply some hours of work and return anything that has to be carried home. */
export function doWork(sim: Sim, p: Person, s: Settlement, act: Activity, hours: number, site: WorkSite = {}): Yield {
  sim.stats.hours[act] += hours;
  const result = work(sim, p, s, act, hours, site);
  if (result.good >= 0) sim.stats.harvest[result.good] += result.amount;
  return result;
}

function work(sim: Sim, p: Person, s: Settlement, act: Activity, hours: number, site: WorkSite): Yield {
  const world = sim.world;
  const rng = sim.rng;
  const st = s.stores;
  const tiles = site.tiles ?? [];
  const drain = site.drain ?? 1;
  p.work[act] += hours;
  equip(p, s);
  spark(sim, p, act, hours);
  if (!sim.people.has(p.id)) return NOTHING;

  switch (act) {
    case A.Gather: {
      if (!tiles.length) return NOTHING;
      practice(sim, p, SK.Forage, hours);
      let rate = 0.62 * efficiency(sim, p, SK.Forage);
      if (s.knows[T.basketry]) rate *= 1.3;
      const got = reap(world.forage, tiles, rate * hours, s.sites.richness, drain);
      st[G.Fiber] += hours * 0.1;
      if (p.known[T.herbs] && rng.chance(0.3)) st[G.Herbs] += hours * 0.04;
      if (world.cereal[tiles[0]]) st[G.Grain] += hours * 0.12 * efficiency(sim, p, SK.Forage);
      return { good: G.Plants, amount: got };
    }
    case A.Hunt: {
      practice(sim, p, SK.Hunt, hours);
      wear(p, s, hours);
      const prey = site.animal;
      if (!prey) return NOTHING;
      const sp = SPECIES[prey.species];
      // Most stalks come to nothing, and thinned-out game is harder still to find.
      let chance = 0.03 + p.skills[SK.Hunt] * 0.14 + p.tool * 0.008;
      if (s.knows[T.bow]) chance += 0.035;
      if (s.knows[T.dogs]) chance += 0.025;
      if (s.knows[T.gunpowder]) chance += 0.08;
      chance *= Math.min(1, bodyFactor(sim, p) + 0.2) * Math.min(1.2, 0.2 + s.sites.prey / 90);
      if (rng.chance(sp.danger * (1.2 - p.skills[SK.Hunt]))) {
        hurt(sim, p, rng.range(0.2, 0.65), `gored while hunting ${sp.name.toLowerCase()}`, 'hunting accident');
        if (!sim.people.has(p.id)) return NOTHING;
      }
      if (!rng.chance(chance)) {
        prey.scared = 40;
        prey.tx = prey.x + rng.range(-14, 14);
        prey.ty = prey.y + rng.range(-14, 14);
        const i = world.at(prey.tx, prey.ty);
        if (!world.walkable(i)) {
          prey.tx = prey.x;
          prey.ty = prey.y;
        }
        return NOTHING;
      }
      removeAnimal(sim, prey);
      st[G.Hide] += sp.hides;
      const meat = Math.min(sp.meat, 25 + s.members.length * 3);
      if (sp.meat > 90 && rng.chance(0.3)) remember(sim, p, `Brought down a ${sp.name.toLowerCase()} that fed everyone.`, 'work', 0.25);
      return { good: G.Meat, amount: meat };
    }
    case A.Fish: {
      if (!tiles.length) return NOTHING;
      practice(sim, p, SK.Fish, hours);
      let rate = 0.5 * efficiency(sim, p, SK.Fish);
      if (s.knows[T.nets]) rate *= 1.8;
      if (s.knows[T.canoe]) rate *= 1.3;
      if (s.knows[T.sail]) rate *= 1.2;
      const water: number[] = [];
      for (const t of tiles) {
        const x = t % world.w;
        const y = Math.floor(t / world.w);
        const w = world.findNear(x, y, 1, (j) => world.isWater(j));
        if (w >= 0) water.push(w);
        if (water.length > 12) break;
      }
      if (!water.length) return NOTHING;
      let fill = 0;
      for (const w of water) fill += Math.min(1, world.fish[w] / 8);
      const got = reap(world.fish, water, rate * hours, fill / water.length, drain);
      if (rng.chance(0.000003 * hours)) {
        killPerson(sim, p, 'drowning');
        return NOTHING;
      }
      return { good: G.Fish, amount: got };
    }
    case A.Farm: {
      const field = site.building;
      if (!field) return NOTHING;
      practice(sim, p, SK.Farm, hours);
      wear(p, s, hours);
      const eff = efficiency(sim, p, SK.Farm) * Math.sqrt(toolBonus(p));
      if (field.ripe) {
        let rate = 4.5 * eff;
        if (s.knows[T.wheel]) rate *= 1.25;
        if (s.knows[T.steam]) rate *= 2;
        const got = Math.min(field.yieldLeft, rate * hours);
        field.yieldLeft -= got;
        if (field.yieldLeft <= 1) finishHarvest(sim, s, field);
        return { good: G.Grain, amount: got };
      }
      const speed = s.knows[T.plow] ? 1.6 : 1;
      if (!field.sown) {
        const season = sim.season();
        if (season !== 'Spring' && !(season === 'Summer' && sim.doy < 190)) return NOTHING;
        field.care += (hours * eff * speed) / 110;
        if (field.care >= 0.45) {
          field.sown = true;
          field.growth = 0.02;
          sim.dirty.add(world.idx(field.x, field.y));
        }
      } else field.care = Math.min(1, field.care + (hours * eff * speed) / 240);
      return NOTHING;
    }
    case A.Herd: {
      practice(sim, p, SK.Herd, hours);
      // Milk and young come from the herd itself each day; here a herd is first captured.
      if (!s.knows[T.husbandry] || s.livestock > 0 || !rng.chance(0.02 * hours)) return NOTHING;
      const wild = sim.animals.find((a) => SPECIES[a.species].tameable && dist2(a.x, a.y, s.x, s.y) < 40 * 40);
      if (!wild) return NOTHING;
      removeAnimal(sim, wild);
      s.livestock = 3;
      sim.chronicle.add(sim.day, 'discovery', 1, `${p.name} of ${s.name} drives captured ${SPECIES[wild.species].name.toLowerCase()} into the camp. The first herd.`, {
        x: p.x,
        y: p.y,
        personId: p.id,
        settlementId: s.id,
      });
      return NOTHING;
    }
    case A.Chop: {
      if (!tiles.length) return NOTHING;
      practice(sim, p, SK.Wood, hours);
      wear(p, s, hours);
      let want = 1.8 * efficiency(sim, p, SK.Wood) * toolBonus(p) * hours;
      let got = 0;
      for (const i of tiles) {
        if (want <= 0) break;
        const before = world.wood[i];
        const take = Math.min(before, want);
        if (take <= 0) continue;
        world.wood[i] = before - take;
        want -= take;
        got += take;
        if (before >= 10 && world.wood[i] < 10) sim.dirty.add(i);
      }
      if (rng.chance(0.00025 * hours)) hurt(sim, p, rng.range(0.15, 0.4), 'struck by a falling tree');
      return { good: G.Wood, amount: got };
    }
    case A.Mine: {
      if (!tiles.length) return NOTHING;
      practice(sim, p, SK.Mine, hours);
      wear(p, s, hours);
      const kind = world.mineral[tiles[0]];
      const good = MINERAL_GOOD[kind];
      if (good < 0) return NOTHING;
      const hard = kind === M.Stone || kind === M.Clay ? 1.5 : kind === M.Gold ? 0.08 : 0.75;
      let want = hard * efficiency(sim, p, SK.Mine) * toolBonus(p) * hours;
      let got = 0;
      for (const i of tiles) {
        if (want <= 0) break;
        if (world.mineral[i] !== kind) continue;
        const take = Math.min(world.ore[i], want);
        world.ore[i] -= take;
        want -= take;
        got += take;
        if (world.ore[i] <= 0) {
          world.mineral[i] = M.None;
          sim.dirty.add(i);
        }
      }
      if (rng.chance(0.0003 * hours)) hurt(sim, p, rng.range(0.15, 0.45), 'hurt by a rockfall');
      return { good, amount: got };
    }
    case A.Build: {
      const b = site.building;
      if (!b || b.progress >= 1) return NOTHING;
      practice(sim, p, SK.Build, hours);
      wear(p, s, hours);
      const info = BUILDINGS[b.type];
      const eff = efficiency(sim, p, SK.Build) * Math.sqrt(toolBonus(p)) * (s.knows[T.wheel] ? 1.2 : 1);
      b.progress = Math.min(1, b.progress + (hours * eff) / Math.max(1, info.labor));
      if (b.progress >= 1) completeBuilding(sim, p, s, b);
      return NOTHING;
    }
    case A.Toolmaking: {
      practice(sim, p, SK.Craft, hours);
      const made = (hours * efficiency(sim, p, SK.Craft)) / 2.5;
      const flint = st[G.Flint] >= made * 0.5;
      const material = flint ? G.Flint : G.Stone;
      const per = flint ? 0.5 : 1.2;
      const count = Math.min(made, st[material] / per, st[G.Wood] / 0.25);
      if (count > 0) {
        st[material] -= count * per;
        st[G.Wood] -= count * 0.25;
        st[G.Tools] += count;
      }
      if (p.known[T.ornaments] && rng.chance(0.08)) st[G.Ornaments] += 0.3;
      return NOTHING;
    }
    case A.Tailor: {
      practice(sim, p, SK.Textile, hours);
      const made = (hours * efficiency(sim, p, SK.Textile)) / (s.knows[T.weaving] ? 5 : 8);
      if (s.knows[T.weaving] && st[G.Fiber] >= made * 2.5) {
        st[G.Fiber] -= made * 2.5;
        st[G.Clothing] += made;
      } else if (p.known[T.hides]) {
        const count = Math.min(made, st[G.Hide] / 1.5);
        st[G.Hide] -= count * 1.5;
        st[G.Clothing] += count;
      }
      return NOTHING;
    }
    case A.Pottery: {
      practice(sim, p, SK.Pottery, hours);
      const made = (hours * efficiency(sim, p, SK.Pottery)) / (s.knows[T.wheel] ? 1.6 : 2.5);
      const count = Math.min(made, st[G.Clay] / 1.5, st[G.Wood] / 0.3);
      if (count > 0) {
        st[G.Clay] -= count * 1.5;
        st[G.Wood] -= count * 0.3;
        st[G.Pottery] += count;
      }
      return NOTHING;
    }
    case A.Smith: {
      practice(sim, p, SK.Smith, hours);
      const eff = efficiency(sim, p, SK.Smith) * (s.knows[T.steam] ? 2 : 1);
      let smelt = (hours * eff) / 3;
      if (p.known[T.iron] && st[G.IronOre] >= 2) {
        const n = Math.min(smelt, st[G.IronOre] / 2, st[G.Wood] / 2);
        st[G.IronOre] -= n * 2;
        st[G.Wood] -= n * 2;
        st[G.Metal] += n;
        smelt -= n;
      }
      if (smelt > 0 && p.known[T.copper] && st[G.Copper] >= 0.5) {
        const n = Math.min(smelt, st[G.Copper], st[G.Wood] / 2);
        st[G.Copper] -= n;
        st[G.Wood] -= n * 2;
        let out = n;
        if (p.known[T.bronze] && st[G.Tin] >= n * 0.12) {
          st[G.Tin] -= n * 0.12;
          out *= 1.4;
        }
        st[G.Metal] += out;
      }
      const forge = Math.min((hours * eff) / 5, st[G.Metal], Math.max(0, adultCount(sim, s) * 1.1 - st[G.MetalTools]));
      if (forge > 0) {
        st[G.Metal] -= forge;
        st[G.MetalTools] += forge * 1.4;
      }
      return NOTHING;
    }
    case A.Preserve: {
      practice(sim, p, SK.Cook, hours);
      let left = hours * efficiency(sim, p, SK.Cook) * 9;
      for (const g of [G.Meat, G.Fish]) {
        const n = Math.min(left, st[g]);
        st[g] -= n;
        st[G.Dried] += n * (s.knows[T.pottery] ? 0.95 : 0.85);
        left -= n;
      }
      return NOTHING;
    }
    case A.Cook:
      practice(sim, p, SK.Cook, hours);
      if (s.knows[T.brewing] && st[G.Grain] > s.members.length * 20 && rng.chance(0.2)) {
        st[G.Grain] -= 3;
        for (const id of s.members) {
          const o = sim.people.get(id);
          if (o && rng.chance(0.2)) o.moodShift = Math.min(1, o.moodShift + 0.06);
        }
      }
      return NOTHING;
    case A.Herbs:
      practice(sim, p, SK.Heal, hours * 0.5);
      st[G.Herbs] += hours * 0.25 * efficiency(sim, p, SK.Heal);
      return NOTHING;
    case A.Heal: {
      practice(sim, p, SK.Heal, hours);
      const o = site.other;
      if (!o || !sim.people.has(o.id)) return NOTHING;
      let power = efficiency(sim, p, SK.Heal) * (p.known[T.medicine] ? 2 : 1) * (st[G.Herbs] >= 0.2 ? 1.5 : 1);
      if (p.known[T.antibiotics]) power *= 2;
      st[G.Herbs] = Math.max(0, st[G.Herbs] - 0.1 * hours);
      o.health = clamp01(o.health + 0.03 * power * hours);
      o.injury = Math.max(0, o.injury - 0.04 * power * hours);
      return NOTHING;
    }
    case A.Study:
      practice(sim, p, SK.Scholar, hours);
      return NOTHING;
    case A.Teach:
      practice(sim, p, SK.Teach, hours);
      return NOTHING;
    case A.Story:
    case A.Worship:
      practice(sim, p, SK.Ritual, hours);
      return NOTHING;
    case A.Govern:
      practice(sim, p, SK.Lead, hours);
      return NOTHING;
    case A.Experiment:
      practice(sim, p, SK.Craft, hours * 0.3);
      return NOTHING;
    default:
      return NOTHING;
  }
}

const LANDMARKS: number[] = [BT.Temple, BT.Library, BT.Monument, BT.Hospital, BT.Factory, BT.Market, BT.School, BT.Mill];

function completeBuilding(sim: Sim, p: Person, s: Settlement, b: Building): void {
  b.built = sim.day;
  const name = BUILDINGS[b.type].name.toLowerCase();
  sim.dirty.add(sim.world.idx(b.x, b.y));
  const only = s.buildings.filter((id) => sim.buildings.get(id)?.type === b.type && sim.buildings.get(id)!.progress >= 1).length === 1;
  const landmark = LANDMARKS.includes(b.type);
  if (landmark && only) {
    sim.chronicle.add(sim.day, 'settlement', b.type === BT.Monument || b.type === BT.Temple ? 2 : 1, `${s.name} completes its first ${name}.`, {
      x: b.x,
      y: b.y,
      settlementId: s.id,
    });
  }
  if (b.type !== BT.Field && (landmark || sim.rng.chance(0.25))) remember(sim, p, `Helped raise a ${name} in ${s.name}.`, 'work', 0.1);
}
