/**
 * Peoples and what they believe. Cultures start as the forager bands of 10,000 BCE, drift apart
 * once they are spread wide, and are worn down inside states that speak another tongue. Faiths
 * come in five kinds: the ancestral ways everyone starts with, temple cults raised by early
 * states, the teachings of prophets and of philosophers, and the secular creeds of the
 * industrial age. They spread along contact and by the weight of the state.
 */
import { createCulture, deityName, driftCulture, personName, placeName } from '../shared/names.ts';
import { START_YEAR } from '../shared/time.ts';
import type { FaithKind } from '../shared/world.ts';
import { EdgeKind } from './geo.ts';
import { Heap } from './heap.ts';
import { addNotable } from './people.ts';
import { round } from './settlements.ts';
import { T } from './techs.ts';
import type { World } from './world.ts';

const SALT_CULTURE = 51;
const SALT_SPLIT = 52;
const SALT_FAITH = 53;
const SALT_PROPHET = 54;
const SALT_CONVERT = 55;
const SALT_SCHISM = 56;
const SALT_TEMPLE = 57;

const STRENGTH: Record<FaithKind, number> = { ancestral: 0.15, temple: 0.4, philosophical: 0.6, prophetic: 1, secular: 0.5 };

/** The peoples of 10,000 BCE: one for every stretch of peopled land about two thousand kilometres across. */
export function firstPeoples(w: World): void {
  const geo = w.geo;
  const s = w.s;
  const best = new Map<number, number>();
  for (let p = 0; p < geo.P; p++) {
    if (!geo.pPeopled[p]) continue;
    const key = Math.floor((geo.pLon[p] + 180) / 20) * 100 + Math.floor((geo.pLat[p] + 90) / 16);
    const old = best.get(key);
    if (old === undefined || geo.pFert[p] * geo.pArea[p] > geo.pFert[old] * geo.pArea[old]) best.set(key, p);
  }
  const hearts = [...best.values()].sort((a, b) => a - b);
  const heap = new Heap(geo.P);
  const dist = new Float32Array(geo.P).fill(Infinity);
  hearts.forEach((p, i) => {
    const id = i + 1;
    const rng = w.rng(SALT_CULTURE, id);
    const culture = createCulture(rng, id, Math.floor(w.fixed(SALT_CULTURE, id) * 360), START_YEAR);
    s.cultures.push(culture);
    s.cultureMeta.push({ heart: p, lastSplit: START_YEAR, provinces: 0, pop: 0 });
    s.faiths.push({ id, name: `Old Ways of the ${culture.name}`, hue: (culture.hue + 40) % 360, kind: 'ancestral', founded: START_YEAR, founder: '', deity: deityName(rng, culture), followers: 0 });
    s.faithMeta.push({ kind: 'ancestral', zeal: 0.3, origin: p, parent: 0, provinces: 0, hailed: 0, lastSplit: START_YEAR });
    w.culture[p] = id;
    dist[p] = 0;
    heap.push(0, p);
  });
  // Each province joins the people whose heartland is the shortest walk away.
  while (heap.size) {
    const p = heap.pop();
    if (heap.key > dist[p]) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const q = geo.edgeTo[e];
      const kind = geo.edgeKind[e];
      if (!geo.pPeopled[q] || kind > EdgeKind.Coast) continue;
      const next = heap.key + geo.edgeKm[e] * (kind === EdgeKind.Coast ? 2 : 1 + geo.edgeRough[e]);
      if (next < dist[q]) {
        dist[q] = next;
        w.culture[q] = w.culture[p];
        heap.push(next, q);
      }
    }
  }
  for (let p = 0; p < geo.P; p++) {
    if (!geo.pPeopled[p]) continue;
    if (!w.culture[p]) {
      // Peopled islands out of reach of every heartland take the nearest people.
      let near = hearts[0];
      for (const h of hearts) if (w.km(h, p) < w.km(near, p)) near = h;
      w.culture[p] = w.culture[near];
    }
    w.faith[p] = w.culture[p];
  }
}

export function peoples(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  for (const m of s.cultureMeta) {
    m.provinces = 0;
    m.pop = 0;
  }
  const heartPop = new Float32Array(s.cultures.length);
  for (let p = 0; p < geo.P; p++) {
    const pop = w.pPop[p];
    if (pop < 1) continue;
    let c = w.culture[p];
    if (!c) {
      // Newly settled land speaks as its settlers do.
      for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1] && !c; e++) c = w.culture[geo.edgeTo[e]];
      if (!c) continue;
      w.culture[p] = c;
      if (!w.faith[p]) {
        let f = 0;
        for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1] && !f; e++) f = w.faith[geo.edgeTo[e]];
        w.faith[p] = f || w.faith[s.cultureMeta[c - 1].heart];
      }
    }
    const m = s.cultureMeta[c - 1];
    m.provinces++;
    m.pop += pop;
    if (pop > heartPop[c - 1]) {
      heartPop[c - 1] = pop;
      m.heart = p;
    }
    // Inside a state the ruling people's speech gains ground, faster once there are books and schools.
    const pol = w.polity(w.owner[p]);
    if (pol && pol.culture !== c && pol.culture) {
      if (w.culture2[p] !== pol.culture) {
        if (w.cshare[p] < 0.05) {
          w.culture2[p] = pol.culture;
          w.cshare[p] = 0.01;
          // Another minority already there gives way to the rulers' speech in time.
        } else w.cshare[p] = Math.max(0, w.cshare[p] - (dt / 900) * (0.5 + pol.stability));
      } else {
        const schooling = 1 + 2 * w.literacy[p] + (w.uses(p, T.printing) ? 1 : 0);
        w.cshare[p] += (dt / 900) * schooling * (0.5 + pol.stability);
      }
    }
    if (w.cshare[p] > 0.5) {
      const old = w.culture[p];
      w.culture[p] = w.culture2[p];
      w.culture2[p] = old;
      w.cshare[p] = 1 - w.cshare[p];
    }
  }
  // A people spread across many provinces drifts apart: the far end becomes a people of its own.
  const count = s.cultures.length;
  for (let i = 0; i < count; i++) {
    const m = s.cultureMeta[i];
    if (m.provinces < 36 || s.year - m.lastSplit < 600 || s.cultures.length >= 60000) continue;
    const hazard = (dt / 4000) * Math.min(4, m.provinces / 60);
    if (w.roll(SALT_SPLIT, i) >= hazard) continue;
    splitCulture(w, i + 1);
  }
}

function splitCulture(w: World, id: number): void {
  const geo = w.geo;
  const s = w.s;
  const m = s.cultureMeta[id - 1];
  let far = -1;
  let farKm = 0;
  for (let p = 0; p < geo.P; p++) {
    if (w.culture[p] !== id || w.pPop[p] < 1) continue;
    const km = w.km(m.heart, p) * (0.7 + 0.6 * w.fixed(SALT_SPLIT, p, id));
    if (km > farKm) {
      farKm = km;
      far = p;
    }
  }
  if (far < 0 || farKm < 250) return;
  const next = s.cultures.length + 1;
  const parent = s.cultures[id - 1];
  const child = driftCulture(w.rng(SALT_CULTURE, next), parent, next, s.year);
  s.cultures.push(child);
  s.cultureMeta.push({ heart: far, lastSplit: s.year, provinces: 0, pop: 0 });
  m.lastSplit = s.year;
  const want = Math.max(8, Math.floor(m.provinces * 0.4));
  const queue = [far];
  w.culture[far] = next;
  for (let i = 0; i < queue.length && queue.length < want; i++) {
    const p = queue[i];
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1] && queue.length < want; e++) {
      const q = geo.edgeTo[e];
      if (w.culture[q] !== id || geo.edgeKind[e] > EdgeKind.Coast) continue;
      w.culture[q] = next;
      queue.push(q);
    }
  }
  // States founded by the old people in the new people's land now belong to the new.
  for (const pid of s.alive) {
    const pol = s.polities[pid - 1];
    if (pol.culture === id && w.culture[pol.capital] === next) pol.culture = next;
  }
  w.log('milestone', 1, `The speech of the ${parent.name}${w.whereabouts(far)} has drifted so far that they are a people of their own: the ${child.name}.`, w.cellOfProvince(far));
}

export function addFaith(w: World, kind: FaithKind, name: string, founder: string, deity: string, origin: number, parent: number, zeal: number): number {
  const s = w.s;
  const id = s.faiths.length + 1;
  s.faiths.push({ id, name, hue: Math.floor(w.fixed(SALT_FAITH, id) * 360), kind, founded: s.year, founder, deity, followers: 0 });
  s.faithMeta.push({ kind, zeal, origin, parent, provinces: 0, hailed: 0, lastSplit: s.year });
  return id;
}

/** Gods of one place or one people, as against a faith or a creed meant for everyone. */
function local(kind: FaithKind): boolean {
  return kind === 'ancestral' || kind === 'temple';
}

export function faiths(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  const year = s.year;
  for (const f of s.faiths) f.followers = 0;
  for (const m of s.faithMeta) m.provinces = 0;
  let livingProphets = 0;
  let thinkers = 0;
  let secular = 0;

  // Where a prophet or a philosopher could find listeners.
  let crowd = 0;
  let schooled = 0;
  for (let p = 0; p < geo.P; p++) {
    const pop = w.pPop[p];
    if (pop < 1) continue;
    const f = w.faith[p];
    if (!f) continue;
    const share = w.faith2[p] ? w.fshare[p] : 0;
    s.faiths[f - 1].followers += pop * (1 - share);
    s.faithMeta[f - 1].provinces++;
    if (share > 0) s.faiths[w.faith2[p] - 1].followers += pop * share;
    const city = w.cityOf(p);
    if (city && city.pop >= 8000 && w.uses(p, T.writing)) crowd += city.pop;
    if (city && city.pop >= 20000 && w.uses(p, T.mathematics)) schooled += city.pop;

    // One neighbour a step, chosen by lot, presses its faith on this province.
    const deg = geo.edgeStart[p + 1] - geo.edgeStart[p];
    const pol = w.polity(w.owner[p]);
    let rival = 0;
    let push = 0;
    if (deg > 0) {
      const e = geo.edgeStart[p] + Math.floor(w.roll(SALT_CONVERT, p) * deg);
      const g = w.faith[geo.edgeTo[e]];
      if (g && g !== f && w.contact[e] > 0) {
        rival = g;
        push = dt * 0.03 * w.contact[e] * pull(w, g, p) * s.faithMeta[g - 1].zeal;
        // A faith that says it is for everyone sends people out to say so, and finds the readiest
        // ears among those whose gods are those of one place or one people.
        if (s.faithMeta[g - 1].kind === 'prophetic' && local(s.faithMeta[f - 1].kind)) push *= 4;
      }
    }
    // The state's faith presses harder than any neighbour.
    if (pol && pol.faith && pol.faith !== f) {
      const official = dt * 0.004 * (0.5 + 2.5 * pol.zeal) * pull(w, pol.faith, p);
      if (official > push) {
        rival = pol.faith;
        push = official;
      }
    }
    // Once such a faith has a foothold, believers bring in their neighbours and children.
    const second = w.faith2[p];
    if (second && s.faithMeta[second - 1].kind === 'prophetic' && local(s.faithMeta[f - 1].kind)) {
      w.fshare[p] += dt * 0.008 * s.faithMeta[second - 1].zeal * w.fshare[p] * (1 - w.fshare[p]);
    }
    if (rival) {
      const mine = pull(w, f, p);
      push *= 1 / (1 + mine * 2);
      if (w.faith2[p] === rival) w.fshare[p] = Math.min(1, w.fshare[p] + push);
      else if (w.fshare[p] < 0.06) {
        w.faith2[p] = rival;
        w.fshare[p] = Math.min(1, push);
        // Converts come from an older minority too; without this the first one shut out all others.
      } else w.fshare[p] = Math.max(0, w.fshare[p] - push);
    }
    if (w.faith2[p] && w.fshare[p] > 0.5) {
      const was = w.faith[p];
      w.faith[p] = w.faith2[p];
      w.faith2[p] = was;
      w.fshare[p] = 1 - w.fshare[p];
    }
  }
  for (let i = 0; i < s.faiths.length; i++) {
    const m = s.faithMeta[i];
    if (!m.provinces) continue;
    if (m.kind === 'prophetic') livingProphets++;
    if (m.kind === 'philosophical') thinkers++;
    if (m.kind === 'secular') secular++;
    // Great faiths are worth a line when they pass a twentieth and a seventh of all people.
    const share = s.faiths[i].followers / Math.max(1, s.worldPop);
    if (m.kind !== 'ancestral' && ((m.hailed === 0 && share > 0.05) || (m.hailed === 1 && share > 0.15))) {
      m.hailed++;
      w.log('faith', m.hailed === 2 ? 3 : 2, `${s.faiths[i].name} now counts ${round(s.faiths[i].followers)} followers, one in ${Math.round(1 / share)} of all people.`, w.cellOfProvince(m.origin));
    }
    if ((m.kind === 'prophetic' || m.kind === 'philosophical') && m.provinces >= 150 && year - m.lastSplit > (share > 0.3 ? 250 : 700) && w.roll(SALT_SCHISM, i) < dt / (share > 0.3 ? 300 : 1400)) schism(w, i + 1);
  }

  // Temple cults: an early state gathers its people's spirits under one roof.
  for (const pid of s.alive) {
    const pol = s.polities[pid - 1];
    if (!pol.faith || s.faithMeta[pol.faith - 1].kind !== 'ancestral' || pol.provinces < 2 || !w.uses(pol.capital, T.masonry)) continue;
    if (w.roll(SALT_TEMPLE, pid) >= dt / 250) continue;
    // A people has one temple faith: later states of the same speech take up the one that exists.
    let known = 0;
    for (let i = 0; i < s.faiths.length && !known; i++) if (s.faithMeta[i].kind === 'temple' && s.faithMeta[i].provinces > 0 && w.culture[s.faithMeta[i].origin] === pol.culture) known = i + 1;
    if (known) {
      pol.faith = known;
      continue;
    }
    const culture = s.cultures[pol.culture - 1];
    const deity = deityName(w.rng(SALT_TEMPLE, s.faiths.length + 1), culture);
    const id = addFaith(w, 'temple', `Temple of ${deity}`, pol.ruler, deity, pol.capital, pol.faith, 0.5);
    pol.faith = id;
    w.faith2[pol.capital] = w.faith[pol.capital];
    w.fshare[pol.capital] = 0.4;
    w.faith[pol.capital] = id;
    w.log('faith', pol.provinces >= 8 ? 2 : 1, `${pol.ruler} of ${pol.name} raises a temple to ${deity} in ${w.placeName(pol.capital)} and bids all the realm honour it.`, w.cellOfProvince(pol.capital));
  }

  // The more people already hold a faith meant for everyone, the fewer will follow a new voice.
  let held = 0;
  for (let i = 0; i < s.faiths.length; i++) if (s.faithMeta[i].kind === 'prophetic') held += s.faiths[i].followers;
  const open = 1 / (1 + 10 * (held / Math.max(1, s.worldPop)));
  if (crowd > 0 && w.roll(SALT_PROPHET, 1) < (dt / (livingProphets >= 6 ? 900 : 260)) * s.keeper.invention * open) prophet(w, crowd, 'prophetic');
  if (schooled > 0 && w.roll(SALT_PROPHET, 2) < (dt / (thinkers >= 4 ? 1200 : 450)) * s.keeper.invention) prophet(w, schooled, 'philosophical');
  if (secular < 2 && s.techFirst[T.factories] !== null && year - s.techFirst[T.factories]! > 20 && w.roll(SALT_PROPHET, 3) < dt / 40) prophet(w, schooled, 'secular');

  // A ruler may take up a faith for everyone while it is still the faith of a few at court:
  // one god, one law and one realm suit a throne.
  for (const pid of s.alive) {
    const pol = s.polities[pid - 1];
    const f = w.faith2[pol.capital];
    if (!f || f === pol.faith || w.owner[pol.capital] !== pid || s.faithMeta[f - 1].kind !== 'prophetic') continue;
    if (pol.faith && s.faithMeta[pol.faith - 1].kind === 'prophetic') continue;
    if (w.fshare[pol.capital] < 0.1 || w.roll(SALT_CONVERT + 200, pid) >= dt / 30) continue;
    pol.faith = f;
    if (pol.provinces >= 10) w.log('faith', pol.hailed ? 2 : 1, `The ruler of ${pol.name} takes up ${s.faiths[f - 1].name} and makes it the faith of the state.`, w.cellOfProvince(pol.capital));
  }

  // States follow their capital in the end.
  for (const pid of s.alive) {
    const pol = s.polities[pid - 1];
    const f = w.faith[pol.capital];
    if (!f || f === pol.faith || w.owner[pol.capital] !== pid) continue;
    if (w.roll(SALT_CONVERT + 100, pid) >= dt / 60) continue;
    pol.faith = f;
    if (pol.provinces >= 10 && s.faithMeta[f - 1].kind !== 'ancestral') w.log('faith', pol.hailed ? 2 : 1, `${pol.name} takes ${s.faiths[f - 1].name} as the faith of the state.`, w.cellOfProvince(pol.capital));
  }
}

/** How well a faith holds or wins people in a province. */
function pull(w: World, faith: number, p: number): number {
  const kind = w.s.faithMeta[faith - 1].kind;
  if (kind === 'secular') return w.literacy[p] > 0.5 ? 0.3 + 1.2 * w.ind[p] : 0.02;
  if (kind === 'ancestral') return w.uses(p, T.writing) ? 0.1 : STRENGTH.ancestral;
  return STRENGTH[kind];
}

function prophet(w: World, total: number, kind: FaithKind): void {
  const geo = w.geo;
  const s = w.s;
  const need = kind === 'prophetic' ? 8000 : 20000;
  const tech = kind === 'prophetic' ? T.writing : T.mathematics;
  let pick = w.roll(SALT_PROPHET, 10) * total;
  let where = -1;
  for (let p = 0; p < geo.P && where < 0; p++) {
    const city = w.cityOf(p);
    if (!city || city.pop < need || !w.uses(p, tech)) continue;
    if (kind === 'secular' && (w.literacy[p] < 0.4 || !w.uses(p, T.factories))) continue;
    pick -= city.pop;
    if (pick <= 0 || kind === 'secular') where = p;
  }
  if (where < 0) return;
  const culture = s.cultures[w.culture[where] - 1];
  const rng = w.rng(SALT_PROPHET, s.faiths.length + 1);
  const female = rng.chance(kind === 'prophetic' ? 0.15 : 0.1);
  const founder = personName(rng, culture, female);
  const city = w.cityOf(where)!;
  const cell = w.cityCell(city);
  let name: string;
  let deity = '';
  let deed: string;
  if (kind === 'prophetic') {
    deity = deityName(rng, culture);
    name = rng.pick([`Way of ${founder}`, `${deity}ism`, `Covenant of ${deity}`, `Children of ${deity}`, `Path of ${deity}`]);
    deed = `preached ${name} in ${city.name}`;
    w.log('faith', 2, `In ${city.name} the prophet ${founder} preaches that ${deity} alone is to be worshipped; ${name} begins.`, cell);
  } else if (kind === 'philosophical') {
    const root = placeName(rng, culture).split(' ')[0];
    name = rng.pick([`School of ${founder}`, `Teaching of ${founder}`, `${root} Way`]);
    deed = `founded the ${name} in ${city.name}`;
    w.log('faith', 2, `${founder} gathers pupils in ${city.name} and teaches how to live well without asking the gods; the ${name} begins.`, cell);
  } else {
    name = rng.pick(['Civic Creed', 'Free Thought', 'Reasoned Life', 'Common Cause', 'Open Society']);
    if (s.faiths.some((f) => f.name === name)) name = `New ${name}`;
    deed = `wrote the founding book of the ${name}`;
    w.log('faith', 2, `${founder} of ${city.name} publishes a creed with no gods in it at all: the ${name}.`, cell);
  }
  const id = addFaith(w, kind, name, founder, deity, where, w.faith[where], kind === 'prophetic' ? 0.7 + 0.6 * rng.next() : 0.6);
  addNotable(w, { name: founder, female, role: kind === 'prophetic' ? 'prophet' : 'scholar', age: rng.range(28, 50), cell, polity: w.owner[where], deed });
  w.faith2[where] = w.faith[where];
  w.fshare[where] = 0.45;
  w.faith[where] = id;
}

/** A wide faith splits: the provinces furthest from where it began go their own way. */
function schism(w: World, id: number): void {
  const geo = w.geo;
  const s = w.s;
  const m = s.faithMeta[id - 1];
  let far = -1;
  let farKm = 0;
  for (let p = 0; p < geo.P; p++) {
    if (w.faith[p] !== id || w.pPop[p] < 1000) continue;
    const km = w.km(m.origin, p) * (0.6 + 0.8 * w.fixed(SALT_SCHISM, p, id));
    if (km > farKm) {
      farKm = km;
      far = p;
    }
  }
  if (far < 0 || farKm < 600) return;
  m.lastSplit = s.year;
  const old = s.faiths[id - 1];
  const east = geo.pLon[far] - geo.pLon[m.origin];
  const north = geo.pLat[far] - geo.pLat[m.origin];
  const side = Math.abs(east) > Math.abs(north) ? (east > 0 ? 'Eastern' : 'Western') : north > 0 ? 'Northern' : 'Southern';
  const root = old.name.replace(/^((Eastern|Western|Northern|Southern|Reformed|Strict|Free) )+/, '');
  const name = [side, 'Reformed', 'Strict', 'Free', `Strict ${side}`, `Free ${side}`].map((word) => `${word} ${root}`).find((taken) => !s.faiths.some((f) => f.name === taken));
  if (!name) return;
  const child = addFaith(w, m.kind, name, old.founder, old.deity, far, id, Math.min(1.4, m.zeal * 1.1));
  const want = Math.floor(m.provinces * 0.35);
  const queue = [far];
  w.faith[far] = child;
  for (let i = 0; i < queue.length && queue.length < want; i++) {
    const p = queue[i];
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1] && queue.length < want; e++) {
      const q = geo.edgeTo[e];
      if (w.faith[q] !== id) continue;
      w.faith[q] = child;
      queue.push(q);
    }
  }
  for (const pid of s.alive) {
    const pol = s.polities[pid - 1];
    if (pol.faith === id && w.faith[pol.capital] === child) pol.faith = child;
  }
  w.log('faith', 2, `${old.name} splits: the faithful${w.whereabouts(far)} break away as ${name}.`, w.cellOfProvince(far));
}
