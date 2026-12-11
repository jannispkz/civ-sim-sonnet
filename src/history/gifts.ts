/**
 * Gifts: the user hands a people an art, or sends someone great among them. The powers in
 * gods.ts only add the name of the place; the rules are here.
 *
 * Teaching goes through the engine's own learning call, so the usual spreading carries an art on
 * from the place. A great person is a real notable of the world; what they do goes through what
 * the engine already has: ideas ripen faster (knowledge.ts), a state is stronger and picks a war
 * (polity.ts), a faith presses on its neighbours (culture.ts). `greats` runs every step, and
 * says again when they die what they left behind.
 */
import { GREATNESS, TEACH_ARTS } from '../shared/acts.ts';
import { TODAY } from '../shared/time.ts';
import { deityName, personName } from '../shared/names.ts';
import type { ActPreview, Greatness, Technique, TeachOption } from '../shared/world.ts';
import { addFaith } from './culture.ts';
import { recomputeCapacity, refreshUse, seedField } from './field.ts';
import { EdgeKind } from './geo.ts';
import { firstByHand, ripeIdeas } from './knowledge.ts';
import { addNotable } from './people.ts';
import { answered, callAllies } from './coalitions.ts';
import { startWar, weakestNeighbour } from './polity.ts';
import { group, round } from './settlements.ts';
import { T, TECHS, FUTURE_TECH } from './techs.ts';
import { shut, unsteered } from './wild.ts';
import type { Polity, Sent, World } from './world.ts';

/** People a place needs before it can be taught or sent anyone: the few who live there are too few to teach. */
const MIN_PEOPLE = 20;
const SALT_GREAT = 505;

// ---------------------------------------------------------------- words and places

/** "a, b and c". */
export function joined(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

export function art(t: number): string {
  return TECHS[t].name.replace(/-/g, ' ');
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The province a cell is in, or -1 for the sea and the ice. */
export function provinceAt(w: World, cell: number): number {
  const l = w.geo.landOf[cell];
  return l < 0 ? -1 : w.geo.prov[l];
}

// ---------------------------------------------------------------- teaching

/** What a place lacks of what an art rests on, in the order to teach it: the art itself is last. Empty if the place has it. */
export function teachChain(w: World, p: number, t: number): number[] {
  const out: number[] = [];
  const visit = (i: number): void => {
    if (w.has(p, i) || out.includes(i)) return;
    for (const need of TECHS[i].needs) visit(need);
    out.push(i);
  };
  visit(t);
  return out;
}

/** The crops the people there could be handed: the wild ones of the place and what farmers nearest to them grow that grows there too. */
function seedFor(w: World, p: number): number {
  const geo = w.geo;
  let best = -1;
  let near = Infinity;
  for (let q = 0; q < geo.P; q++) {
    if (!w.has(q, T.farming) || w.pPop[q] < MIN_PEOPLE || !(w.crops[q] & geo.pCropOk[p])) continue;
    const d = w.km(p, q);
    if (d < near) {
      near = d;
      best = q;
    }
  }
  return geo.pWildCrops[p] | (best >= 0 ? w.crops[best] & geo.pCropOk[p] : 0);
}

/** The first herd: a beast that runs wild there, or failing one the nearest herders' first. */
function stockFor(w: World, p: number): number {
  const geo = w.geo;
  const wild = geo.pWildBeasts[p];
  if (wild) return wild & -wild;
  let best = -1;
  let near = Infinity;
  for (let q = 0; q < geo.P; q++) {
    if (!w.has(q, T.herding) || !w.beasts[q] || w.pPop[q] < MIN_PEOPLE) continue;
    const d = w.km(p, q);
    if (d < near) {
      near = d;
      best = q;
    }
  }
  return best >= 0 ? w.beasts[best] & -w.beasts[best] : 0;
}

/** Why a technique would lie idle in a province, once learnt, or null. */
function idle(w: World, p: number, t: number, beasts: number): string | null {
  const tech = TECHS[t];
  const geo = w.geo;
  if (tech.beasts && !(beasts & tech.beasts)) return t === T.herding ? 'there are no animals there to keep' : 'the animals it needs are not kept there';
  if (tech.ores && !(w.ores[p] & tech.ores)) return 'the ore or the clay it needs is not found there';
  if (tech.water === 1 && !(geo.pCoast[p] === 1 || geo.pRiver[p] >= 2)) return 'it needs a coast or a big river';
  if (tech.water === 2 && geo.pRiver[p] < 1) return 'it needs a river';
  if (tech.income && w.income[p] < tech.income) return 'the people there are too poor to afford it';
  return null;
}

/** Why an art cannot be given to the people of a cell, or null. */
export function teachRefusal(w: World, cell: number, tech: Technique): string | null {
  const s = w.s;
  const p = provinceAt(w, cell);
  if (p < 0) return 'That is not land. Choose a place where people live.';
  if (w.pPop[p] < MIN_PEOPLE) return 'Hardly anyone lives there. Choose a place with people to teach.';
  const t = T[tech];
  if (t === undefined) return 'Choose what to teach.';
  if (w.has(p, t)) return `The people there already know how to ${TECHS[t].did}.`;
  if (s.wild && shut(w, t)) return 'Wreckage fills the sky. Nothing can be taught that needs the heavens until it clears.';
  const chain = teachChain(w, p, t);
  if (!unsteered(w) && s.year < TODAY && chain.some((i) => i >= FUTURE_TECH)) return 'That belongs to a future that has not come: nobody could use it yet.';
  if (chain.length > TEACH_ARTS) return `It rests on ${chain.length - 1} arts these people lack (${joined(chain.slice(0, -1).map(art))}). One gift teaches at most ${TEACH_ARTS} arts in all: give them something nearer first.`;
  let beasts = w.beasts[p];
  if (chain.includes(T.farming) && seedFor(w, p) === 0) return 'Nothing they could sow grows there, and no farmers are near enough to lend seed.';
  if (chain.includes(T.herding)) {
    const stock = stockFor(w, p);
    if (stock === 0) return 'There are no animals there, and no herders anywhere near, to start a herd from.';
    beasts |= stock;
  }
  const why = idle(w, p, t, beasts);
  if (why) return `They could learn it, but it would lie idle there: ${why}.`;
  return null;
}

/** The techniques the people at a cell lack, with what each takes. Lost arts first, then those never made, then the rest. */
export function teachOptions(w: World, cell: number): TeachOption[] {
  const s = w.s;
  const p = provinceAt(w, cell);
  if (p < 0) return [];
  const out: TeachOption[] = [];
  for (const tech of TECHS) {
    if (w.has(p, tech.index)) continue;
    const chain = teachChain(w, p, tech.index);
    const status = s.wild?.lost[tech.index] ? 'lost' : s.techFirst[tech.index] === null ? 'never' : 'known';
    out.push({ tech: tech.name, status, also: chain.slice(0, -1).map((i) => TECHS[i].name), reason: teachRefusal(w, cell, tech.name) });
  }
  const rank = { lost: 0, never: 1, known: 2 };
  return out.sort((a, b) => rank[a.status] - rank[b.status] || T[a.tech] - T[b.tech]);
}

interface Gave {
  title: string;
  deed: string;
  lasts: string[];
  cell: number;
}

export function teach(w: World, act: { cell: number; tech: Technique }, where: string): Gave {
  const s = w.s;
  const p = provinceAt(w, act.cell);
  const t = T[act.tech];
  const chain = teachChain(w, p, t);
  const seed = chain.includes(T.farming) ? seedFor(w, p) : 0;
  const stock = chain.includes(T.herding) ? stockFor(w, p) : 0;
  const never: string[] = [];
  const back: string[] = [];
  for (const i of chain) {
    w.learn(p, i);
    if (s.techFirst[i] === null) {
      firstByHand(w, i);
      s.techFirst[i] = s.year;
      never.push(art(i));
    }
    if (s.wild?.lost[i]) {
      s.wild.lost[i] = 0;
      back.push(art(i));
    }
  }
  w.crops[p] |= seed;
  w.beasts[p] |= stock;
  refreshUse(w, p);
  if (chain.includes(T.farming)) {
    recomputeCapacity(w, p);
    seedField(w, p);
  }
  const also = chain.slice(0, -1).map(art);
  const lasts = [];
  if (also.length) lasts.push(`It also taught them: ${joined(also)}.`);
  if (never.length) lasts.push(`Nobody in the world had worked out ${joined(never)} before.`);
  if (back.length) lasts.push(`The world had forgotten ${joined(back)}.`);
  lasts.push(`From ${where} it will spread along the roads and sea lanes as any new art does.`);
  return { title: `${capital(art(t))} given to ${where}`, deed: `You taught the people of ${where} how to ${TECHS[t].did}.`, lasts, cell: act.cell };
}

/** What the card says about a gift, from the world as it stands. */
export function previewTeach(w: World, act: { cell: number; tech?: Technique }, preview: ActPreview): void {
  const p = provinceAt(w, act.cell);
  if (p < 0 || !act.tech) return;
  const t = T[act.tech];
  if (t === undefined || w.has(p, t)) return;
  const chain = teachChain(w, p, t);
  const also = chain.slice(0, -1).map(art);
  if (also.length) preview.notes.push(`It also teaches: ${joined(also)}.`);
  const s = w.s;
  if (s.wild?.lost[t]) preview.notes.push('It is a lost art: the world once had it and forgot.');
  else if (s.techFirst[t] === null) preview.notes.push('The world has never made it. This would be the first time.');
  preview.notes.push(`${chain.length} ${chain.length === 1 ? 'art' : 'arts'} in all, of at most ${TEACH_ARTS} for one gift.`);
}

// ---------------------------------------------------------------- sending someone great

const OWNER = (w: World, p: number): Polity | undefined => w.polity(w.owner[p]);

export function sendRefusal(w: World, cell: number, role: Greatness): string | null {
  const p = provinceAt(w, cell);
  if (p < 0) return 'That is not land. Choose a place where people live.';
  if (w.pPop[p] < MIN_PEOPLE) return 'Hardly anyone lives there. Someone great needs a people to be born among.';
  if (role !== 'genius' && role !== 'conqueror' && role !== 'prophet') return 'Choose who to send: a genius, a conqueror or a prophet.';
  if (role === 'conqueror') {
    const pol = OWNER(w, p);
    if (!pol || pol.ended) return 'A conqueror needs a state to lead. Choose land that a state holds.';
  }
  return null;
}

function reachOf(w: World, p: number): number[] {
  const geo = w.geo;
  const near = new Set<number>();
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (geo.edgeKind[e] <= EdgeKind.Coast) near.add(geo.edgeTo[e]);
  return [p, ...[...near].sort((a, b) => a - b)];
}

export function send(w: World, act: { cell: number; role: Greatness }, salt: number, where: string): Gave {
  const s = w.s;
  const p = provinceAt(w, act.cell);
  const culture = s.cultures[Math.max(1, w.culture[p]) - 1];
  const rng = w.rng(salt, 1);
  const role = act.role;
  const female = rng.chance(role === 'conqueror' ? 0.1 : role === 'prophet' ? 0.15 : 0.2);
  const name = personName(rng, culture, female);
  const city = w.cityOf(p);
  const cell = city ? w.cityCell(city) : act.cell;
  const age = role === 'genius' ? rng.range(26, 38) : role === 'conqueror' ? rng.range(28, 38) : rng.range(30, 44);
  const entry: Sent = { id: 0, role, home: where, province: p, reach: reachOf(w, p), polity: 0, faith: 0, start: 0, wars: 0, gave: [], told: false };
  (s.sent ??= []).push(entry);
  /** Someone sent lives long enough for what they do to be seen. */
  const long = <R extends { dies: number }>(record: R): R => {
    record.dies = Math.max(record.dies, s.year + GREATNESS.life + GREATNESS.lifeMore * rng.next());
    return record;
  };
  const lasts: string[] = [];
  let deed = '';

  if (role === 'genius') {
    deed = `You sent ${name}, a mind the like of which comes once in a thousand years, to ${where}.`;
    const record = long(addNotable(w, { name, female, role: 'inventor', age, cell, polity: w.owner[p], deed: `was sent a gift of genius, and thought of what others had not` }));
    entry.id = record.id;
    lasts.push(`While they live, ${where} thinks of what it is ready for far sooner than it would have, and so, now and then, do the ${group(entry.reach.length - 1)} provinces next door.`);
  } else if (role === 'conqueror') {
    const pol = OWNER(w, p)!;
    deed = `You sent ${name}, a born conqueror, to ${where}. ${pol.name} takes them for its ruler.`;
    const record = long(addNotable(w, { name, female, role: 'general', age, cell, polity: pol.id, deed: `took command of ${pol.name} and marched` }));
    entry.id = record.id;
    entry.polity = pol.id;
    entry.start = provincesOf(w, pol);
    // The old ruler steps aside; the new one is the state's ruler until they die.
    if (pol.rulerId) w.s.notables[pol.rulerId - 1].dies = Math.min(w.s.notables[pol.rulerId - 1].dies, s.year);
    pol.ruler = name;
    pol.rulerId = record.id;
    pol.rulerDies = record.dies;
    pol.martial = 1;
    pol.admin = Math.max(pol.admin, 0.6);
    pol.drive = GREATNESS.conquerorPower;
    pol.stability = Math.max(pol.stability, 0.7);
    pol.exhaustion = 0;
    const foe = weakestNeighbour(w, pol, false);
    if (foe) {
      const war = startWar(w, pol, foe, 0, pol.pop >= 0.03 * s.worldPop && foe.pop >= 0.03 * s.worldPop, undefined, { by: 'conqueror', leader: name });
      if (war) callAllies(w, war, pol, foe);
      entry.wars++;
      lasts.push(`${pol.name} is ${Math.round((GREATNESS.conquerorPower - 1) * 100)} percent stronger in war while they live, and goes to war with ${foe.name} at once.`);
    } else lasts.push(`${pol.name} is ${Math.round((GREATNESS.conquerorPower - 1) * 100)} percent stronger in war while they live. It has no rival next door to march on, so it reaches for open land and picks a war when one appears.`);
  } else {
    const here = w.faith[p];
    const meta = here ? s.faithMeta[here - 1] : undefined;
    let faith: number;
    if (here && meta && meta.kind === 'prophetic' && meta.provinces > 0) {
      faith = here;
      meta.zeal = Math.min(1.4, meta.zeal + 0.3);
      w.faith2[p] = 0;
      w.fshare[p] = 0;
      const old = s.faiths[here - 1].name;
      deed = `You sent ${name}, a prophet, to ${where}, where they take up ${old} and preach it as it has never been preached.`;
      lasts.push(`${old} gains in zeal, and while its prophet lives it presses outward from ${where}, province by province, up to ${group(GREATNESS.prophetKm)} km away.`);
    } else {
      const deity = deityName(rng, culture);
      const faithName = rng.pick([`Way of ${name}`, `${deity}ism`, `Covenant of ${deity}`, `Children of ${deity}`, `Path of ${deity}`]);
      faith = addFaith(w, 'prophetic', faithName, name, deity, p, here, 0.8 + 0.5 * rng.next());
      w.faith2[p] = here;
      w.fshare[p] = here ? 0.45 : 0;
      w.faith[p] = faith;
      deed = `You sent ${name}, a prophet, to ${where}. They preach that ${deity} alone is to be worshipped, and ${faithName} begins.`;
      lasts.push(`While its prophet lives, ${faithName} presses outward from ${where}, province by province, up to ${group(GREATNESS.prophetKm)} km away, and spreads on from there as any faith does.`);
    }
    entry.faith = faith;
    const record = long(addNotable(w, { name, female, role: 'prophet', age, cell, polity: w.owner[p], deed: `preached ${s.faiths[faith - 1].name} in ${where}` }));
    entry.id = record.id;
  }
  const title = role === 'genius' ? `A genius sent to ${where}` : role === 'conqueror' ? `A conqueror sent to ${where}` : `A prophet sent to ${where}`;
  return { title, deed, lasts, cell };
}

export function provincesOf(w: World, pol: Polity): number {
  let n = 0;
  for (let p = 0; p < w.geo.P; p++) if (w.owner[p] === pol.id) n++;
  return n;
}

/** What the card says about a great person, from the world as it stands. */
export function previewSend(w: World, act: { cell: number; role?: Greatness }, preview: ActPreview): void {
  const p = provinceAt(w, act.cell);
  if (p < 0) return;
  const role = act.role;
  if (role === 'genius') {
    const ripe = ripeIdeas(w, p);
    preview.notes.push(ripe.length ? `${ripe.length} ${ripe.length === 1 ? 'idea is' : 'ideas are'} ripe to be thought of at ${preview.where} now: ${joined(ripe.slice(0, 4).map(art))}${ripe.length > 4 ? ` and ${ripe.length - 4} more` : ''}.` : `Nothing is ripe to be thought of at ${preview.where} yet. The genius pays off only as it grows.`);
  } else if (role === 'conqueror') {
    const pol = OWNER(w, p);
    if (!pol) return;
    const foe = weakestNeighbour(w, pol, false);
    preview.notes.push(`${pol.name} takes them for its ruler and is ${Math.round((GREATNESS.conquerorPower - 1) * 100)} percent stronger in war while they live.`);
    preview.notes.push(foe ? `It goes to war at once with its weakest neighbour, ${foe.name}.` : 'It has no neighbour to fight. It will reach for open land and pick a war when one appears.');
  } else if (role === 'prophet') {
    const here = w.faith[p];
    const meta = here ? w.s.faithMeta[here - 1] : undefined;
    preview.notes.push(here && meta && meta.kind === 'prophetic' && meta.provinces > 0 ? `${w.s.faiths[here - 1].name} is the faith there: they take it up and preach it harder.` : `They found a new faith there${here ? `, beside ${w.s.faiths[here - 1].name}` : ''}, and press it outward while they live.`);
  }
}

// ---------------------------------------------------------------- while they live

/** Every step: what the great people sent do with their days, and a word when they die. */
export function greats(w: World, dt: number): void {
  const s = w.s;
  for (const g of s.sent ?? []) {
    if (g.told) continue;
    const person = s.notables[g.id - 1];
    if (!s.living.includes(g.id)) {
      farewell(w, g, person.name, person.cell);
      g.told = true;
      continue;
    }
    if (g.role === 'conqueror') lead(w, g);
    else if (g.role === 'prophet') preach(w, g, dt);
  }
}

function lead(w: World, g: Sent): void {
  const s = w.s;
  const pol = s.polities[g.polity - 1];
  if (pol.ended || pol.provinces <= 0) return;
  pol.drive = GREATNESS.conquerorPower;
  pol.martial = 1;
  pol.stability = Math.max(pol.stability, 0.65);
  pol.exhaustion = Math.min(pol.exhaustion, 0.3);
  if (pol.wars.length > 0) return;
  const foe = weakestNeighbour(w, pol, true);
  if (!foe) return;
  const war = startWar(w, pol, foe, 0, pol.pop >= 0.03 * s.worldPop && foe.pop >= 0.03 * s.worldPop, undefined, { by: 'conqueror', leader: s.notables[g.id - 1].name });
  const help = war ? answered(callAllies(w, war, pol, foe), pol, foe) : '';
  w.log('war', 2, `${s.notables[g.id - 1].name} leads ${pol.name} to war with ${foe.name}${g.wars ? ' once more' : ''}.${help}`, w.cellOfProvince(pol.capital));
  g.wars++;
}

/**
 * The prophet's faith presses on every province next to one that holds it, as a neighbour's faith
 * does, out to `prophetKm` from home. Each province won carries the preaching one step further.
 */
function preach(w: World, g: Sent, dt: number): void {
  const geo = w.geo;
  const f = g.faith;
  const count = g.reach.length;
  const push = dt * GREATNESS.prophetPush;
  // Home first: where the prophet preaches, the old faith wanes.
  for (let i = 0; i < count; i++) {
    const q = g.reach[i];
    if (w.pPop[q] < 1) continue;
    if (w.faith[q] === f) {
      if (w.faith2[q]) w.fshare[q] = Math.max(0, w.fshare[q] - push);
      continue;
    }
    if (w.faith2[q] === f) w.fshare[q] += push;
    else if (w.fshare[q] > push) w.fshare[q] -= push;
    else {
      // The faith crowds out whatever other faith was gaining ground there.
      w.faith2[q] = f;
      w.fshare[q] = push;
    }
    if (w.fshare[q] > 0.5 && w.faith2[q] === f) {
      const old = w.faith[q];
      w.faith[q] = f;
      w.faith2[q] = old;
      w.fshare[q] = 1 - w.fshare[q];
      if (w.roll(SALT_GREAT, q, g.id) < 0.5) w.log('faith', 1, `${w.s.faiths[f - 1].name} wins the people of ${w.placeName(q)}.`, w.cellOfProvince(q));
      // The next ring: neighbours of the province just won, near enough to home.
      for (let e = geo.edgeStart[q]; e < geo.edgeStart[q + 1]; e++) {
        const r = geo.edgeTo[e];
        if (geo.edgeKind[e] <= EdgeKind.Coast && !g.reach.includes(r) && w.km(g.province, r) <= GREATNESS.prophetKm) g.reach.push(r);
      }
    }
  }
}

function farewell(w: World, g: Sent, name: string, cell: number): void {
  const s = w.s;
  if (g.role === 'genius') {
    const home = g.home;
    w.log('person', 2, g.gave.length ? `${name} of ${home} dies. In their time ${group(g.gave.length)} ${g.gave.length === 1 ? 'art was' : 'arts were'} thought of in the lands around: ${joined(g.gave)}.` : `${name} of ${home} dies. Nothing came of their gift: the place was never ready for what they might have thought of.`, cell);
  } else if (g.role === 'conqueror') {
    const pol = s.polities[g.polity - 1];
    if (pol.drive) delete pol.drive;
    const now = pol.ended ? 0 : provincesOf(w, pol);
    const gain = now - g.start;
    w.log('person', 2, pol.ended ? `${name} dies, and ${pol.name}, which they led through ${g.wars} ${g.wars === 1 ? 'war' : 'wars'}, no longer stands.` : `${name} dies. ${pol.name} holds ${group(now)} provinces now, ${gain === 0 ? 'as many as' : gain > 0 ? `${group(gain)} more than` : `${group(-gain)} fewer than`} when they took command, after ${g.wars} ${g.wars === 1 ? 'war' : 'wars'}.`, cell);
  } else {
    const faith = s.faiths[g.faith - 1];
    const meta = s.faithMeta[g.faith - 1];
    w.log('person', 2, meta.provinces > 0 ? `${name} dies. ${faith.name} lives on: ${round(faith.followers)} follow it, in ${group(meta.provinces)} ${meta.provinces === 1 ? 'province' : 'provinces'}.` : `${name} dies, and ${faith.name} dies with them: nobody follows it any more.`, cell);
  }
}
