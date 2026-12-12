/**
 * The person followed: their feet on whatever lies under them, in step with their walking, and the
 * sound of what they are doing.
 */
import type { Walker } from '../street/day.ts';
import { ageAt } from '../street/lives.ts';
import { tender } from '../street/goods.ts';
import type { Ground, Weather } from '../street/place.ts';
import type { Stage } from '../street/stage.ts';
import { Biome } from '../shared/earth.ts';
import type { SoundName } from './bank.ts';
import type { Bed, Close, Emitter } from './scape.ts';

/** How far a point is from the nearest street of the town, in the town's own steps. */
function offStreet(ground: Ground, u: number, v: number): { street: number; bridge: number } {
  let street = Infinity;
  let bridge = Infinity;
  for (const road of ground.layout.streets) {
    const p = road.points;
    for (let i = 1; i < p.length; i++) {
      const du = p[i].u - p[i - 1].u, dv = p[i].v - p[i - 1].v;
      const t = Math.max(0, Math.min(1, ((u - p[i - 1].u) * du + (v - p[i - 1].v) * dv) / (du * du + dv * dv || 1)));
      const d = Math.hypot(p[i - 1].u + du * t - u, p[i - 1].v + dv * t - v);
      if (d < street) street = d;
      // A bridge's planks are only underfoot over the water.
      if (road.bridge && d < bridge && ground.depth(u, v) > -0.2) bridge = d;
    }
  }
  return { street, bridge };
}

export function underfoot(ground: Ground, weather: Weather, u: number, v: number): SoundName {
  const hard = ground.modern || ground.industrial;
  const at = offStreet(ground, u, v);
  if (at.bridge < 1.1) return hard ? 'stepPaving' : 'stepPlanks';
  const snowy = weather.sky === 'Snow' || (weather.season === 'Winter' && weather.temperature < -1 && ground.biome !== Biome.Desert);
  if (snowy) return 'stepSnow';
  if (ground.depth(u, v) > 0.1) return 'stepWater';
  const wet = weather.sky === 'Rain';
  const built = Math.hypot(u, v) <= ground.radius + 1 && !ground.ruined && !ground.camp;
  if (built && at.street < 1) {
    if (ground.modern) return 'stepPaving';
    if (ground.paved) return 'stepStone';
    return wet ? 'stepMud' : 'stepEarth';
  }
  if (built) return wet ? 'stepMud' : 'stepEarth';
  const bare = ground.biome === Biome.Desert || ground.biome === Biome.Ice || ground.ruined;
  return bare ? 'stepEarth' : wet ? 'stepMud' : 'stepGrass';
}

export interface Followed {
  stage: Stage;
  walker: Walker;
  /** They are getting somewhere. */
  moving: boolean;
  /** Time stands still. */
  paused: boolean;
}

/** `[sound, seconds between, loudness, kept to its time]` */
type Deed = [SoundName, number, number?, boolean?];

function working(stage: Stage, walker: Walker): { deeds: Deed[]; beds: [SoundName, number][] } {
  const place = stage.place;
  const electric = place.has.electricity > 0.5;
  const beds: [SoundName, number][] = [];
  const title = walker.work.title;
  const herd = (place.keeps[0] ?? 'sheep') as SoundName;
  const winter = stage.weather.season === 'Winter';
  const table: Record<string, Deed[]> = {
    'Forager': [['rustle', 1.2], ['hoe', 3.5, 0.7]],
    'Fisher': [['cloth', 2.2], ['splash', 4.5, 0.8], ['creak', 8, 0.5]],
    'Farmer': winter ? [['thud', 3.5, 0.7], ['rustle', 2.5]] : [['hoe', 1.5, 1, true], ['rustle', 4, 0.6]],
    'Herder': [['pour', 5], [herd, 5, 0.8], ['talk', 11, 0.5]],
    'Potter': [['squish', 1.3], ['bowl', 7, 0.5], ['pour', 11, 0.6]],
    'Weaver': [['loom', 2.35, 1, true]],
    'Builder': [['hammer', 2.8], ['saw', 5.5]],
    'Porter': [['thud', 2.8], ['creak', 6, 0.6]],
    'Merchant': [[tender(place), 3.2], ['talk', 3], ['bowl', 6, 0.5]],
    'Soldier': [['clink', 3.5], ['cloth', 5, 0.6]],
    'Faith keeper': [['prayer', 9], ['cloth', 6, 0.5], ['chime', 8, 0.5]],
    'Scribe': [['scratch', 1.7], ['paper', 5.5]],
    'Miner': [['pick', 1.35, 1, true], ['rubble', 6, 0.5]],
    'Mill hand': [['clink', 4, 0.6], ['cloth', 5, 0.5]],
    'Clerk': [['scratch', 2.6], ['paper', 3.4], ['talk', 12, 0.4]],
    'Teacher': [['talk', 2.1], ['childTalk', 6, 0.7], ['scratch', 9, 0.5]],
    'Nurse': electric ? [['beep', 1.6, 0.7, true], ['cloth', 4], ['talk', 6, 0.6], ['pour', 11, 0.5]] : [['cloth', 3], ['pour', 6], ['talk', 6, 0.6]],
    'Driver': [['carHorn', 22, 0.4]],
    'Programmer': [['typing', 2.3], ['paper', 14, 0.4]],
    'Pupil': [['scratch', 2.4], ['paper', 7, 0.6], ['childTalk', 8, 0.7]],
    'Child': [['childTalk', 2.8], ['laugh', 4.5], ['stepEarth', 0.7, 0.6]],
    'Small child': [['childTalk', 6, 0.6], ['cloth', 5, 0.5]],
    'Elder': [['broom', 2.6], ['pour', 10, 0.6]],
    'Healer': [['cloth', 2.6], ['pour', 6], ['talk', 6, 0.7]],
  };
  if (title === 'Mill hand') beds.push([electric ? 'machines' : 'steamWorks', 0.75]);
  if (title === 'Driver') beds.push(['cabin', 0.9]);
  // Someone history remembers is known by the tool in hand.
  const tools: Record<string, Deed[]> = {
    book: [['paper', 4], ['scratch', 3], ['talk', 7, 0.6]],
    staff: [['talk', 2.6], ['cloth', 6, 0.5]],
    hammer: [['hammer', 3], ['saw', 8, 0.6]],
  };
  return { deeds: table[title] ?? tools[walker.work.tool] ?? [['cloth', 4]], beds };
}

export function personSounds({ stage, walker, moving, paused }: Followed): Close {
  const hour = walker.plan[walker.index];
  const ground = stage.ground;
  const place = stage.place;
  const beds: Bed[] = [];
  const emitters: Emitter[] = [];
  const bed = (sound: SoundName, gain: number) => beds.push({ id: `me:${sound}`, sound, gain, pan: 0 });
  const deed = ([sound, every, gain = 1, steady]: Deed) => emitters.push({ id: `me:${sound}`, sound, every, steady, spots: [{ pan: -0.12, gain }, { pan: 0.18, gain }] });
  const none: Close = { beds, emitters, steps: null };
  if (!hour) return none;
  const electric = place.has.electricity > 0.5;
  const age = ageAt(walker.p, place.year);

  if (paused) {
    // Time stands still: nothing moves, but a sleeper is still a sleeper.
    if (hour.kind === 'sleep') bed('breathing', 0.5);
    return none;
  }
  if (walker.ride === 'rail') {
    bed(electric ? 'railElectric' : 'railSteam', 0.8);
    deed(['cloth', 7, 0.5]);
    if (!electric) deed(['creak', 5, 0.4]);
    return none;
  }
  if (walker.ride === 'car') {
    bed('cabin', 0.95);
    deed(['cloth', 9, 0.4]);
    return none;
  }
  if (hour.kind === 'travel') {
    if (!moving) {
      deed(['cloth', 5, 0.5]);
      return none;
    }
    const child = age < 12;
    const cadence = child ? 2.35 : age > 65 ? 1.45 : walker.work.title === 'Porter' ? 1.65 : 1.85;
    deed(['cloth', 3.5, 0.28]);
    return { beds, emitters, steps: { sound: underfoot(ground, stage.weather, walker.u, walker.v), cadence, gain: child ? 0.75 : 1 } };
  }
  if (hour.kind === 'sleep') {
    bed('breathing', 0.85);
    deed(['cloth', 17, 0.35]);
    if (ground.modern) bed('tick', 0.45);
    return none;
  }
  // Indoors without electric light there is a hearth going.
  if (walker.indoors && !electric && hour.at === walker.home) bed('fire', 0.28);
  else if (walker.indoors && ground.modern) bed('tick', 0.35);

  if (hour.kind === 'meal') {
    for (const d of [['bowl', 2.1], ['chew', 2.6], ['pour', 10, 0.7], ['talk', 5.5, 0.6]] as Deed[]) deed(d);
  } else if (hour.kind === 'social') {
    deed(['talk', 1.7]);
    deed(['laugh', place.strife.war || place.strife.plague || place.strife.famine ? 40 : 9, 0.8]);
    if (/observance/i.test(hour.title)) {
      bed('murmur', 0.2);
      deed(['prayer', 8]);
      deed(['chime', 9, 0.6]);
    } else if (/at the market/i.test(hour.title)) {
      bed('market', 0.4);
      deed([tender(place), 5, 0.6]);
    } else if (/ration|gathering/i.test(hour.title)) {
      // No stalls and no money: a camp's gathering or a queue for food is only people.
      bed('murmur', 0.4);
    }
  } else if (hour.kind === 'rest') {
    deed(['cloth', 5, 0.7]);
    if (/Recover|Resting/.test(hour.title)) {
      bed('breathing', 0.35);
      if (/Recover/.test(hour.title)) deed(['cough', 7]);
    } else {
      deed(['pour', 4.5]);
      deed(['splash', 8, 0.4]);
    }
  } else if (/under cover/.test(hour.title)) {
    deed(['hammer', 6, 0.7]);
    deed(['cloth', 2.8]);
  } else {
    const work = working(stage, walker);
    for (const [sound, gain] of work.beds) bed(sound, gain);
    for (const d of work.deeds) deed(d);
  }
  return none;
}
