/**
 * How people live in each province: how many are born and die, how many live in towns, what
 * they earn, how long they live, what they own. Slow quantities that follow what the province
 * knows and trades, each with its own lag.
 */
import type { Government } from '../shared/world.ts';
import { gardens, recomputeCapacity, refreshUse } from './field.ts';
import { catchUp, increase, longevity, modern as isModern, prosperity, since, wantedBirths } from './future.ts';
import { clamp, log10, pow, ramp } from './math.ts';
import { slumpOf } from './money.ts';
import { COAL, OIL, T } from './techs.ts';
import { unsteered, wildHarvest, wildLand } from './wild.ts';
import type { World } from './world.ts';

const SALT_INSTITUTIONS = 97;

/** Customs as open as this hold no industry back. */
const OPEN = 0.6;
/** How fast customs change in a year where all read, all trade and the rulers will it. */
const LEARN_CUSTOMS = 0.1;
/** Governments that answer to those they govern. */
const FREE: Government[] = ['republic', 'democracy', 'federation'];
/** The bit of `World.crops` that stands for rice. */
const RICE = 2;

// Technique numbers as plain constants, and the test for one as a small function of two
// numbers: the loop below runs for every province at every step, and written this way the
// engine compiles it to straight arithmetic.
const K_FARMING = T.farming;
const K_HERDING = T.herding;
const K_FACTORIES = T.factories;
const K_ELECTRICITY = T.electricity;
const K_RADIO = T.radio;
const K_AUTOMOBILE = T.automobile;
const K_MASONRY = T.masonry;
const K_WRITING = T.writing;
const K_COINAGE = T.coinage;
const K_ROADS = T.roads;
const K_PAPER = T.paper;
const K_PRINTING = T.printing;
const K_BANKING = T.banking;
const K_RAILWAYS = T.railways;
const K_COMPUTING = T.computing;
const K_CONTAINERS = T.containers;
const K_AI = T.ai;
const K_OIL = T.oil;
const K_SCIENCE = T.science;
const K_GERM_THEORY = T['germ-theory'];
const K_ANTIBIOTICS = T.antibiotics;
const K_AQUEDUCTS = T.aqueducts;
const K_FERTILISER = T.fertiliser;
const K_OCEAN_NAVIGATION = T['ocean-navigation'];
const K_STEAM = T.steam;
const K_TELEPHONE = T.telephone;
const K_MOBILE_PHONES = T['mobile-phones'];
const K_INTERNET = T.internet;
const K_RENEWABLES = T.renewables;
const K_ARCOLOGIES = T.arcologies;

function u(lo: number, hi: number, t: number): number {
  return t < 32 ? (lo >>> t) & 1 : (hi >>> (t - 32)) & 1;
}

const PRE_INDUSTRIAL = (1 << (T.banking + 1)) - 1;

function bits(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Share of children who die before five, from life expectancy at birth. */
export function childMortality(e0: number): number {
  if (e0 < 35) return clamp(0.33 + (35 - e0) * 0.012, 0, 0.6);
  if (e0 < 50) return 0.33 - (e0 - 35) * 0.0087;
  if (e0 < 65) return 0.2 - (e0 - 50) * 0.0087;
  if (e0 < 75) return 0.07 - (e0 - 65) * 0.0056;
  return Math.max(0.003, 0.014 - (e0 - 75) * 0.0012);
}

/**
 * Works out again what the land can feed wherever something it depends on has changed, and
 * everywhere in turn every sixteen steps, since farmers improve their land a little all the time.
 */
export function refresh(w: World): void {
  const P = w.geo.P;
  const step = w.s.step;
  for (let p = 0; p < P; p++) {
    if (w.dirty[p] || ((p + step) & 15) === 0) {
      refreshUse(w, p);
      recomputeCapacity(w, p);
    }
  }
}

/**
 * `dt` is the time since these provinces were last seen to. With short steps only every
 * `every`th province is seen to in a step, the ones whose number leaves `turn`.
 */
export function society(w: World, dt: number, turn: number, every: number): void {
  const geo = w.geo;
  const s = w.s;
  const births = s.keeper.births;
  const cool = s.year < s.coolUntil ? 0.86 : 1;
  let capacityPace = pow(births, 0.75) * cool * (1 - 0.04 * ramp(s.warming, 1, 4));
  // After today the pace keeper has let go, and a hot enough world feeds fewer.
  if (s.future) capacityPace = s.future.capacity * cool * (1 - 0.04 * ramp(s.warming, 1, 4) - 0.16 * ramp(s.warming, 2.2, 6));
  if (unsteered(w)) capacityPace = (s.wild!.freed?.capacity ?? pow(births, 0.75)) * cool * (1 - 0.04 * ramp(s.warming, 1, 4) - 0.16 * ramp(s.warming, 2.2, 6)) * wildHarvest(w);
  // A winter the user brought dims a steered world too.
  else if (s.wild && s.year < s.wild.winterUntil) capacityPace *= s.wild.winter;
  for (let p = turn; p < geo.P; p += every) province(w, p, dt, s.year, births, capacityPace);
}

/** Adds up the world: what the average person earns, knows and can expect, and what is burnt. */
export function census(w: World, dt: number): void {
  const P = w.geo.P;
  const s = w.s;
  sums.fill(0);
  for (let p = 0; p < P; p++) count(w, p);
  const sumPop = sums[0];
  if (sumPop > 0) {
    s.stats.lifeExpectancy = sums[1] / sumPop;
    s.stats.literacy = sums[2] / sumPop;
    s.stats.income = sums[3] / sumPop;
    s.stats.internet = sums[4] / sumPop;
    s.stats.births = sums[5] / sumPop;
    s.stats.childDeaths = childMortality(s.stats.lifeExpectancy);
  }
  // After today the air and the sea are looked after in future.ts.
  if (isModern(w)) {
    if (!s.future!.emit0) s.future!.emit0 = sums[6] * CARBON_PER_DOLLAR;
    return;
  }
  // Burning coal and oil warms the world in step with what has been burnt in all. In a wild
  // world that never moves on, the easy seams run out long before the sky is full.
  s.carbon += dt * sums[6] * CARBON_PER_DOLLAR * (unsteered(w) ? Math.max(0, 1 - s.carbon / 2800) : 1);
  if (!s.future) s.warming = s.carbon * 0.002;
}

function count(w: World, p: number): void {
  const pop = w.pPop[p];
  if (pop < 1) return;
  const lo = w.useLo[p];
  const hi = w.useHi[p];
  sums[0] += pop;
  sums[1] += pop * w.e0[p];
  sums[2] += pop * w.literacy[p];
  sums[3] += pop * w.income[p];
  sums[4] += pop * w.net[p];
  sums[5] += pop * w.tfr[p];
  if (u(lo, hi, K_STEAM)) sums[6] += pop * w.income[p] * (0.25 + 0.75 * w.ind[p]) * (u(lo, hi, K_RENEWABLES) ? 0.55 : 1);
}

/** World totals of one census: people, then five sums weighted by people, then fuel burnt. */
const sums = new Float64Array(7);

function near(dt: number, rate: number): number {
  return Math.min(1, dt * rate);
}

/**
 * One province for one step. A function of its own, not the body of the loop above, because
 * the engine tunes a function by how often it is called: called ten thousand times a step it
 * stays compiled, while one long loop entered once a step kept falling back to slow code.
 */
function province(w: World, p: number, dt: number, year: number, births: number, capacityPace: number): void {
  const geo = w.geo;
  const pop = w.pPop[p];
  const harvest = w.harvest[p];
  if (pop < 1) {
    w.growth[p] = 0.006;
    w.kmul[p] = capacityPace * harvest;
    w.integ[p] = 0;
    return;
  }
  const lo = w.useLo[p];
  const hi = w.useHi[p];
  const farms = u(lo, hi, K_FARMING) === 1 || u(lo, hi, K_HERDING) === 1;
  const pol = w.polity(w.owner[p]);
  const stable = pol ? pol.stability : 0.5;
  const density = pop / geo.pArea[p];
  const market = clamp((log10(w.access[p] + 1) - 2.5) / 4, 0, 1);
  const atWar = w.warUntil[p] > year;
  const trades = Math.min(0.6, w.trade[p]);
  const slump = pol?.money?.crash === undefined ? 1 : slumpOf(pol, year, w.ind[p]);
  const wild = w.s.wild;
  const later = isModern(w);
  const dark = wild !== undefined && w.darkUntil[p] > year;

  // Food brought in: a capital is fed by its realm, a trading town by its trade.
  // Steamships, rails and boxes let a great market eat from far further off than carts ever could.
  let imports = (0.014 + 0.3 * Math.max(0, w.integ[p] - 0.1)) * Math.max(0, w.flow[p] - w.urb[p] * pop);
  if (pol && pol.capital === p) imports += 0.02 * pol.pop * (0.4 + 0.6 * stable);
  const localK = w.pK[p] / Math.max(1e-6, w.kmul[p]);
  const fed = Math.min(10 + 40 * w.integ[p], imports / Math.max(1, localK));
  w.kmul[p] = capacityPace * harvest * (1 + fed);
  if (wild) w.kmul[p] *= wildLand(w, p);

  // Industry takes generations to build up, and knowing of factories is not having them. They
  // are learnt from works already running, at the market town or the seat of government, and
  // how far they get depends on how a people is governed.
  let ind = w.ind[p];
  if (u(lo, hi, K_FACTORIES)) {
    const hub = w.hub[p];
    const shown = Math.max(hub >= 0 ? w.ind[hub] : 0, pol ? w.ind[pol.capital] : 0);
    // Customs of property, learning and trust differ from people to people and from realm to
    // realm, and nobody chooses theirs. A ruler of another tongue builds for itself: mines and
    // a port, not an industry among its subjects. Fevers sap the workers until there are cures.
    const born = w.fixed(SALT_INSTITUTIONS, w.culture[p]) * 0.7 + (pol ? w.fixed(SALT_INSTITUTIONS + 1, pol.id) : 0.2) * 0.3;
    // But customs are not fate. Once the wireless tells everyone how others live, those who read
    // and those who trade begin to want the same, and what they change stays changed. It goes as
    // fast as their rulers let it: each generation of them opens the country or shuts it.
    let won = w.opened[p];
    if (pol && u(lo, hi, K_RADIO)) {
      const will = ramp(w.fixed(SALT_INSTITUTIONS + 2, pol.id, Math.floor(year / 25)) + (FREE.includes(pol.government) ? 0.2 : 0), 0.3, 0.8);
      const told = 1 + 0.5 * u(lo, hi, K_CONTAINERS) + 0.5 * u(lo, hi, K_INTERNET);
      w.opened[p] = won += (1 - won) * near(dt, LEARN_CUSTOMS * will * stable * told * (w.literacy[p] + trades) * (atWar ? 0.3 : 1));
    }
    const custom = born + won * Math.max(0, OPEN - born);
    const foreign = pol !== undefined && pol.culture !== w.culture[p];
    const fever = geo.pDisease[p] * (u(lo, hi, K_ANTIBIOTICS) ? 0.3 : 1);
    const open = ramp(custom, 0.18, 0.52) * (foreign ? 0.3 + 0.5 * won : 1) * (1 - 0.5 * fever);
    const goal = clamp(0.02 + open * (0.6 + 0.25 * market + 0.25 * stable + (geo.pRes[p] & COAL ? 0.15 : 0)), 0, 1);
    // Each age of cheaper carriage and talk brings the example closer.
    const rate = dt * 0.05 * (1 + 1.6 * w.integ[p]) * (atWar ? 0.3 : 1);
    ind += goal > ind ? rate * (ind + 0.004 + 0.1 * shown * open) * (goal - ind) : rate * 0.3 * (goal - ind);
  } else ind -= ind * near(dt, wild ? 0.05 : 0.01);
  // With machines to build the machines, the countries left behind catch up in the end.
  if (later && u(lo, hi, K_FACTORIES)) ind += (1 - ind) * near(dt, 0.004 * stable);
  w.ind[p] = ind = clamp(ind, 0, 1);

  const income = w.income[p];
  let town: number;
  if (!farms) town = 0.1;
  else {
    town = 0.03 + 0.01 * u(lo, hi, K_MASONRY) + 0.01 * u(lo, hi, K_WRITING) + 0.01 * u(lo, hi, K_COINAGE) + 0.005 * u(lo, hi, K_ROADS) + 0.005 * u(lo, hi, K_PAPER) + 0.01 * u(lo, hi, K_PRINTING) + 0.015 * u(lo, hi, K_BANKING) + 0.02 * market + 0.08 * trades;
    town += 0.8 * (fed / (1 + fed));
    town += 0.62 * ind + 0.16 * ramp(income, 6000, 30000);
    if (town > 0.93) town = 0.93;
    if (later) town = Math.min(0.96, town + 0.12 * ramp(year, since(w), since(w) + 80) + (w.uses(p, K_ARCOLOGIES) ? 0.05 : 0));
    if (dark) town *= 0.45;
  }
  w.urb[p] += (town - w.urb[p]) * near(dt, 0.02);

  const old = 1 + 0.055 * bits(lo & PRE_INDUSTRIAL);
  const base = (farms ? 520 : 475) * old * (0.8 + 0.25 * market) * (0.8 + 0.4 * stable) * (0.985 + 0.25 * trades);
  // Half an industrial economy earns far less than half as much: plant, skills, roads and
  // suppliers each make the others pay.
  const modern = 1 + ind * (0.15 + 0.85 * ind) * (5.8 + 1.5 * u(lo, hi, K_RAILWAYS) + 3 * u(lo, hi, K_ELECTRICITY) + 1.5 * u(lo, hi, K_AUTOMOBILE) + 3.5 * u(lo, hi, K_COMPUTING) + 1.5 * u(lo, hi, K_CONTAINERS) + 2.5 * w.net[p] + 2 * u(lo, hi, K_AI));
  let goalIncome = base * modern * (geo.pRes[p] & OIL && u(lo, hi, K_OIL) ? 1.3 : 1) * (atWar ? 0.8 : 1) * slump;
  if (later) goalIncome = Math.min(220000, goalIncome * prosperity(w, p) + catchUp(w, p, stable));
  if (dark) goalIncome *= 0.7;
  w.income[p] = income + (goalIncome - income) * near(dt, goalIncome > income ? 0.03 : 0.06);

  let lit = clamp(0.01 * u(lo, hi, K_WRITING) + 0.03 * u(lo, hi, K_PAPER) + 0.1 * u(lo, hi, K_PRINTING) + 0.06 * u(lo, hi, K_SCIENCE) + 0.45 * ind + 0.3 * ramp(income, 1500, 12000) + 0.1 * w.elec[p], 0, 0.99);
  // A patient teacher in every pocket finishes the job the schools began.
  if (later) lit = Math.min(0.99, lit + 0.4 * w.net[p] * ramp(year, since(w), since(w) + 90));
  if (dark) lit *= 0.4;
  w.literacy[p] += (lit - w.literacy[p]) * near(dt, 0.02);

  const germ = u(lo, hi, K_GERM_THEORY) ? 0.4 + 0.6 * Math.max(ind, w.literacy[p]) : 0;
  const drugs = u(lo, hi, K_ANTIBIOTICS) ? 0.5 + 0.5 * w.elec[p] : 0;
  const clean = Math.max(germ, 0.3 * u(lo, hi, K_AQUEDUCTS));
  let life =
    (farms ? 28 : 31) -
    7 * geo.pDisease[p] * (1 - 0.8 * Math.max(germ, drugs)) -
    6 * w.urb[p] * (1 - clean) +
    1.5 * u(lo, hi, K_SCIENCE) +
    2 * ramp(income, 500, 1500) +
    13 * germ +
    11 * drugs +
    2 * u(lo, hi, K_FERTILISER) +
    18.5 * ramp(log10(income), 3.0, 4.35) +
    7 * w.elec[p] * ramp(income, 3000, 20000) +
    3 * u(lo, hi, K_COMPUTING);
  if (later) life = Math.min(99, life + longevity(w, p));
  if (wild && w.ashUntil[p] > year) life -= 14;
  w.e0[p] += (life - w.e0[p]) * near(dt, 0.04);
  const e0 = w.e0[p];

  const dying = childMortality(e0);
  let wanted = farms ? 1.45 + 4.6 * clamp(0.08 + 2.4 * dying + 0.25 * (1 - w.literacy[p]) - 0.2 * ramp(income, 6000, 30000), 0, 1) : 5.5;
  if (later) wanted = wantedBirths(w, p);
  // With nobody steering, families still shrink once children can be counted on to live: a
  // generation or two after medicine arrives.
  else if (wild && !wild.steered && u(lo, hi, K_ANTIBIOTICS)) wanted = Math.max(2.05, wanted - 2.4 * ramp(year - (w.s.techFirst[K_ANTIBIOTICS] ?? year), 30, 170));
  if (wild?.helm) wanted = Math.min(wanted, 1.95);
  w.tfr[p] += (wanted - w.tfr[p]) * near(dt, 0.03);

  // Crude rates: a young population dies less per head than its life expectancy suggests.
  const young = e0 <= 40 ? 1 : e0 >= 70 ? 0.62 : 1 - (0.38 * (e0 - 40)) / 30;
  const deaths = young / e0 + (w.tfr[p] < 2.1 ? (2.1 - w.tfr[p]) * 0.002 : 0) + (atWar ? 0.004 : 0);
  // Before modern medicine, births rise to meet deaths and the land sets the limit: natural
  // increase is a steady trickle. Only as lives lengthen do the two come apart.
  const steady = (farms ? 0.005 : 0.003) - (atWar ? 0.004 : 0);
  let n = steady + (w.tfr[p] * 0.0069 * births - deaths - steady) * ramp(e0, 30, 45);
  if (later) n = increase(w, p, n, atWar);
  if (n > 0.035) n = 0.035;
  w.growth[p] = n;
  w.integ[p] = 0.08 * u(lo, hi, K_OCEAN_NAVIGATION) + 0.17 * u(lo, hi, K_STEAM) + 0.25 * u(lo, hi, K_RAILWAYS) + 0.1 * u(lo, hi, K_AUTOMOBILE) + 0.25 * u(lo, hi, K_CONTAINERS);

  if (u(lo, hi, K_ELECTRICITY)) w.elec[p] = adopt(w.elec[p], clamp(income / 6000, 0.05, 1), 0.09, dt);
  if (u(lo, hi, K_AUTOMOBILE)) w.car[p] = adopt(w.car[p], clamp((income - 1500) / 45000, 0, 0.9), 0.08, dt);
  if (u(lo, hi, K_TELEPHONE)) w.phone[p] = adopt(w.phone[p], u(lo, hi, K_MOBILE_PHONES) ? clamp(income / 2500, 0.05, 0.98) : clamp(income / 15000, 0, 0.95), u(lo, hi, K_MOBILE_PHONES) ? 0.22 : 0.07, dt);
  if (u(lo, hi, K_INTERNET)) w.net[p] = adopt(w.net[p], clamp(0.92 * ramp(log10(income), u(lo, hi, K_MOBILE_PHONES) ? 2.7 : 3.3, 4.35), 0.03, 0.92), 0.3, dt);
  // What nobody here can make or mend any more wears out.
  if (wild && (!wild.steered || dark)) {
    const wear = near(dt, 0.12);
    if (!u(lo, hi, K_ELECTRICITY)) w.elec[p] -= w.elec[p] * wear;
    if (!u(lo, hi, K_AUTOMOBILE)) w.car[p] -= w.car[p] * wear;
    if (!u(lo, hi, K_TELEPHONE)) w.phone[p] -= w.phone[p] * wear;
    if (!u(lo, hi, K_INTERNET)) w.net[p] -= w.net[p] * wear;
    if (!u(lo, hi, K_RAILWAYS)) w.rail[p] -= w.rail[p] * near(dt, 0.02);
    if (!u(lo, hi, K_ROADS)) w.road[p] -= w.road[p] * near(dt, 0.01);
  }

  // Roads and rails are laid by states where there are people or trade to carry.
  const busy = density > 3 || w.flow[p] > 20000;
  if (u(lo, hi, K_ROADS) && pol && busy) w.road[p] += (1 - w.road[p]) * near(dt, 1 / 60);
  else if (!pol) w.road[p] -= w.road[p] * near(dt, 1 / 400);
  if (u(lo, hi, K_RAILWAYS) && pol && (ind > 0.03 || density > 15 || w.flow[p] > 200000)) w.rail[p] += (1 - w.rail[p]) * near(dt, 1 / 35);
  else if (atWar) w.rail[p] -= w.rail[p] * near(dt, 0.05);

  // Farmers under pressure improve their land, faster when knowledge is written down.
  if (u(lo, hi, K_FARMING)) {
    const pressure = clamp(pop / Math.max(1, w.pK[p]) - 0.5, 0, 0.5) * 2;
    const learned = 1 + 0.4 * u(lo, hi, K_WRITING) + 0.4 * u(lo, hi, K_PAPER) + 0.8 * u(lo, hi, K_PRINTING) + 2.4 * u(lo, hi, K_SCIENCE) + 6 * u(lo, hi, K_FERTILISER);
    // Villages left to themselves grow what they need and stop. A state wants more from the
    // land than that, and can call out the labour for terraces, dykes and raised fields.
    // A flooded rice field takes all the labour it is given and goes on yielding more; dry
    // fields of wheat, maize or sorghum soon stop answering.
    const paddy = w.crops[p] & geo.pCropOk[p] & RICE ? 0.85 : 0.58;
    const ceiling = gardens(w, p) ? (pol ? 8 : 3.5) : !pol ? 0.8 : paddy * (u(lo, hi, K_FERTILISER) ? 4.5 : u(lo, hi, K_RAILWAYS) ? 4 : u(lo, hi, K_SCIENCE) ? 3.6 : u(lo, hi, K_PRINTING) ? 3.3 : 3);
    if (w.intens[p] < ceiling) w.intens[p] += (dt / 4000) * pressure * learned * (pol ? 4 : 1);
  }

}

/** Gigatonnes of carbon per dollar of industrial output. */
const CARBON_PER_DOLLAR = 2.45e-13;

/** Things spread through households along an S curve up to what incomes allow. */
function adopt(share: number, ceiling: number, rate: number, dt: number): number {
  if (share < 0.004) share = 0.004;
  if (share >= ceiling) return share + (ceiling - share) * Math.min(1, dt * 0.05);
  return share + dt * rate * share * (1 - share / ceiling);
}
