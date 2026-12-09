/**
 * Local colour. When the chronicle has been quiet for a while it looks in on one place and says
 * what life there is like, from what that place really knows, eats and suffers. These entries
 * are importance 1 and change nothing: they read the world and write one line.
 */
import { futureColour, modern } from './future.ts';
import { round } from './settlements.ts';
import { T } from './techs.ts';
import type { World } from './world.ts';

const SALT_COLOUR = 96;

/** Years of silence before the chronicle looks in on somewhere. */
function quiet(year: number): number {
  if (year < -4000) return 120;
  if (year < 1) return 40;
  if (year < 1500) return 15;
  if (year < 1900) return 6;
  return 3;
}

export function colour(w: World): void {
  const s = w.s;
  if (s.tokens < 1 || s.year - s.lastEvent < quiet(s.year)) return;
  const geo = w.geo;
  // A few tries at a place with enough people in it to have a story.
  let p = -1;
  for (let k = 0; k < 6 && p < 0; k++) {
    const q = Math.floor(w.roll(SALT_COLOUR, k) * geo.P);
    if (w.pPop[q] >= 300) p = q;
  }
  if (p < 0) return;
  // After today the new ways crowd out most of the old talk.
  const later = modern(w) ? futureColour(w, p) : [];
  const lines = later.length ? later : say(w, p);
  if (lines.length === 0) return;
  const text = lines[Math.floor(w.roll(SALT_COLOUR, p, 1) * lines.length)];
  w.log('milestone', 1, text, w.cellOfProvince(p));
}

/** Everything true enough to say about a province right now. */
function say(w: World, p: number): string[] {
  const s = w.s;
  const year = s.year;
  const place = w.placeName(p);
  const where = w.whereabouts(p);
  const folk = w.culture[p] ? s.cultures[w.culture[p] - 1].name : 'people';
  const city = w.cityOf(p);
  const people = round(w.pPop[p]);
  const lines: string[] = [];
  const pol = w.polity(w.owner[p]);

  if (s.wild) {
    if (w.ashUntil[p] > year) return [`Nothing grows right at ${place}${where}. Children are told not to drink from the old wells.`];
    if (w.darkUntil[p] > year && w.uses(p, T.farming)) lines.push(`At ${place}${where} people quarry the great old buildings for stone to pen their goats.`, `The ${folk} of ${place} still sing of what their forebears could do, and few of them believe it.`);
  }
  if (w.famineUntil[p] > year) lines.push(`Hunger at ${place}${where}: the ${folk} eat their seed corn and bury their old.`);
  if (w.plagueUntil[p] > year) lines.push(`Sickness is in ${place}${where}. Those who can leave have left.`);
  if (w.warUntil[p] > year) lines.push(`Armies have crossed ${place}${where} again, and the ${folk} hide what grain they have.`);
  if (lines.length) return lines;

  if (!w.uses(p, T.farming) && !w.uses(p, T.herding)) {
    lines.push(`The ${folk}${where} follow the herds and the seasons as their grandparents did, about ${people} of them.`);
    lines.push(`A good year for the ${folk}${where}: the bands meet, trade flint and shells, and marry off their young.`);
    if (w.uses(p, T.boats)) lines.push(`The ${folk}${where} fish from boats and smoke the catch for winter.`);
    return lines;
  }
  if (!w.uses(p, T.farming)) {
    lines.push(`The herders${where} move their animals to summer pasture, ${people} people and many times as many beasts.`);
    return lines;
  }
  if (w.uses(p, T.internet) && w.net[p] > 0.3) {
    lines.push(`At ${place} ${Math.round(w.net[p] * 100)} households in a hundred are on the network, and the young no longer ask the old for directions.`);
  } else if (w.uses(p, T.electricity) && w.elec[p] > 0.3) {
    lines.push(`Electric light reaches ${Math.round(w.elec[p] * 100)} homes in a hundred at ${place}${where}; evenings are longer than they were.`);
  } else if (w.uses(p, T.factories) && w.ind[p] > 0.2) {
    lines.push(`The mills of ${place} take in country people every week. Chimneys stand where there were orchards.`);
  } else if (w.uses(p, T.railways) && w.rail[p] > 0.3) {
    lines.push(`The railway has changed ${place}${where}: grain that took a week to reach market now takes a day.`);
  } else if (w.uses(p, T.printing)) {
    lines.push(`A press at ${place} prints almanacs and prayers, and more of the ${folk} learn their letters each year.`);
  } else if (w.uses(p, T.iron)) {
    lines.push(`Smiths at ${place}${where} sell iron hoes and axes; the forest edge moves back a little every year.`);
  } else if (w.uses(p, T.plough)) {
    lines.push(`Oxen plough the fields of ${place}${where}. A family with a team eats better than one without.`);
  } else if (w.uses(p, T.pottery)) {
    lines.push(`The ${folk} of ${place}${where} store the harvest in fired jars against the lean months.`);
  } else {
    lines.push(`The ${folk}${where} sow and reap by hand at ${place}, ${people} people where a few bands once roamed.`);
  }
  if (city && city.pop >= 2000 && !city.ruined) lines.push(`Market day in ${city.name}: ${round(city.pop)} people live there now, and country folk walk in before dawn to sell.`);
  if (pol && pol.capital !== p && w.days[p] < 1e8) lines.push(`The tax collectors of ${pol.name} come to ${place} after the harvest, ${Math.max(1, Math.round(w.days[p]))} days from the capital.`);
  if (w.uses(p, T.irrigation)) lines.push(`The canals at ${place}${where} are cleared before the flood, every household sending hands.`);
  if (w.harvest[p] > 1.08) lines.push(`A fat harvest at ${place}${where}: weddings are held and debts forgiven.`);
  return lines;
}
