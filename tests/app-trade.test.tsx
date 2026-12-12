/** Trade and money as they are shown: the map, the cards, the streets and the sound. */
import { afterAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import { render } from 'preact';
import { canalsOf } from '../src/atlas/canal.ts';
import { carried, laneAt, straitMarks, tradeLines, STRAIT_COLOURS } from '../src/atlas/trade.ts';
import { TradeKeys, TradeSection } from '../src/app/Commerce.tsx';
import { whatIsCarried } from '../src/app/hover.ts';
import type { Session } from '../src/app/session.ts';
import { livingLine, purseLines, worth } from '../src/app/trade.ts';
import { G, GOODS, type Purse, type TradeInfo, type WorldTrade } from '../src/shared/goods.ts';
import { formatYear } from '../src/shared/time.ts';
import type { PlaceContext } from '../src/shared/world.ts';
import { freight, tender, wares } from '../src/street/goods.ts';

const page = openPage(1280, 720);
afterAll(() => page.close());

const trade: WorldTrade = {
  lanes: [
    { points: [0, 0, 10, 0, 20, 5], sea: true, goods: [[G.silk, -8e6], [G.spices, 2e6]] },
    { points: [40, 40, 50, 40], sea: false, goods: [[G.salt, 1e5]] },
  ],
  straits: [
    { id: 'bosporus', holder: 3, state: 'shut', since: 1453, trade: 5e5 },
    { id: 'malacca', holder: 0, trade: 2e6 },
  ],
  canals: ['suez'],
  goods: [[G.salt, 1e5], [G.silk, 8e6], [G.spices, 2e6]],
  sources: [{ good: G.silk, place: 'Xutu', lon: 20, lat: 5, value: 8e6 }],
};

const session = (more: object = {}): Session =>
  ({
    shown: { trade },
    good: null,
    polity: (id: number) => (id === 3 ? { id: 3, name: 'Moko' } : undefined),
    ...more,
  }) as unknown as Session;

/** Puts a piece of the interface on a page and gives back its text. */
const shown = (what: preact.ComponentChild): HTMLElement => {
  const root = document.createElement('div');
  render(what, root);
  return root;
};

describe('the map of trade', () => {
  test('a lane is drawn the way its goods go, wider the more it carries', () => {
    const lines = tradeLines(trade, null);
    const silk = lines.find((l) => l.good === G.silk)!.segments;
    // Silk goes against the order of the points, so the line starts at its far end.
    expect([...silk.slice(0, 4)]).toEqual([20, 5, 10, 0]);
    expect(silk[4]).toBe(0);
    expect(silk[8 + 4]).toBeGreaterThan(0);
    expect(silk[5]).toBe(1);
    expect(lines.find((l) => l.good === G.salt)!.segments[5]).toBeLessThan(0.2);
  });

  test('one good picked is shown alone, measured against itself', () => {
    const lines = tradeLines(trade, G.spices);
    expect(lines.map((l) => l.good)).toEqual([G.spices]);
    expect([...lines[0].segments.slice(0, 4)]).toEqual([0, 0, 10, 0]);
    expect(lines[0].segments[5]).toBe(1);
    expect(tradeLines(trade, G.oil)).toEqual([]);
    expect(tradeLines(undefined, null)).toEqual([]);
  });

  test('the pointer finds the busiest lane near it, and the straits say how they stand', () => {
    expect(carried(trade.lanes[0].goods, null)).toBe(1e7);
    expect(laneAt(trade, 5, 0.4, 0.5, null)).toBe(trade.lanes[0]);
    expect(laneAt(trade, 5, 3, 0.5, null)).toBeNull();
    expect(laneAt(trade, 45, 40, 0.5, G.silk)).toBeNull();
    const marks = straitMarks(trade.straits);
    expect(marks[0]).toMatchObject({ text: 'Bosporus (shut)', color: STRAIT_COLOURS.shut });
    expect(marks[1].text).toBe('Strait of Malacca');
    expect(whatIsCarried(session(), { strait: trade.straits[0] })).toMatchObject({ title: 'Bosporus', lines: ['Held by Moko', `Shut to its enemies since ${formatYear(1453)}`, '$500,000 a year goes through'] });
    expect(whatIsCarried(session(), { lane: trade.lanes[0] })).toMatchObject({ title: '$10 million a year by sea', lines: ['Silk, $8 million', 'Spices, $2 million'] });
    expect(whatIsCarried(session({ good: G.salt }), { lane: trade.lanes[0] })).toBeNull();
    expect(whatIsCarried(session(), null)).toBeNull();
  });

  test('canals are those history has dug; a world that kept no count is judged by its ways', () => {
    const flying = [{ kind: 'air' as const, weight: 1, points: [0, 0, 10, 10] }];
    expect(canalsOf({ routes: flying, trade })).toEqual(['suez']);
    expect(canalsOf({ routes: flying })).toEqual(['suez', 'panama']);
  });

  test('the legend lists every good, and says where the one picked comes from', () => {
    let picked: number | null | undefined;
    const all = shown(<TradeKeys session={session({ setGood: (good: number | null) => (picked = good) })} />);
    expect([...all.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['All goods', 'Silk, $8 million a year', 'Spices, $2 million a year', 'Salt, $100,000 a year']);
    (all.querySelector('button.key') as HTMLElement).click();
    expect(picked).toBe(G.silk);
    expect(shown(<TradeKeys session={session({ good: G.silk })} />).textContent).toContain('Most of it comes from Xutu.');
    expect(shown(<TradeKeys session={session({ good: G.oil })} />).textContent).toContain('Nobody carries it far in this age.');
    expect(shown(<TradeKeys session={session({ shown: {} })} />).textContent).toContain('before trade was told');
  });
});

describe('trade on the cards', () => {
  const books: TradeInfo = {
    sells: [[G.silk, 3.2e6]],
    buys: [[G.spices, 45_000]],
    origins: [[G.spices, 'Ternate', 3400]],
    passing: 1.4e9,
    share: 0.12,
    livesBy: 'silk',
    partners: [3],
    strait: 'bosporus',
    money: { kind: 'coins', since: -759, prices: 1.6, worth: 0.62, why: 'watered' },
  };

  test('a state says what it sells, buys and lives by, from where, and what it pays with', () => {
    const text = shown(<TradeSection session={session()} trade={books} />).textContent!;
    for (const part of ['It lives by its silk: 12% of what its people earn comes from trade.', 'The Bosporus has been shut by Moko, and it lives by what comes through there.', 'Silk', '$3.2 million', 'from Ternate, 3,400 km away', '$45,000', 'Goods worth $1.4 billion a year only pass through.', 'Trades most with Moko', 'Coins', `since ${formatYear(-759)}`, 'they hold 62% of the metal they should', 'Prices are 60% above what people were used to, because the coins are worth less.']) expect(text).toContain(part);
  });

  test('a good on a card leads to its map', () => {
    let seen: number | undefined;
    const root = shown(<TradeSection session={session({ showGood: (good: number) => (seen = good) })} trade={books} />);
    (root.querySelector('.goods button') as HTMLElement).click();
    expect(seen).toBe(G.silk);
  });

  test('money tells what has become of it', () => {
    const purse = (more: Partial<Purse>): string => purseLines({ kind: 'paper', prices: 1, worth: 1, ...more }).join(' ');
    expect(purse({})).not.toContain('Prices');
    expect(purse({ kind: 'barter', prices: 3 })).toBe('People swap one thing for another.');
    expect(purse({ prices: 12, worth: 0.1, why: 'printed' })).toContain('Prices are 12 times what people were used to, because the state prints notes');
    expect(purse({ kind: 'coins', prices: 0.7, why: 'dearth' })).toContain('too little silver to go round');
    expect(purse({ crash: 1931 })).toContain('Banks have failed');
    expect(livingLine({ sells: [], buys: [], passing: 9, share: 0.2, livesBy: 'passing' }, true)).toBe('It lives by the goods that pass through: 20% of what is earned here comes from trade.');
  });

  test('sums are said as a reader wants them', () => {
    expect([820, 45_210, 3.24e6, 2.5e7, 1.42e12].map(worth)).toEqual(['$820', '$45,200', '$3.2 million', '$25 million', '$1.4 trillion']);
  });
});

describe('trade in the streets', () => {
  const town = (sold: (typeof GOODS)[number][], kind?: Purse['kind'], techniques: string[] = []): PlaceContext => ({ techniques, trade: { sells: [], buys: [], passing: 0, share: 0, sold, ...(kind ? { money: { kind, prices: 1, worth: 1 } } : null) } }) as unknown as PlaceContext;

  test('stalls hold what is sold there, and no stall holds coal or oil', () => {
    expect(wares(town([]), 5, 0)).toEqual([]);
    expect(wares({}, 5, 0)).toEqual([]);
    const sold = ['salt', 'silk', 'spices', 'coal', 'oil', 'tea', 'porcelain'] as const;
    for (let key = 0; key < 40; key++) {
      for (const stall of [0, 1]) {
        const out = wares(town([...sold]), key, stall);
        expect(out.length).toBe(3);
        for (const good of out) expect(['salt', 'silk', 'spices', 'tea', 'porcelain']).toContain(good);
      }
    }
    const loads = new Set(Array.from({ length: 200 }, (_, key) => freight(town([...sold]), key)));
    expect(loads.has(null)).toBe(true);
    expect(loads.has('coal')).toBe(true);
    expect(loads.has('amber')).toBe(false);
    expect(freight(town([]), 1)).toBeNull();
  });

  test('coins ring only where there are coins', () => {
    expect(tender(town([], 'barter', ['coinage']))).toBe('thud');
    expect(tender(town([], 'metal'))).toBe('clink');
    for (const kind of ['coins', 'bills', 'paper'] as const) expect(tender(town([], kind))).toBe('coins');
    expect(tender(town([], 'electronic'))).toBe('thud');
    // A world saved before there was money is judged by what its people know.
    expect(tender({ techniques: ['coinage'] } as unknown as PlaceContext)).toBe('coins');
    expect(tender({ techniques: [] } as unknown as PlaceContext)).toBe('thud');
  });
});
