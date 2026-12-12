/** Who decides what is shown while the user sits back: what has happened in, the next scene out. */
import { describe, expect, test } from 'bun:test';
import { Director, placeOfScene, type Lead, type Moment, type Scene, type Stand } from '../src/app/director.ts';

let ids = 0;
const lead = (kind: Lead['kind'], importance: 1 | 2 | 3, more: Partial<Lead> = {}): Lead => ({ id: `l${ids++}`, year: 100, kind, cell: ids * 10, importance, text: kind, threads: [], ...more });
const day = (cell: number, threads: string[] = []): Stand => ({ id: `day:${cell}`, how: 'day', cell, threads });
const at = (seconds: number, idle = 0, stands: Stand[] = []): Moment => ({ at: seconds, year: 100, idle, stands: () => stands });

describe('what is shown next', () => {
  test('is the greatest of what has happened, and nothing twice', () => {
    const d = new Director();
    const [small, great] = [lead('city', 2), lead('war', 3)];
    d.hear([small, great], 0);
    expect(d.next(at(1))?.lead).toBe(great);
    expect(d.next(at(1, 5))?.lead).toBe(small);
    expect(d.next(at(1, 20))).toBeNull();
  });

  test('waits for something better, but not for long', () => {
    const d = new Director();
    d.hear([lead('city', 2)], 0);
    expect(d.next(at(1, 0))).toBeNull();
    expect(d.next(at(8, 8))).not.toBeNull();
  });

  test('forgets news that has grown old, and keeps what can still be watched', () => {
    const d = new Director();
    d.hear([lead('city', 3), lead('war', 1, { drama: { what: 'battle', years: 3 } })], 0);
    const scene = d.next(at(30, 30));
    expect(scene?.how).toBe('down');
    expect(d.next(at(31, 30))).toBeNull();
    d.hear([lead('war', 1, { year: 96, drama: { what: 'battle', years: 3 } })], 100);
    // The battle was over before anyone could get there: it is only told of.
    expect(d.next(at(101, 30))?.how).toBe('map');
  });

  test('shows how what was begun goes on and ends before anything else as great', () => {
    const d = new Director();
    d.hear([lead('war', 2, { threads: ['war:1', 'state:1', 'state:2'], opens: true })], 0);
    expect(d.next(at(1, 20))?.how).toBe('map');
    d.over(8);
    const battle = lead('war', 1, { threads: ['war:1', 'state:1'], drama: { what: 'battle', years: 3 } });
    d.hear([lead('war', 1, { threads: ['war:9'], drama: { what: 'battle', years: 3 } }), battle], 40);
    const middle = d.next(at(41, 20));
    expect(middle?.lead).toBe(battle);
    expect(middle?.how).toBe('down');
    d.over(100);
    const end = lead('peace', 2, { threads: ['war:1'], ends: true });
    d.hear([lead('peace', 2, { threads: ['war:8'], ends: true }), lead('collapse', 2, { threads: ['state:30'], ends: true }), end], 101);
    expect(d.next(at(102, 1))?.lead).toBe(end);
  });

  test('gives more weight to whatever is followed', () => {
    const d = new Director();
    const [other, ours] = [lead('city', 2), lead('city', 2, { threads: ['state:12'] })];
    d.followed.add('state:12');
    d.hear([other, ours], 0);
    expect(d.next(at(1))?.lead).toBe(ours);
  });

  test('looks at a town where it can be watched, though the news is of another', () => {
    const scene: Scene = { how: 'down', lead: lead('plague', 2, { cell: 5, drama: { what: 'ordeal', years: 4, cell: 9 } }), stand: null, worth: 1 };
    expect(placeOfScene(scene)).toBe(9);
    expect(placeOfScene({ ...scene, how: 'map' })).toBe(5);
  });

  test('shows an ordinary day now and then, and not the same town each time', () => {
    const d = new Director();
    const towns = [day(1), day(2), day(3), { ...day(4), id: 'feast:4', how: 'feast' as const }];
    const seen: Scene[] = [];
    for (let t = 0; t < 900; t += 5) {
      // News all the time, of the same few kinds.
      if (t % 20 === 0) d.hear([lead((['war', 'city', 'invention'] as const)[(t / 20) % 3], 2)], t);
      const scene = d.next(at(t, 5, towns));
      if (scene) seen.push(scene);
    }
    const ordinary = seen.filter((s) => s.stand);
    expect(ordinary.length).toBeGreaterThan(2);
    expect(ordinary.length).toBeLessThan(seen.length / 2);
    expect(new Set(ordinary.map((s) => s.stand!.how)).size).toBe(2);
    for (let i = 1; i < ordinary.length; i++) expect(ordinary[i].stand!.cell).not.toBe(ordinary[i - 1].stand!.cell);
  });

  test('takes turns between the faiths instead of telling of the same one again', () => {
    const d = new Director();
    const faith = (id: number): Stand => ({ id: `faith:${id}`, how: 'faith', cell: -1, threads: [`faith:${id}`] });
    const seen: string[] = [];
    for (let t = 0; t < 600; t += 10) {
      const scene = d.next(at(t, 10, [faith(1), faith(2), day(t), day(t + 1)]));
      if (scene) seen.push(scene.stand!.id);
    }
    const faiths = seen.filter((id) => id.startsWith('faith'));
    expect(faiths.length).toBeGreaterThan(2);
    for (let i = 1; i < faiths.length; i++) expect(faiths[i]).not.toBe(faiths[i - 1]);
  });

  test('does not go down among the houses again and again', () => {
    const d = new Director();
    let downs = 0;
    for (let t = 0; t < 600; t += 10) {
      d.hear([lead('war', 2, { threads: [`war:${t}`], drama: { what: 'battle', years: 3 } }), lead('city', 2)], t);
      if (d.next(at(t, 5))?.how === 'down') downs++;
    }
    expect(downs).toBeGreaterThan(1);
    expect(downs).toBeLessThan(21);
  });

  test('tells the same story of the same history', () => {
    const tell = () => {
      const d = new Director();
      const out: string[] = [];
      for (let t = 0; t < 300; t += 7) {
        d.hear([{ ...lead(t % 2 ? 'war' : 'faith', ((t % 3) + 1) as 1 | 2 | 3), id: `e${t}`, cell: t }], t);
        const scene = d.next(at(t, t % 12, [day(1), day(2)]));
        if (scene) out.push(`${scene.how} ${(scene.lead ?? scene.stand)!.id}`);
      }
      return out;
    };
    expect(tell()).toEqual(tell());
  });
});
