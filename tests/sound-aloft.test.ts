/** What is heard from above the streets: where, at what height, in what weather and in what trouble. */
import { describe, expect, test } from 'bun:test';
import { Camera } from '../src/atlas/camera.ts';
import { readEarth } from '../src/earth/node.ts';
import { CELLS, cellAt } from '../src/shared/grid.ts';
import { Strife, type WorldSnapshot } from '../src/shared/world.ts';
import { aloftSounds, heights, NOTHING } from '../src/sound/aloft.ts';
import type { SoundName } from '../src/sound/bank.ts';
import { Ear, type Listening } from '../src/sound/listen.ts';
import { soundscape, type View } from '../src/sound/mix.ts';
import { personSounds } from '../src/sound/person.ts';
import type { Scape } from '../src/sound/scape.ts';
import { hourAt, survey } from '../src/sound/survey.ts';
import { conditions, type Weather } from '../src/street/place.ts';
import { position } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth();

/** A world with nobody in it and its forests standing. */
function world(change: Partial<WorldSnapshot> = {}): WorldSnapshot {
  const cells = {
    population: new Float32Array(CELLS),
    polity: new Uint16Array(CELLS),
    culture: new Uint16Array(CELLS),
    faith: new Uint16Array(CELLS),
    farmed: new Uint8Array(CELLS),
    forest: new Uint8Array(CELLS),
    urban: new Uint8Array(CELLS),
    light: new Uint8Array(CELLS),
    wealth: new Uint8Array(CELLS),
    strife: new Uint8Array(CELLS),
  };
  return { year: 1500, cells, polities: [], cities: [], cultures: [], faiths: [], routes: [], stats: {} as WorldSnapshot['stats'], ...change };
}

/** Sets something on every cell within so many degrees of a place. */
function around(layer: { [cell: number]: number }, lon: number, lat: number, value: number, degrees = 6): void {
  for (let y = lat - degrees; y <= lat + degrees; y += 0.25) {
    for (let x = lon - degrees; x <= lon + degrees; x += 0.25) layer[cellAt(x, y)] = value;
  }
}

const PLACES = {
  france: [2.3, 46.6],
  amazon: [-63, -4],
  sahara: [10, 23],
  atlantic: [-35, 30],
  brittany: [-4.3, 48.2],
} as const;

/** Heights by camera scale. */
const COUNTRY = 1500;
const REGION = 90;
const GLOBE = 0;

const MILD: Weather = { when: 1900.5, season: 'Summer', sky: 'Clear', dawn: 300, dusk: 1200, temperature: 20, weekday: 0, day: 0, month: 'Jun', date: 1 };

interface Look {
  place?: keyof typeof PLACES;
  px?: number;
  minute?: number;
  sky?: Partial<Weather> | ((cell: number) => Weather);
  shown?: WorldSnapshot;
}

function cameraAt(place: keyof typeof PLACES, px: number): Camera {
  const camera = new Camera();
  camera.resize(1440, 860);
  const [lon, lat] = PLACES[place];
  camera.view = { lon, lat, scale: px || camera.globeScale };
  return camera;
}

function looked({ place = 'france', px = COUNTRY, minute = 720, sky, shown = world() }: Look) {
  const camera = cameraAt(place, px);
  const frame = { width: 1440, height: 860, focus: camera.focus };
  return survey({ earth, camera, shown, minute, sky: typeof sky === 'function' ? sky : () => ({ ...MILD, ...sky }) }, frame);
}

function listen(look: Look = {}): Scape {
  const { place = 'france', px = COUNTRY, minute = 720 } = look;
  const view: View = {
    width: 1440,
    height: 860,
    focus: cameraAt(place, px).focus,
    px,
    minute,
    paused: false,
    lapse: false,
    towns: [],
    weather: null,
    land: null,
    aloft: looked(look),
    follow: null,
  };
  return soundscape(view);
}

const strength = (s: Scape, sound: SoundName) =>
  Math.max(0, ...s.beds.filter((b) => b.sound === sound).map((b) => b.gain), ...s.emitters.filter((e) => e.sound === sound).flatMap((e) => e.spots.map((p) => p.gain)));
const names = (s: Scape) => new Set<SoundName>([...s.beds.map((b) => b.sound), ...s.emitters.map((e) => e.sound)]);

const peopled = (lon: number, lat: number, people: number, light = 0, change: Partial<WorldSnapshot> = {}) => {
  const shown = world(change);
  around(shown.cells.population, lon, lat, people);
  around(shown.cells.light, lon, lat, light);
  return shown;
};

describe('what is under the camera', () => {
  test('the sea is heard over the sea, and birds in the woods', () => {
    for (const px of [COUNTRY, REGION]) {
      const sea = listen({ place: 'atlantic', px });
      expect(strength(sea, 'sea')).toBeGreaterThan(0.2);
      expect(strength(sea, 'songbird')).toBe(0);
      expect(strength(sea, 'leaves')).toBe(0);
    }
    const shown = world();
    around(shown.cells.forest, ...PLACES.france, 200);
    const woods = listen({ shown });
    expect(strength(woods, 'songbird')).toBeGreaterThan(0.1);
    expect(strength(woods, 'leaves')).toBeGreaterThan(0.1);
    expect(strength(woods, 'sea')).toBe(0);
    expect(strength(listen({ place: 'amazon' }), 'jungleBird')).toBeGreaterThan(0.1);
    // Sand has the wind, a bird once in a long while, and nothing else.
    const sand = listen({ place: 'sahara' });
    expect([...names(sand)].sort()).toEqual(['songbird', 'wind']);
    expect(sand.emitters[0].every).toBeGreaterThan(20);
    expect(strength(listen({ place: 'brittany' }), 'surf')).toBeGreaterThan(0.1);
  });

  test('each height has its own sound', () => {
    const country = names(listen({ px: COUNTRY }));
    const region = names(listen({ px: REGION }));
    const globe = names(listen({ px: GLOBE }));
    expect(country.has('songbird')).toBe(true);
    expect(country.has('altitude')).toBe(false);
    expect(region.has('altitude')).toBe(true);
    expect(globe.has('altitude')).toBe(true);
    expect(globe.has('songbird')).toBe(false);
    expect(strength(listen({ px: GLOBE }), 'altitude')).toBeGreaterThan(strength(listen({ px: REGION }), 'altitude'));
    // Out at the globe the Atlantic side of the world still has its swell.
    expect(strength(listen({ place: 'atlantic', px: GLOBE }), 'sea')).toBeGreaterThan(0.15);
  });

  test('night is not day', () => {
    const night = listen({ minute: 60 });
    expect(strength(night, 'crickets')).toBeGreaterThan(0.2);
    expect(strength(night, 'songbird')).toBe(0);
    const day = listen({ minute: 720 });
    expect(strength(day, 'crickets')).toBe(0);
    expect(strength(day, 'songbird')).toBeGreaterThan(0);
  });

  test('weather and season', () => {
    const rain = listen({ sky: { sky: 'Rain' } });
    expect(strength(rain, 'farRain')).toBeGreaterThan(0.4);
    expect(strength(listen({ px: REGION, sky: { sky: 'Rain' } }), 'farRain')).toBeGreaterThan(0.3);
    expect(strength(listen({ px: GLOBE, sky: { sky: 'Rain' } }), 'farRain')).toBe(0);
    expect(listen({ sky: { sky: 'Snow', season: 'Winter', temperature: -4 } }).hush).toBeGreaterThan(0.5);
    const summer = looked({});
    const winter = looked({ sky: { season: 'Winter', temperature: 2 } });
    expect(winter.songbirds).toBeLessThan(summer.songbirds * 0.4);
    expect(winter.chill).toBeGreaterThan(summer.chill);
    // Rain over part of the view is heard in part: one wet cell does not drench a region.
    const spotty = looked({ px: REGION, sky: (cell) => ({ ...MILD, sky: cell % 3 === 0 ? 'Rain' : 'Clear' }) });
    expect(spotty.rain).toBeGreaterThan(0.1);
    expect(spotty.rain).toBeLessThan(0.7);
  });

  test('empty land is silent of people; peopled land stirs; lit land hums', () => {
    expect(strength(listen(), 'hamlets')).toBe(0);
    expect(strength(listen(), 'cityHum')).toBe(0);
    for (const px of [COUNTRY, REGION]) {
      const farmed = listen({ px, shown: peopled(...PLACES.france, 40000) });
      expect(strength(farmed, 'hamlets')).toBeGreaterThan(0.15);
      expect(strength(farmed, 'cityHum')).toBe(0);
      const lit = listen({ px, shown: peopled(...PLACES.france, 120000, 200) });
      expect(strength(lit, 'cityHum')).toBeGreaterThan(0.3);
      expect(strength(lit, 'hamlets')).toBe(0);
    }
    // A thin scatter of foragers is not a stir.
    expect(strength(listen({ shown: peopled(...PLACES.france, 30) }), 'hamlets')).toBeLessThan(0.02);
  });

  test('a town rings a bell where there are roads, and beats a drum before them', () => {
    const [lon, lat] = PLACES.france;
    const town = { id: 1, name: 'Here', cell: cellAt(lon, lat), population: 20000, kind: 'town' as const, polity: 0, founded: 0, capital: false, port: false, walled: false, ruined: false };
    const shown = peopled(lon, lat, 20000, 0, { cities: [town] });
    expect(strength(listen({ shown }), 'templeDrum')).toBeGreaterThan(0.05);
    expect(strength(listen({ shown }), 'bell')).toBe(0);
    const road = { kind: 'road' as const, points: [lon - 1, lat, lon + 1, lat], weight: 0.5 };
    expect(strength(listen({ shown: { ...shown, routes: [road] } }), 'bell')).toBeGreaterThan(0.05);
  });

  test('what passes near is heard: ships, trains and aircraft only once there are such', () => {
    const [lon, lat] = PLACES.france;
    const line = (kind: 'rail' | 'air' | 'sea' | 'maglev', at: readonly [number, number] = PLACES.france) => ({ kind, points: [at[0] - 2, at[1], at[0] + 2, at[1]], weight: 0.8 });
    const quiet = names(listen());
    for (const sound of ['whistle', 'plane', 'shipHorn', 'creak', 'maglev'] as const) expect(quiet.has(sound)).toBe(false);
    expect(strength(listen({ shown: world({ routes: [line('rail')] }) }), 'whistle')).toBeGreaterThan(0.05);
    expect(strength(listen({ shown: peopled(lon, lat, 90000, 200, { routes: [line('rail')] }) }), 'whistle')).toBe(0);
    expect(strength(listen({ shown: world({ routes: [line('air')] }) }), 'plane')).toBeGreaterThan(0.05);
    expect(strength(listen({ shown: world({ routes: [line('maglev')] }) }), 'maglev')).toBeGreaterThan(0.05);
    const sail = listen({ place: 'atlantic', shown: world({ routes: [line('sea', PLACES.atlantic)] }) });
    expect(strength(sail, 'creak')).toBeGreaterThan(0.05);
    expect(strength(sail, 'shipHorn')).toBe(0);
    const steam = listen({ place: 'atlantic', shown: world({ routes: [line('sea', PLACES.atlantic), line('rail')] }) });
    expect(strength(steam, 'shipHorn')).toBeGreaterThan(0.05);
  });

  test('war, plague and famine are heard where they are, and only there', () => {
    const [lon, lat] = PLACES.france;
    const struck = (bits: number) => {
      const shown = peopled(lon, lat, 40000);
      around(shown.cells.strife, lon, lat, bits);
      return shown;
    };
    const calm = names(listen({ shown: struck(0) }));
    for (const sound of ['farDrums', 'farGuns', 'toll', 'templeDrum', 'parched'] as const) expect(calm.has(sound)).toBe(false);
    for (const px of [COUNTRY, REGION, GLOBE]) {
      expect(strength(listen({ px, shown: struck(Strife.War) }), 'farDrums')).toBeGreaterThan(0.05);
      expect(strength(listen({ px, shown: struck(Strife.Plague) }), 'templeDrum')).toBeGreaterThan(0.05);
      expect(strength(listen({ px, shown: struck(Strife.Famine) }), 'parched')).toBeGreaterThan(0.05);
      // The same troubles far away are not heard here.
      expect(names(listen({ place: 'atlantic', px: COUNTRY, shown: struck(7) })).has('parched')).toBe(false);
    }
    // A battle is heard by its weapons, from its side.
    const fought = (arms: 'iron' | 'rifle') => world({ battles: [{ year: 1499, from: cellAt(lon + 1, lat), cell: cellAt(lon + 0.4, lat), winner: 1, loser: 2, dead: 0.1, arms }] });
    expect(strength(listen({ shown: fought('iron') }), 'farDrums')).toBeGreaterThan(0.1);
    expect(strength(listen({ shown: fought('iron') }), 'farGuns')).toBe(0);
    const guns = listen({ shown: fought('rifle') });
    expect(strength(guns, 'farGuns')).toBeGreaterThan(0.1);
    expect(guns.emitters.find((e) => e.sound === 'farGuns')!.spots[0].pan).toBeGreaterThan(0.2);
    // Trouble quiets the people.
    expect(strength(listen({ shown: struck(Strife.Plague | Strife.Famine) }), 'hamlets')).toBeLessThan(strength(listen({ shown: struck(0) }), 'hamlets') * 0.5);
  });

  test('nothing from above is loud', () => {
    // Everything at once: a stormy, crowded, warring, starving coast.
    const [lon, lat] = PLACES.brittany;
    const shown = peopled(lon, lat, 200000, 255);
    around(shown.cells.strife, lon, lat, 7);
    around(shown.cells.forest, lon, lat, 255);
    for (const px of [COUNTRY, REGION, GLOBE]) {
      for (const minute of [60, 400]) {
        const s = listen({ place: 'brittany', px, minute, shown, sky: { sky: 'Rain', temperature: 24 } });
        for (const bed of s.beds) expect(bed.gain).toBeLessThanOrEqual(0.75);
        for (const e of s.emitters) {
          for (const spot of e.spots) expect(spot.gain).toBeLessThanOrEqual(0.55);
          expect(e.every).toBeGreaterThan(1.5);
        }
      }
    }
  });
});

describe('zooming', () => {
  test('one height fades into the next with no step', () => {
    for (const px of [0, 3, 30, 100, 400, 1500, 3000, 6000, 9000, 40000]) {
      const h = heights(px);
      expect(h.country + h.region + h.globe).toBeLessThanOrEqual(1.0001);
    }
    expect(heights(9000)).toEqual({ country: 0, region: 0, globe: 0 });
    const aloft = looked({ shown: peopled(...PLACES.france, 40000, 90) });
    const view = { width: 1440, height: 860, focus: [720, 430] as const, minute: 720, paused: false, lapse: false, towns: [], follow: null };
    const land = { biome: earth.biome[cellAt(...PLACES.france)], forest: 0.4, farmed: 0.2, river: null, shore: null, open: false };
    let before = new Map<string, number>();
    for (let px = 3; px < 40000; px *= 1.05) {
      const scape = soundscape({ ...view, px, aloft: px < 8000 ? aloft : null, weather: px >= 2200 ? MILD : null, land: px >= 2200 ? land : null });
      const now = new Map(scape.beds.map((b) => [b.id, b.gain]));
      if (before.size) {
        for (const id of new Set([...now.keys(), ...before.keys()])) {
          const step = Math.abs((now.get(id) ?? 0) - (before.get(id) ?? 0));
          expect({ id, px: Math.round(px), smooth: step < 0.08 }).toEqual({ id, px: Math.round(px), smooth: true });
        }
      }
      before = now;
    }
  });

  test('the sounds of the height are all that aloft adds, and nothing of it is left on the street', () => {
    const said: SoundName[] = [];
    const hush = aloftSounds({ ...NOTHING, water: 1, rain: 1, snow: 1 }, 20000, false, (sound) => said.push(sound), (sound) => said.push(sound));
    expect(said).toEqual([]);
    expect(hush).toBe(0);
  });
});

/** The view the page would hand over, with no town anywhere near. */
function listening(camera: Camera, shown = world(), date = 1500.5): Listening {
  const near = {
    minute: 720,
    date,
    close: false,
    warClock: 0,
    speed: { years: 0, minutes: 0 },
    focus: null,
    following: null,
    followed: null,
    tracking: false,
    sight: () => [],
    fieldsInSight: () => [],
    skyAt: (cell: number) => conditions({ cell, year: date, seed: 'sound' } as Parameters<typeof conditions>[0], earth),
  };
  return { earth, camera, shown, near: near as unknown as Listening['near'] };
}

describe('the ear', () => {
  test('open country at street level has its own weather, rain and all', () => {
    const camera = cameraAt('france', 20000);
    const skies = new Set<string>();
    const ear = new Ear();
    for (let day = 0; day < 40; day++) skies.add(ear.view(listening(camera, world(), 1500 + day / 365), day * 1000).weather!.sky);
    expect(skies.has('Rain')).toBe(true);
    expect(skies.has('Clear')).toBe(true);
  });

  test('a jump of the view is eased in, and the planet is heard as the farthest height', () => {
    const ear = new Ear();
    const camera = cameraAt('atlantic', COUNTRY);
    expect(ear.view(listening(camera), 0).aloft!.water).toBe(1);
    camera.view = { lon: PLACES.sahara[0], lat: PLACES.sahara[1], scale: COUNTRY };
    const soon = ear.view(listening(camera), 400).aloft!;
    expect(soon.water).toBeGreaterThan(0.2);
    expect(soon.water).toBeLessThan(0.9);
    let later = soon;
    for (let t = 470; t < 7000; t += 70) later = ear.view(listening(camera), t).aloft!;
    expect(later.water).toBeLessThan(0.01);
    camera.view = { lon: 0, lat: 20, scale: camera.globeScale };
    const globe = ear.view(listening(camera), 20000);
    expect(globe.px).toBe(0);
    expect(strength(soundscape(globe), 'altitude')).toBeGreaterThan(0.2);
    camera.view = { lon: 0, lat: 20, scale: 20000 };
    expect(ear.view(listening(camera), 21000).aloft).toBeNull();
  });

  /** A summer sky everywhere, with the sun up from five to eight. */
  const above = (camera: Camera, minute: number, close: boolean, layer?: Listening['layer']): Listening => {
    const source = listening(camera);
    return { ...source, layer, near: { ...source.near, minute, close, skyAt: () => MILD } as unknown as Listening['near'] };
  };

  test('night falls above the streets too', () => {
    const ear = new Ear();
    const camera = cameraAt('france', 20000);
    ear.view(above(camera, 1380, true), 0);
    // Up and away from a dark street: it is still night, though towns seen from above are drawn by day.
    camera.view = { ...camera.view, scale: COUNTRY };
    const night = ear.view(above(camera, 480, false), 70);
    expect(night.aloft!.day).toBe(0);
    expect(strength(soundscape(night), 'crickets')).toBeGreaterThan(0.1);
    expect(strength(soundscape(night), 'songbird')).toBe(0);
    // A minute goes by each second, so by ten the sun is up, and after another fifteen hours it is dark again.
    let now = 70;
    const wait = (seconds: number) => {
      let view = night;
      for (const end = now + seconds * 1000; now < end; now += 1000) view = ear.view(above(camera, 480, false), now);
      return view;
    };
    expect(wait(11 * 60).aloft!.day).toBeCloseTo(1, 6);
    expect(wait(15 * 60).aloft!.day).toBeCloseTo(0, 6);
  });

  test('it is another hour on the other side of the Earth', () => {
    expect(hourAt(720, 0, 90)).toBe(1080);
    expect(hourAt(720, 0, -90)).toBe(360);
    expect(hourAt(60, 170, -170)).toBe(140);
    const ear = new Ear();
    const camera = cameraAt('france', COUNTRY);
    expect(ear.view(above(camera, 720, false), 0).aloft!.day).toBe(1);
    // Noon in France is night in Australia.
    camera.view = { lon: 145, lat: -24, scale: COUNTRY };
    let view = ear.view(above(camera, 720, false), 70);
    for (let t = 570; t < 8000; t += 500) view = ear.view(above(camera, 720, false), t);
    expect(view.aloft!.day).toBeLessThan(0.01);
    // Back at the height where towns are drawn, by day, it sounds as it looks.
    camera.view = { lon: 145, lat: -24, scale: 4000 };
    for (let t = 8000; t < 16000; t += 500) view = ear.view(above(camera, 720, false), t);
    expect(view.aloft!.day).toBeGreaterThan(0.99);
  });

  test('the map of lights after dark sounds like the dark', () => {
    const camera = cameraAt('france', COUNTRY);
    expect(new Ear().view(above(camera, 720, false, 'natural'), 0).aloft!.day).toBe(1);
    expect(new Ear().view(above(camera, 720, false, 'night'), 0).aloft!.day).toBe(0);
  });
});

describe('a camp', () => {
  test("a forager camp's gathering is people, with no market and no coins", () => {
    const place = examplePlace(0);
    const stage = new Stage(place, earth, createRegister(place.seed) as StreetRegister);
    let gatherings = 0;
    for (const walker of stage.walkers) {
      for (const hour of walker.plan) {
        if (hour.kind !== 'social' || !/gathering/i.test(hour.title)) continue;
        position(walker, hour.start + 1, stage.ground);
        const heard = personSounds({ stage, walker, moving: false, paused: false });
        const sounds = [...heard.beds.map((b) => b.sound), ...heard.emitters.map((e) => e.sound)];
        expect(sounds).toContain('murmur');
        expect(sounds).not.toContain('market');
        expect(sounds).not.toContain('coins');
        gatherings++;
      }
    }
    expect(gatherings).toBeGreaterThan(0);
  });
});
