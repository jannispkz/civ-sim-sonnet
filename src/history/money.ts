/**
 * Money, state by state, in a few rules that can each be said in a sentence.
 *
 * - People barter until they have scribes and metal to weigh; a state strikes coins once it knows
 *   how and can buy the metal, sooner if those it trades with already do.
 * - Banks write bills on one another, a state that has both presses and banks prints money, and
 *   computers turn it into numbers. Each stage makes trade a little cheaper.
 * - A ruler worn down by war puts less silver in the coin, or prints more paper, and prices rise
 *   until a capable ruler at peace mends the money.
 * - More silver than people are used to makes everything dear; less makes coin scarce and prices fall.
 * - In an age of banks credit builds up for years and then breaks, and the crash spreads to the
 *   states that trade most with the one that fell.
 */
import { G, GOOD_COUNT, MONEY, type MoneyKind } from '../shared/goods.ts';
import { COIN_METALS } from './goods.ts';
import { clamp, pow, ramp } from './math.ts';
import { crownOf } from './straits.ts';
import { T } from './techs.ts';
import type { Reckoning } from './trade.ts';
import type { Polity, World } from './world.ts';

const SALT_STAGE = 610;
const SALT_MEND = 611;
const SALT_CRASH = 612;
const SALT_RUN = 613;

/** The money of one state. */
export interface Money {
  kind: MoneyKind;
  since: number;
  /** Share of the metal, or of the worth, its ruler has left in it. */
  worth: number;
  /** How plentiful silver and gold are for its traders, against what they have come to be used to. */
  used: number;
  silver: number;
  /** Prices against those its people are used to. */
  prices: number;
  why?: 'watered' | 'printed' | 'silver' | 'dearth';
  /** How far credit has outrun what there is, from 0; only where there are banks. */
  credit?: number;
  /** Until when a crash weighs on it. */
  crash?: number;
}

/** What carriage costs with each kind of money, against coins: time lost weighing, changing and guarding it. */
const EASE: Record<MoneyKind, number> = { barter: 1.22, metal: 1.1, coins: 1, bills: 0.94, paper: 0.9, electronic: 0.82 };

/** The factor on the cost of carriage in a state's land that its money makes. */
export function easeOf(w: World, pol: Polity): number {
  const money = pol.money;
  if (!money) return EASE.barter;
  // Nobody likes to sell for money that will be worth less tomorrow, and after a crash nobody lends.
  return EASE[money.kind] * (1 + 0.2 * ramp(money.prices, 1.3, 4) + (money.why === 'dearth' ? 0.08 : 0)) * ((money.crash ?? -Infinity) > w.s.year ? 1.25 : 1);
}

/** How deep a crash cuts into what a state's people earn: nothing where there is none. */
export function slumpOf(pol: Polity, year: number, ind: number): number {
  return pol.money?.crash !== undefined && pol.money.crash > year ? 1 - 0.2 * Math.min(1, 0.25 + ind) : 1;
}

/** How much of a state's calm bad money takes, 0 to 1. */
export function dismay(pol: Polity, year: number): number {
  const money = pol.money;
  if (!money) return 0;
  return clamp(0.8 * ramp(money.prices, 1.4, 5) + (money.crash !== undefined && money.crash > year ? 0.5 : 0), 0, 1);
}

const stage = (kind: MoneyKind): number => MONEY.indexOf(kind);

/** The furthest kind of money a state has the means for. `others` is what those it trades with use. */
function within(w: World, pol: Polity, others: number): number {
  const cap = pol.capital;
  const metal = (w.sold[cap] & COIN_METALS) !== 0;
  const knows = (tech: number) => w.uses(cap, tech);
  if (knows(T.internet) && pol.income > 6000) return 5;
  if (knows(T.printing) && knows(T.banking)) return 4;
  if (knows(T.banking)) return 3;
  // Whoever sells to foreigners can take their coins, and once there is radio their notes.
  if (knows(T.radio) && others >= 4) return 4;
  if (knows(T.coinage) && (metal || others >= 2)) return 2;
  return knows(T.writing) && (metal || others >= 1) ? 1 : 0;
}

/** The kind of money most used by those a state trades with: 0 for barter. */
function around(w: World, pol: Polity, partners: Map<number, number> | undefined): number {
  let most = 0;
  for (const id of partners?.keys() ?? []) {
    const other = w.s.polities[id - 1];
    if (other !== pol && other.money) most = Math.max(most, stage(other.money.kind));
  }
  return most;
}

/** States of some weight, for news that the whole world would hear. */
const weighty = (w: World, pol: Polity): boolean => pol.pop >= 0.04 * w.s.worldPop;

/** Looks over the money of every state after a reckoning of trade. `years` is the time since the last. */
export function coinage(w: World, r: Reckoning, partners: Map<number, Map<number, number>>, years: number): void {
  const s = w.s;
  // How much silver and gold each mart's buyers have to share, per dollar they spend on it.
  const plenty = plentyOf(w, r);
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    if (pol.ended || pol.provinces <= 0) continue;
    const others = around(w, pol, partners.get(id));
    const reach = within(w, pol, others);
    const at = r.mart[pol.capital];
    const silver = at >= 0 ? plenty[at] : 0;
    let money = pol.money;
    if (!money) {
      // A new state goes on with the money people there already use.
      const kind = Math.min(reach, Math.max(stage(crownOf(w, id)?.money?.kind ?? 'barter'), others));
      money = pol.money = { kind: MONEY[kind], since: s.year, worth: 1, used: silver, silver: 1, prices: 1 };
    }
    advance(w, pol, money, reach, others, years);
    purse(w, pol, money, silver, years);
  }
  crashes(w, partners, years);
}

function advance(w: World, pol: Polity, money: Money, reach: number, others: number, years: number): void {
  const s = w.s;
  const now = stage(money.kind);
  if (reach === now) return;
  // Without metal there is nothing to strike, but coins go round for a lifetime yet.
  if (reach < now) {
    if (now <= 2 && w.roll(SALT_STAGE, pol.id, 1) < years / 80) change(w, pol, money, Math.max(reach, now - 1));
    return;
  }
  const next = now + 1;
  // A press and a bank are not yet a bank note: that takes trust, or a war that has to be paid for.
  const wait = next === 4 ? (w.uses(pol.capital, T.science) ? 70 : pol.exhaustion > 0.4 ? 150 : 600) : next === 5 ? 12 : next === 1 ? 100 : 60;
  if (w.roll(SALT_STAGE, pol.id) >= years / (others >= next ? wait / 3 : wait)) return;
  change(w, pol, money, next);
  const kind = MONEY[next];
  const key = `money:${kind}`;
  if (s.firsts[key] !== undefined) return;
  s.firsts[key] = s.year;
  const said: Partial<Record<MoneyKind, string>> = {
    coins: `${pol.name} strikes the first coins of any state: pieces of metal with its stamp, taken without being weighed.`,
    bills: `In ${pol.name} a merchant's signature is now as good as silver: bills are paid by banks in other cities.`,
    paper: `${pol.name} prints money. A note is worth what the state says, as long as people believe it.`,
    electronic: `Most money in ${pol.name} is now a number in a machine.`,
  };
  const text = said[kind];
  if (text) w.log('trade', kind === 'coins' ? 3 : 2, text, w.cellOfProvince(pol.capital));
}

function change(w: World, pol: Polity, money: Money, kind: number): void {
  money.kind = MONEY[clamp(kind, 0, MONEY.length - 1)];
  money.since = w.s.year;
  if (money.kind === 'bills' || money.kind === 'paper' || money.kind === 'electronic') money.credit ??= 0;
}

/** Silver and gold, what the ruler does to the money, and the prices that follow. */
function purse(w: World, pol: Polity, money: Money, silver: number, years: number): void {
  const s = w.s;
  const now = stage(money.kind);
  const metal = now === 1 || now === 2 || now === 3;
  if (metal && silver > 0 && money.used > 0) {
    // Four times the silver does not make things four times as dear: much of it is hoarded and traded on.
    money.silver = clamp(pow(silver / money.used, 0.4), 0.5, 3);
    money.used += (silver - money.used) * clamp(years / 120, 0, 1);
  } else {
    if (silver > 0) money.used = silver;
    money.silver = metal && silver <= 0 && money.used > 0 ? 0.6 : 1;
  }

  const before = money.worth;
  if (now >= 2) {
    const need = ramp(pol.exhaustion, 0.3, 0.9) * (1.3 - pol.admin) + 0.3 * ramp(0.4 - pol.stability, 0, 0.3);
    // Coins can only be watered so fast. A press knows no such limit.
    const fast = now >= 4 ? (pol.stability < 0.4 && pol.exhaustion > 0.5 ? 0.25 : 0.03) : now === 3 ? 0.006 : 0.012;
    money.worth = clamp(money.worth / (1 + years * fast * need), now >= 4 ? 0.02 : 0.15, 1);
    // People grow used to a price in the end: a generation after a press has stopped, two centuries after a mint has.
    money.worth += (1 - money.worth) * clamp(years / (now >= 4 ? 30 : 200), 0, 1);
    const able = pol.exhaustion < 0.25 && pol.stability > 0.45;
    if (money.worth < 0.95 && able && w.roll(SALT_MEND, pol.id) < (years / 30) * (0.4 + pol.admin)) {
      if (money.worth < 0.5 && weighty(w, pol)) w.log('trade', 1, `${pol.name} calls in its bad money and gives its people good.`, w.cellOfProvince(pol.capital));
      money.worth = 1;
    }
  } else money.worth = 1;
  if (before >= 0.4 && money.worth < 0.4 && weighty(w, pol)) {
    w.log('trade', 2, now >= 4 ? `${pol.name} prints money to pay for its wars, and prices run away.` : `A coin of ${pol.name} now holds less than half the silver it once did, and prices climb.`, w.cellOfProvince(pol.capital));
  }
  const goal = money.silver / money.worth;
  money.prices = clamp(goal, 0.4, 50);
  delete money.why;
  if (money.prices > 1.15) money.why = 1 / money.worth > money.silver ? (now >= 4 ? 'printed' : 'watered') : 'silver';
  else if (money.prices < 0.87) money.why = 'dearth';
  if (money.why === 'silver' && money.silver > 1.7 && weighty(w, pol) && s.year > (s.firsts.silverFlood ?? -Infinity) + 150) {
    s.firsts.silverFlood = s.year;
    w.log('trade', 2, `New silver floods into ${pol.name}. There is more of it than anyone remembers, and everything costs more.`, w.cellOfProvince(pol.capital));
  }
  if (money.why === 'dearth' && money.silver < 0.65 && now === 2 && weighty(w, pol) && s.year > (s.firsts.silverDearth ?? -Infinity) + 200) {
    s.firsts.silverDearth = s.year;
    w.log('trade', 2, `The mines that fed ${pol.name} give out. Coins are hoarded, and trade goes back to barter in the villages.`, w.cellOfProvince(pol.capital));
  }
}

/** Per mart: hands that dig the silver and gold it buys, for each million dollars all buyers of those mines spend. */
function plentyOf(w: World, r: Reckoning): Float64Array {
  const { M } = r;
  const out = new Float64Array(M);
  const spent = new Float64Array(M);
  for (const g of [G.silver, G.gold]) {
    spent.fill(0);
    for (let m = 0; m < M; m++) {
      const source = r.from[g * M + m];
      if (source >= 0) spent[source] += r.earned[m];
    }
    for (let m = 0; m < M; m++) {
      const source = r.from[g * M + m];
      if (source >= 0 && spent[source] > 0) out[m] += (r.supply[g * M + source] * (g === G.gold ? 0.4 : 1) * w.s.stats.income * 1e6) / spent[source];
    }
  }
  return out;
}

/** Credit builds, breaks, and takes the neighbours with it. */
function crashes(w: World, partners: Map<number, Map<number, number>>, years: number): void {
  const s = w.s;
  let world = 0;
  const banked: Polity[] = [];
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    if (pol.ended) continue;
    world += pol.pop * pol.income;
    const money = pol.money;
    if (!money || money.credit === undefined || stage(money.kind) < 3) continue;
    if ((money.crash ?? -Infinity) > s.year) continue;
    delete money.crash;
    // Credit runs after the machines it pays for; where there is little industry there is little of it.
    money.credit = Math.min(2, money.credit + (years / 18) * (0.05 + w.ind[pol.capital]) * (0.5 + w.roll(SALT_CRASH, pol.id, 1)));
    banked.push(pol);
  }
  for (const pol of banked) {
    const money = pol.money!;
    if ((money.crash ?? -Infinity) > s.year || w.roll(SALT_CRASH, pol.id) >= ramp(money.credit!, 0.7, 2) * (years / 18)) continue;
    const hit: Polity[] = [];
    const queue = [pol];
    while (queue.length) {
      const fallen = queue.shift()!;
      const theirs = fallen.money!;
      if ((theirs.crash ?? -Infinity) > s.year) continue;
      theirs.crash = s.year + 1 + 1.5 * theirs.credit! + 2 * w.roll(SALT_RUN, fallen.id);
      theirs.credit = 0;
      hit.push(fallen);
      for (const [id, share] of partners.get(fallen.id) ?? []) {
        const other = s.polities[id - 1];
        if (other.ended || !other.money || other.money.credit === undefined || stage(other.money.kind) < 3) continue;
        // `share` is how much of the fallen state's trade goes there; what matters is how much of theirs comes here.
        const theirShare = Math.max(share * 0.5, partners.get(id)?.get(fallen.id) ?? 0);
        if (w.roll(SALT_RUN, fallen.id, id) < clamp(2.5 * theirShare * (0.1 + other.money.credit), 0, 0.85)) queue.push(other);
      }
    }
    const lost = hit.reduce((sum, p) => sum + p.pop * p.income, 0) / Math.max(1, world);
    if (lost < 0.06) continue;
    const greatest = lost > 0.4 && s.year > (s.firsts.greatCrash ?? -Infinity) + 60;
    if (greatest) s.firsts.greatCrash = s.year;
    const others = hit.slice(1).sort((a, b) => b.pop * b.income - a.pop * a.income);
    const spread = others.length === 0 ? '' : others.length === 1 ? ` The panic reaches ${others[0].name}.` : others.length === 2 ? ` The panic reaches ${others[0].name} and ${others[1].name}.` : ` The panic runs along the lines of trade to ${others[0].name}, ${others[1].name} and ${others.length - 2} more.`;
    w.log('trade', greatest ? 3 : lost > 0.15 ? 2 : 1, `The banks of ${pol.name} fail, and savers run to draw out what they can.${spread}`, w.cellOfProvince(pol.capital));
  }
}

/** Who trades with whom, and how much of each state's trade it is: by state, then by partner. */
export function partnersOf(w: World, r: Reckoning): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>();
  const add = (a: number, b: number, value: number) => {
    let row = out.get(a);
    if (!row) out.set(a, (row = new Map()));
    row.set(b, (row.get(b) ?? 0) + value);
  };
  for (let g = 0; g < GOOD_COUNT; g++) {
    for (let m = 0; m < r.M; m++) {
      const paid = r.buys[g * r.M + m];
      if (paid <= 0) continue;
      const buyer = w.owner[r.marts[m]];
      const seller = w.owner[r.marts[r.from[g * r.M + m]]];
      if (!buyer || !seller || buyer === seller) continue;
      add(buyer, seller, paid);
      add(seller, buyer, paid);
    }
  }
  for (const row of out.values()) {
    let all = 0;
    for (const value of row.values()) all += value;
    for (const [id, value] of row) row.set(id, value / all);
  }
  return out;
}
