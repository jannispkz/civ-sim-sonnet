/**
 * Trade and money in plain words, for the cards and the map. Every line puts into words something
 * the history weighs or wrote down (see history/trade.ts, straits.ts and money.ts).
 */
import { GOODS, STRAIT_NAMES, type Good, type MoneyKind, type Purse, type StraitInfo, type TradeInfo } from '../shared/goods.ts';
import { capital, list, percent } from './format.ts';

const UNITS = [
  [1e12, 'trillion'],
  [1e9, 'billion'],
  [1e6, 'million'],
] as const;

/** A sum of money: $800, $45,000, $3.2 million, $1.4 trillion. */
export function worth(dollars: number): string {
  const digits = (value: number, most: number): string => value.toLocaleString('en-US', { maximumFractionDigits: most });
  for (const [unit, name] of UNITS) if (dollars >= unit) return `$${digits(dollars / unit, dollars < 10 * unit ? 1 : 0)} ${name}`;
  return `$${digits(dollars < 1000 ? dollars : Math.round(dollars / 100) * 100, 0)}`;
}

export const goodName = (good: number): string => capital(GOODS[good]);

export const MONEY_NAMES: Record<MoneyKind, string> = {
  barter: 'Barter',
  metal: 'Weighed metal',
  coins: 'Coins',
  bills: 'Coins, and bills of merchants and banks',
  paper: 'Banknotes',
  electronic: 'Numbers kept by banks',
};

/** How each kind of money works, in a sentence. */
const MONEY_WAYS: Record<MoneyKind, string> = {
  barter: 'People swap one thing for another.',
  metal: 'Silver, copper and gold change hands by weight, on scales.',
  coins: 'The state stamps its metal, so nobody has to weigh it.',
  bills: 'A merchant pays far away with a paper that a bank there will honour.',
  paper: 'Notes stand for money, and the state decides how many there are.',
  electronic: 'Most money is never touched: it moves from one account to another.',
};

const BECAUSE: Record<NonNullable<Purse['why']>, string> = {
  watered: ', because the coins are worth less',
  printed: ', because the state prints notes to pay its way',
  silver: ', because silver has flooded in from rich mines',
  dearth: '',
};

/** How the money people use there works, and what has become of its worth and why. */
export function purseLines(purse: Purse): string[] {
  const lines = [MONEY_WAYS[purse.kind]];
  if (purse.kind === 'barter') return lines;
  const up = purse.prices - 1;
  if ((purse.kind === 'coins' || purse.kind === 'bills') && purse.worth < 0.95) {
    lines.push(`Rulers short of money have watered the coins down: they hold ${percent(purse.worth)} of the metal they should.`);
  }
  if (up >= 0.08) {
    const dear = up >= 1 ? `${purse.prices.toFixed(up >= 9 ? 0 : 1)} times what people were used to` : `${percent(up)} above what people were used to`;
    lines.push(`Prices are ${dear}${purse.why ? BECAUSE[purse.why] : ''}.`);
  } else if (up <= -0.06) {
    lines.push(`Prices have fallen by ${percent(-up)}${purse.why === 'dearth' ? ': the mines give out, and there is too little silver to go round' : ''}.`);
  }
  if (purse.crash !== undefined) lines.push('Banks have failed, and the crash weighs on what people earn.');
  return lines;
}

/** What it can be said to live by, if anything. */
export function livingLine({ livesBy, share }: TradeInfo, town: boolean): string | null {
  if (!livesBy) return null;
  const part = `${percent(share)} of what ${town ? 'is earned here' : 'its people earn'} comes from trade`;
  return livesBy === 'passing' ? `It lives by the goods that pass through: ${part}.` : `It lives by its ${livesBy}: ${part}.`;
}

export const straitName = (id: StraitInfo['id']): string => capital(STRAIT_NAMES[id].replace(/^the /, ''));

/** How a strait stands: who holds it, whether ships can pass, and what goes through. */
export function straitLines(strait: StraitInfo, holder: string | undefined, year: (since: number) => string): string[] {
  const since = strait.since === undefined ? '' : ` since ${year(strait.since)}`;
  const lines = [holder ? `Held by ${holder}` : 'Nobody holds it'];
  if (strait.state === 'shut') lines.push(`Shut to its enemies${since}`);
  if (strait.state === 'toll') lines.push(`Ships pay to pass${since}`);
  if (strait.trade > 0) lines.push(`${worth(strait.trade)} a year goes through`);
  return lines;
}

/** "Silk, spices and tea": the first few of a list. */
export function goodsList(goods: readonly Good[], most = 5): string {
  return capital(list(goods.length > most ? [...goods.slice(0, most), 'more'] : [...goods]));
}
