/** Friends and rivals as the state card, the wars sheet and the map of camps tell them. */
import { afterAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import type { PolityInfo, Tie, WarRecord } from '../src/shared/world.ts';
import { Cause } from '../src/shared/world.ts';
import type { Session } from '../src/app/session.ts';

const page = openPage(1280, 720);
const { render } = await import('preact');
const { ColdFront, Standing } = await import('../src/app/Diplomacy.tsx');
const { coldWars, reasons, relationsOf } = await import('../src/app/diplomacy.ts');
const { beginning, campsOf, ending, warsOf } = await import('../src/app/wars.ts');
const { UNALIGNED, blocs, campColours, fillCamps } = await import('../src/atlas/camps.ts');

afterAll(() => page.close());

const polity = (id: number, bloc?: number): PolityInfo => ({ id, name: `State ${id}`, hue: id * 40, government: 'kingdom', capital: 0, ruler: 'Ada', founded: 0, population: 1000 * (10 - id), areaKm2: 1000, overlord: 0, atWarWith: [], ...(bloc === undefined ? null : { bloc }) });

const ties: Tie[] = [
  { a: 1, b: 2, kind: 'alliance', since: 1900, why: Cause.Marriage | Cause.Faith | Cause.Neighbours },
  { a: 1, b: 3, kind: 'rivalry', since: 1950, why: Cause.ColdWar | Cause.Bomb | Cause.Faith },
  { a: 3, b: 4, kind: 'alliance', since: 1951, why: Cause.Government },
  { a: 1, b: 5, kind: 'tribute', since: 1800, why: Cause.Beaten },
];
const polities = [polity(1, 1), polity(2, 1), polity(3, 3), polity(4, 3), polity(5, 1), polity(6)];
const world = { polities, ties, leagues: [{ id: 1, name: 'Assembly of Nations', founded: 1920, cell: 0, members: [1, 2, 3] }] };

const opened: [string, number][] = [];
let mapped = 0;
const session = { shown: world, openCard: (kind: string, id: number) => opened.push([kind, id]), showBlocs: () => mapped++ } as unknown as Session;

function show(what: preact.ComponentChild): HTMLElement {
  const root = document.createElement('div');
  render(what, root);
  return root;
}

describe('relations', () => {
  test('are told from the side of the state asked about, with what holds them', () => {
    const one = relationsOf(world, 1);
    expect([one.allies, one.rivals, one.paidBy, one.pays].map((list) => list.map((bond) => bond.other.id))).toEqual([[2], [3], [5], []]);
    expect(relationsOf(world, 5).pays.map((bond) => bond.other.id)).toEqual([1]);
    // What divides two states is no reason for their alliance, nor what they share for their quarrel.
    expect(reasons(ties[0])).toBe('ruling houses joined by marriage, one faith, a shared border');
    expect(reasons(ties[1])).toBe('a cold war, both hold the bomb');
    expect(coldWars(world).map((cold) => cold.sides.map((side) => side.id))).toEqual([[1, 3]]);
  });

  test('stand on the state card, with the camp and the body it belongs to', () => {
    const card = show(<Standing session={session} id={1} />);
    expect(card.textContent).toContain('AlliesState 2');
    expect(card.textContent).toContain('RivalsState 3a cold war, both hold the bomb, since 1950');
    expect(card.textContent).toContain('Paid tribute byState 5beaten in war');
    expect(card.textContent).toContain('Leads a camp of 3 states.');
    expect(card.textContent).toContain('Member of the Assembly of Nations, founded 1920.');
    const link = [...card.querySelectorAll('button')].find((b) => b.textContent === 'See the camps on the map')!;
    link.click();
    expect(mapped).toBe(1);
    card.querySelector('button')!.click();
    expect(opened).toEqual([['state', 2]]);
    expect(show(<Standing session={session} id={6} />).textContent).toBe('');
  });

  test('stand beside the wars as cold wars and the friends on either side', () => {
    const sheet = show(<ColdFront session={session} />);
    expect(sheet.textContent).toContain('State 1 against State 3');
    expect(sheet.textContent).toContain('Since 1950: both hold the bomb.');
    expect(sheet.textContent).toContain('With State 1: State 2.');
    expect(sheet.textContent).toContain('With State 3: State 4.');
    expect(sheet.textContent).toContain('The Assembly of Nations, founded 1920, has 3 members.');
    expect(show(<ColdFront session={{ shown: { polities } } as unknown as Session} />).textContent).toBe('');
  });
});

describe('the map of camps', () => {
  test('gives each camp one colour, its leader first, and grey to those in none', () => {
    const camps = blocs(world);
    expect(camps.map((camp) => camp.members.map((member) => member.id))).toEqual([[1, 2, 5], [3, 4]]);
    expect(camps[0].color).not.toEqual(camps[1].color);
    const colours = campColours(world);
    expect(colours.get(5)).toEqual(camps[0].color);
    expect(colours.get(6)).toEqual(UNALIGNED);
    const table = new Uint8Array(65536 * 4);
    fillCamps(table, world);
    expect([...table.slice(4 * 4, 4 * 4 + 4)]).toEqual([...camps[1].color, 255]);
    expect(table[0 + 3]).toBe(0);
  });

  test('keeps the colour of a camp that another grows past', () => {
    const before = blocs(world).map((camp) => [camp.lead.id, camp.color]);
    const grown = { polities: polities.map((p) => (p.id === 4 ? { ...p, population: 1_000_000 } : p)) };
    const after = blocs(grown);
    expect(after[0].lead.id).toBe(3);
    for (const [id, color] of before) expect(after.find((camp) => camp.lead.id === id)!.color).toEqual(color as [number, number, number]);
  });
});

describe('wars fought for a friend', () => {
  const record = (id: number, over: Partial<WarRecord>): WarRecord => ({ id, sides: [1, 2], names: ['One', 'Two'], hues: [10, 20], began: 100, cell: 5, taken: [0, 0], held: [0, 0], dead: [0, 0], ...over });

  test('say for whom they are fought, and that they end with the friend\'s war', () => {
    const wars = warsOf({ polities: [], warLog: [record(1, { sides: [3, 1], names: ['Three', 'One'], aid: 1, why: { by: 'ally', friend: 'Two', side: 0 }, ended: 110, end: { how: 'ally' } }), record(2, { sides: [1, 4], names: ['One', 'Four'], great: 1, why: { by: 'ally', friend: 'Two', side: 1 } })] });
    expect(wars.map((war) => beginning(war)!.text)).toEqual(['Three went to war with One to stand by Two.', 'Four went to war with One to stand by Two.']);
    expect(ending(wars[0])).toBe("It ended with the friend's war it was joined for.");
  });

  test('say when the quarrel was between rivals, or a broken word', () => {
    const [feud, broken] = warsOf({ polities: [], warLog: [record(1, { why: { by: 'quarrel', feud: true } }), record(2, { why: { by: 'quarrel', betrayal: true } })] });
    expect(beginning(feud)!.favoured).toContain('One and Two were already rivals');
    expect(beginning(broken)!.text).toBe('One broke its word and turned on its ally.');
  });

  test('of a great war are told as two sides', () => {
    const wars = warsOf({ polities: [], warLog: [record(1, { great: 1 }), record(2, { sides: [3, 2], names: ['Three', 'Two'], great: 1 }), record(3, { sides: [1, 4], names: ['One', 'Four'], great: 1 })] });
    expect(campsOf(wars)).toEqual([['One', 'Three'], ['Two', 'Four']]);
  });
});
