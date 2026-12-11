/** The panels that say why: the card of a state, standing or fallen, the wars and the place, on a real world. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';

const page = openPage(1280, 720);
const { render } = await import('preact');
const { SidePanel } = await import('../src/app/Panels.tsx');
const { fallLines, troubleLines } = await import('../src/app/affairs.ts');
const { WarsSheet } = await import('../src/app/Wars.tsx');
const { beginning, warsOf } = await import('../src/app/wars.ts');
const { Session, Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { connect } = await import('../src/history/client.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { PERILS, steadiness } = await import('../src/app/affairs.ts');

const earth = readEarth();
const createHistoryClient = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const shell = new Shell(earth, memoryVault(), { createHistoryClient, createRegister });
const root = document.createElement('div');
let session: InstanceType<typeof Session>;

const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string) => all(selector).map((el) => el.textContent);
const show = async () => {
  render(<SidePanel session={session} />, root);
  await page.frames(3);
};

beforeAll(async () => {
  document.body.append(root);
  const client = await createHistoryClient({ seed: 'hearth' });
  session = new Session(shell, client, createRegister('hearth'), null);
  await client.advanceTo(-2000);
  await page.frames(3);
}, 120_000);

afterAll(async () => {
  session.close();
  render(null, root);
  await page.close();
});

describe('the card of a state', () => {
  test('says who rules, how steady it is and what pulls at it', async () => {
    const states = session.shown.polities;
    // The one with the most pulling at it.
    const state = [...states].sort((a, b) => b.affairs!.pulls.filter((x) => x <= -0.01).length - a.affairs!.pulls.filter((x) => x <= -0.01).length)[0];
    session.openCard('state', state.id);
    await show();
    expect(text('.ruler-name')).toEqual([state.ruler]);
    expect(all('.trait').length).toBeGreaterThan(0);
    expect(text('.steadiness')[0]).toStartWith(steadiness(state.affairs!.stability));
    expect(text('.condition h4')).toContain('Pulling it down');
    expect(all('.pulls li').length).toBe(state.affairs!.pulls.filter((x) => Math.abs(x) >= 0.01).length);
    expect(Number(root.querySelector('[role=meter]')!.getAttribute('aria-valuenow'))).toBe(Math.round(state.affairs!.stability * 100));
  });

  test('warns of what its weakness brings', async () => {
    const weak = session.shown.polities.find((p) => p.affairs!.perils?.includes('prey'));
    expect(weak).toBeDefined();
    session.openCard('state', weak!.id);
    await show();
    expect(text('.peril')).toContain(PERILS.prey);
  });
});

describe('the wars', () => {
  test('say why they began and how each side is holding up', async () => {
    const fought = () => warsOf(session.shown).find((w) => w.ended === undefined);
    // History runs on to a time when a war is being fought.
    for (let i = 0; i < 40 && !fought(); i++) {
      await session.history.advanceTo(session.live.year + 10);
      await page.frames(2);
    }
    const war = fought()!;
    expect(war).toBeDefined();
    session.openWar(war.id);
    render(<WarsSheet session={session} />, root);
    await page.frames(3);
    const account = all('.war-account').find((el) => el.textContent!.includes(`${war.sides[0].name} picked the quarrel.`))!;
    expect(account).toBeDefined();
    for (const line of beginning(war)!.favoured) expect(account.textContent).toContain(line);
    expect(account.querySelectorAll('.war-wear')).toHaveLength(2);
    expect(account.querySelector('.war-holding')!.textContent).toContain('worn out');
  }, 60_000);

  test('say how an old one ended', async () => {
    const over = warsOf(session.shown).filter((w) => w.ended !== undefined);
    expect(over.length).toBeGreaterThan(0);
    const war = over.sort((a, b) => b.ended! - a.ended!)[0];
    session.openSheet(null);
    session.openWar(war.id);
    render(null, root);
    render(<WarsSheet session={session} />, root);
    await page.frames(3);
    expect(text('.war-end').some((line) => line!.startsWith('It ended'))).toBe(true);
  });
});

describe('a state that has fallen', () => {
  test('says how and why', async () => {
    session.openSheet(null);
    // Any state that is not on the map any more, as the old wars list them.
    const war = warsOf(session.shown).find((w) => w.sides.some((side) => !session.polity(side.id)))!;
    const lost = war.sides.find((side) => !session.polity(side.id))!;
    session.openWar(war.id);
    render(null, root);
    render(<WarsSheet session={session} />, root);
    await page.frames(3);
    const button = all('button.war-gone').find((el) => el.textContent === lost.name)!;
    button.click();
    render(null, root);
    await show();
    for (let i = 0; i < 100 && !root.querySelector('.fall'); i++) await page.frames(2);
    const kept = session.obituary(lost.id)!;
    expect(text('.eyebrow')[0]).toEndWith(', fallen');
    expect(text('.fall .account')).toEqual(fallLines(kept.fall, kept.ended!));
    expect(all('button').map((b) => b.textContent)).not.toContain('Show on the map');
  });
});

describe('the panel of a place', () => {
  test('names the sickness and its toll', async () => {
    // Make sure there is a sickness to find: send one.
    const state = [...session.shown.polities].sort((a, b) => b.population - a.population)[0];
    session.closeCard();
    expect((await session.history.act({ kind: 'plague', cell: state.capital, severity: 'terrible' })).ok).toBe(true);
    await page.frames(3);
    const place = await session.history.place(state.capital);
    const plague = troubleLines(session.shown.cells.strife[state.capital], place).find((line) => line.text.includes('You sent it'))!;
    expect(plague.text).toMatch(/is here, and kills about \d+% of the people\. You sent it\./);
    session.select(state.capital);
    for (let i = 0; i < 100 && !all('.troubles').some((el) => el.textContent === plague.text); i++) {
      await show();
      await page.frames(2);
    }
    expect(text('.troubles')).toContain(plague.text);
  });
});
