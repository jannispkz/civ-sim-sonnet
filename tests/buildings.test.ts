/** What people build follows from where they live, what is at hand there and how far their craft has come. */
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { cellAt, cellLat, cellLon, CELLS } from '../src/shared/grid.ts';
import { TECHNIQUES, type Technique } from '../src/shared/world.ts';
import { paintProp } from '../src/street/art.ts';
import type { Brush } from '../src/street/draw.ts';
import { ELDERS, elderOf, leavesOf } from '../src/street/elder.ts';
import { examplePlace } from '../src/street/examples.ts';
import { conditions, Ground, type Prop } from '../src/street/place.ts';
import { houseStyle, type Style, styleFor } from '../src/street/style.ts';
import { CRAFTS, craftOf, FAMED, FAMED_FROM, type Family, LANDMARKS, leafy, mannerOf, sanctuaryOf, WAYS, wayOf } from '../src/street/ways.ts';

const earth = readEarth();
const until = (last: Technique) => TECHNIQUES.slice(0, TECHNIQUES.indexOf(last) + 1) as Technique[];
const known: Record<(typeof CRAFTS)[number], Technique[]> = {
  first: ['farming', 'pottery'],
  bronze: until('riding'),
  iron: until('aqueducts'),
  middle: until('gunpowder'),
  late: until('banking'),
};
const spots = {
  ganges: cellAt(83, 25.5),
  mesopotamia: cellAt(44.9, 31.4),
  nile: cellAt(30.9, 27.6),
  britain: cellAt(-1, 52.5),
  germany: cellAt(10, 51.5),
  russia: cellAt(41, 58),
  steppe: cellAt(65, 46),
  italy: cellAt(12.6, 42),
  china: cellAt(114.6, 35.1),
  japan: cellAt(135.6, 34.9),
  siam: cellAt(101, 15),
  borneo: cellAt(114, 0),
  sahel: cellAt(-4, 14.5),
  congo: cellAt(20, -3),
  andes: cellAt(-72, -13.5),
  yucatan: cellAt(-89, 18),
  newYork: cellAt(-74.5, 42),
  amazon: cellAt(-60, -3),
};
type Spot = keyof typeof spots;
const people = examplePlace(1).culture;
const styleAt = (cell: number, craft: keyof typeof known, culture = people) => styleFor({ cell, culture, techniques: known[craft] }, earth);
/** Every kind of house that stands in a place. */
const houses = (style: Style): Style[] => (style.beside ? [style, style.beside] : [style]);
const families = (spot: Spot, craft: keyof typeof known) => houses(styleAt(spots[spot], craft)).map((s) => s.family);

describe('the building of a place', () => {
  test('follows from its climate and its materials', () => {
    for (const craft of ['bronze', 'iron', 'middle', 'late'] as const) {
      for (const spot of ['mesopotamia', 'nile'] as const) {
        const style = styleAt(spots[spot], craft);
        expect([spot, style.family, style.walls, style.cover]).toEqual([spot, 'flat', 'mud', 'earth']);
        expect(style.courtyard).toBe(true);
      }
      expect(styleAt(spots.russia, craft).walls).toBe('log');
      expect(styleAt(spots.siam, craft).stilts).toBe(true);
      expect(styleAt(spots.siam, craft).pitch).toBeGreaterThan(1.4);
    }
    // Reeds in the marshes before there is brick, thatch where rain is heavy.
    expect(styleAt(spots.mesopotamia, 'first').walls).toBe('reed');
    for (const spot of ['borneo', 'congo', 'amazon', 'yucatan'] as const) expect(styleAt(spots[spot], 'bronze').cover).toBe('thatch');
    expect(families('sahel', 'iron')).toEqual(['flat', 'round']);
    expect(styleAt(spots.andes, 'bronze').walls).toBe('stone');
    expect(styleAt(spots.steppe, 'first').walls).toBe('felt');
  });

  test('changes with the age, and not with who lives there', () => {
    expect(families('britain', 'first')).toEqual(['round']);
    expect(styleAt(spots.germany, 'iron').frame).toBe(false);
    expect(styleAt(spots.germany, 'middle').frame).toBe(true);
    expect(styleAt(spots.china, 'bronze').family).toBe('hip');
    expect(styleAt(spots.china, 'iron').family).toBe('eaves');
    const others = [0, 2, 3, 4, 5].map((i) => examplePlace(i).culture);
    for (const spot of Object.keys(spots) as Spot[]) {
      for (const craft of CRAFTS) {
        const one = styleAt(spots[spot], craft), known = new Set<string>();
        for (const culture of others) {
          const other = styleAt(spots[spot], craft, culture);
          expect([other.family, other.walls, other.cover, other.way]).toEqual([one.family, one.walls, one.cover, one.way]);
          known.add(other.accent + other.second + other.wall.front);
        }
        // What does differ is their colours.
        expect(known.size).toBeGreaterThan(2);
      }
    }
  });

  test('is never plainly out of its place, anywhere on Earth', () => {
    for (let cell = 0; cell < CELLS; cell += 37) {
      if (!(earth.flags[cell] & 1)) continue;
      const lon = cellLon(cell), lat = cellLat(cell);
      for (const craft of CRAFTS) {
        const manner = mannerOf(earth, cell, craft);
        const all: Family[] = [manner.family, ...(manner.other ? [manner.other.family] : [])];
        // Half timbering needs woods and frost, and people who can build so.
        if (manner.frame) {
          expect(['middle', 'late']).toContain(craft);
          expect(Math.abs(lat)).toBeGreaterThan(40);
          expect(lon > -12 && lon < 60).toBe(true);
          expect(earth.rain[cell]).toBeGreaterThan(200);
        }
        // Swept eaves belong to the far east, stepped gables to the brick towns of the north.
        if (all.includes('eaves')) expect(lon).toBeGreaterThan(90);
        if (all.includes('step')) expect(lat).toBeGreaterThan(40);
        if (all.includes('dome')) expect(earth.rain[cell]).toBeLessThan(1000);
        if (all.includes('flat')) expect(earth.rain[cell]).toBeLessThan(2000);
        if (manner.stilts) expect(earth.tempMean[cell]).toBeGreaterThan(8);
        if (craft === 'first' || craft === 'bronze') {
          expect(manner.chimney).toBe(false);
          expect(['tile', 'grey', 'slate']).not.toContain(manner.cover);
        }
      }
    }
  });

  test('is the same every time, and a town keeps it until its craft changes', () => {
    for (const spot of Object.keys(spots) as Spot[]) {
      expect(styleAt(spots[spot], 'iron')).toEqual(styleAt(spots[spot], 'iron'));
      // Learning something that has nothing to do with building changes nothing.
      const more = styleFor({ cell: spots[spot], culture: people, techniques: [...known.late, 'telegraph', 'radio'] }, earth);
      expect(more.look).toBe(styleAt(spots[spot], 'late').look);
    }
    expect(CRAFTS.map((craft) => craftOf(known[craft]))).toEqual([...CRAFTS]);
    const style = styleAt(spots.sahel, 'iron');
    const picks = Array.from({ length: 200 }, (_, i) => houseStyle(style, i / 200).family);
    expect(new Set(picks)).toEqual(new Set(['flat', 'round']));
    expect(picks.filter((family) => family === 'round').length / 200).toBeCloseTo(style.share, 1);
  });
});

describe('the houses of the gods', () => {
  test('are of their land, their age and their kind of faith', () => {
    expect(sanctuaryOf('dry', 'bronze', 'temple')).toBe('ziggurat');
    expect(sanctuaryOf('dry', 'bronze', 'temple', true)).toBe('pylon');
    expect(sanctuaryOf('dry', 'middle', 'prophetic')).toBe('domed');
    expect(sanctuaryOf('maize', 'bronze', 'temple')).toBe('steps');
    expect(sanctuaryOf('east', 'iron', 'temple')).toBe('pagoda');
    expect(sanctuaryOf('ganges', 'bronze', 'prophetic')).toBe('platform');
    expect(sanctuaryOf('south', 'iron', 'temple')).toBe('columns');
    for (const way of WAYS) {
      // Nobody vaults a hall of stone or hangs a lantern over it in the bronze age.
      for (const kind of ['temple', 'prophetic'] as const) for (const craft of ['first', 'bronze'] as const) expect(['lantern', 'domed', 'staves', 'pagoda', 'curvedtower', 'bell']).not.toContain(sanctuaryOf(way, craft, kind));
      const kinds = (['ancestral', 'temple', 'prophetic', 'philosophical'] as const).map((kind) => sanctuaryOf(way, 'iron', kind));
      expect(new Set(kinds).size).toBeGreaterThanOrEqual(3);
    }
  });

  test('can all be painted, wherever and whenever they stand', () => {
    const place = examplePlace(2), weather = conditions(place, earth);
    const seen = new Set<string>();
    for (const cell of Object.values(spots)) {
      for (const craft of CRAFTS) {
        for (const kind of ['ancestral', 'temple', 'prophetic', 'philosophical'] as const) {
          const style = styleAt(cell, craft);
          const ground = { style, place: { ...place, faith: { ...place.faith!, kind } } } as unknown as Ground;
          const c = createCanvas(260, 260).getContext('2d');
          c.translate(130, 190);
          paintProp(c as unknown as Brush, ground, { kind: kind === 'ancestral' ? 'shrine' : 'temple', u: 0, v: 0, key: 7, variant: 0 } as Prop, weather);
          const data = c.getImageData(0, 0, 260, 260).data;
          let painted = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 200) painted++;
          expect(painted).toBeGreaterThan(500);
          seen.add(sanctuaryOf(style.way, craft, kind, style.nile));
        }
      }
    }
    expect(seen.size).toBeGreaterThan(18);
  });
});

describe('the shelters of foragers', () => {
  test('are leaves and grass where it is warm and green, and hides elsewhere', () => {
    const warm = (spot: Spot, craft: keyof typeof known = 'first') => {
      const style = styleAt(spots[spot], craft);
      return leafy(style.way, style.climate, style.craft);
    };
    for (const spot of ['borneo', 'congo', 'amazon', 'siam'] as const) expect([spot, warm(spot)]).toEqual([spot, true]);
    for (const spot of ['britain', 'russia', 'steppe', 'mesopotamia', 'nile', 'japan', 'andes'] as const) expect([spot, warm(spot)]).toEqual([spot, false]);
    // A tent in a later town is canvas, wherever it stands.
    expect(warm('borneo', 'late')).toBe(false);
  });
});

describe('the elder tree', () => {
  const at = (cell: number, key = 1) => elderOf(earth, cell, key);
  test('is one that grows there', () => {
    expect(at(spots.sahel)).toBe('baobab');
    expect(at(cellAt(30, -18))).toBe('baobab');
    expect(at(spots.congo)).toBe('kapok');
    expect(at(spots.amazon)).toBe('kapok');
    expect(at(spots.ganges)).toBe('banyan');
    expect(at(spots.britain)).toBe('oak');
    expect(at(spots.newYork)).toBe('maple');
    expect(at(spots.russia)).toBe('spruce');
    expect(at(spots.china)).toBe('ginkgo');
    expect(new Set(Array.from({ length: 40 }, (_, key) => at(spots.japan, key)))).toEqual(new Set(['cherry', 'ginkgo']));
  });

  test('blossoms only where and when such trees do, and is never pink in Africa', () => {
    const pink = (colour: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
      return r > g && b > g;
    };
    for (const elder of ELDERS) {
      for (const season of ['Spring', 'Summer', 'Autumn', 'Winter']) {
        for (const temperature of [-5, 12, 28]) {
          const leaves = leavesOf(elder, season, temperature);
          expect([elder, season, Boolean(leaves?.some(pink))]).toEqual([elder, season, elder === 'cherry' && season === 'Spring']);
        }
      }
    }
    expect(leavesOf('oak', 'Winter', 0)).toBeNull();
    expect(leavesOf('baobab', 'Winter', 20)).not.toBeNull();
  });
});

test('a hospital carries no red cross', () => {
  // In the industrial city and in the modern one.
  for (const index of [4, 5]) {
    const place = examplePlace(index), ground = new Ground(place, earth);
    const paint = createCanvas(160, 160), c = paint.getContext('2d');
    c.translate(80, 110);
    paintProp(c as unknown as Brush, ground, { kind: 'hospital', u: 0, v: 0, key: 5, variant: 0.4 } as Prop, conditions(place, earth));
    const { data } = c.getImageData(0, 0, 160, 160);
    const count = (r: number, g: number, b: number) => {
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b) n++;
      return n;
    };
    expect(count(0x35, 0x61, 0x8a)).toBeGreaterThan(20);
    expect(count(0xa3, 0x53, 0x49)).toBe(0);
  }
});

describe('what a town is known for', () => {
  test('suits its country, never changes, and waits until it can be built', () => {
    for (const way of WAYS) for (const landmark of FAMED[way]) expect(LANDMARKS).toContain(landmark);
    for (const craft of CRAFTS) {
      const place = { ...examplePlace(2), techniques: known[craft] };
      const ground = new Ground(place, earth), full = new Ground({ ...place, techniques: known.late }, earth);
      expect(ground.landmark).toBe(full.landmark);
      const stands = ground.props.some((p) => p.kind === 'landmark');
      expect(stands).toBe(ground.famous);
      expect(stands).toBe(CRAFTS.indexOf(craft) >= CRAFTS.indexOf(FAMED_FROM[ground.landmark]));
    }
    // Bell towers are a thing of the middle ages everywhere.
    for (const landmark of ['belltower', 'twins'] as const) expect(FAMED_FROM[landmark]).toBe('middle');
    expect(wayOf(earth, spots.britain)).toBe('north');
    expect(wayOf(earth, spots.newYork)).toBe('bark');
  });
});
