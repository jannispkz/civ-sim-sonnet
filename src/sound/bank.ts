/**
 * Every sound there is, by name: how it is made, how loud it sits against the others, and how much
 * it may be varied. Loops are brought to a common average strength and single sounds to a common
 * crest, so that `gain` alone decides the balance between them.
 */
import * as creature from './creatures.ts';
import * as cue from './cues.ts';
import * as music from './music.ts';
import { peakAt, type Rand, seeded, strengthAt } from './dsp.ts';
import * as nature from './nature.ts';
import * as thing from './things.ts';

export interface Recipe {
  make(r: Rand): Float32Array | Float32Array[];
  gain: number;
  loop?: boolean;
  /** How many different takes there are. */
  variants?: number;
  /** How far a play may be pitched up or down, as a share. */
  jitter?: number;
  /** Share sent into the open air's echo. */
  echo?: number;
}

const loop = (make: Recipe['make'], gain: number, echo = 0.05): Recipe => ({ make, gain, loop: true, variants: 1, echo });
const shot = (make: Recipe['make'], gain: number, variants = 4, jitter = 0.05, echo = 0.18): Recipe => ({ make, gain, variants, jitter, echo });

export const SOUNDS = {
  // Air, water, fire and the creatures of the night.
  wind: loop(nature.wind, 0.7, 0),
  leaves: loop(nature.leaves, 0.28),
  hollow: loop(nature.hollow, 0.5, 0.3),
  parched: loop(nature.parched, 0.34, 0),
  river: loop(nature.river, 0.55),
  fountain: loop(nature.fountain, 0.35),
  surf: loop(nature.surf, 0.8, 0),
  sea: loop(nature.openSea, 0.55, 0),
  harbour: loop(nature.harbour, 0.5, 0.15),
  rain: loop(nature.rain, 0.6, 0),
  fire: loop(nature.fire, 0.5),
  embers: loop(nature.embers, 0.28, 0.2),
  crickets: loop(nature.crickets, 0.22, 0.1),
  cicadas: loop(nature.cicadas, 0.12),
  frogs: loop(nature.frogs, 0.3, 0.2),
  // Heard from above: the thin air of great height, rain over a wide country, and the stir and hum of peopled land.
  altitude: loop(nature.altitude, 0.4, 0),
  farRain: loop(nature.farRain, 0.4, 0),
  hamlets: loop(thing.hamlets, 0.34, 0.5),
  cityHum: loop(nature.cityHum, 0.36, 0),
  thunder: shot(nature.thunder, 0.6, 3, 0.1, 0),
  creak: shot(nature.creak, 0.22, 4, 0.12, 0.35),
  drip: shot(nature.drip, 0.2, 4, 0.15, 0.4),
  rubble: shot(nature.rubble, 0.25, 3, 0.12, 0.4),
  splash: shot(nature.splash, 0.3, 4, 0.1),
  well: shot(nature.well, 0.35, 3),
  pour: shot(nature.pour, 0.3, 3),

  // People.
  murmur: loop(thing.murmur, 0.42, 0.2),
  market: loop(thing.market, 0.5, 0.2),
  unrest: loop(thing.unrest, 0.4, 0.4),
  // A feast.
  feastDrums: loop(music.feastDrums, 0.4, 0.3),
  feastPipes: loop(music.feastPipes, 0.34, 0.3),
  feastStrings: loop(music.feastStrings, 0.36, 0.25),
  feastBrass: loop(music.feastBrass, 0.34, 0.3),
  feastSong: loop(music.feastSong, 0.38, 0.35),
  firework: shot(music.firework, 0.45, 4, 0.1, 0.45),
  rally: shot(creature.rally, 0.34, 3, 0.04, 0.3),
  talk: shot(creature.talk, 0.3, 10, 0.07, 0.2),
  childTalk: shot(creature.childTalk, 0.24, 5, 0.07, 0.2),
  laugh: shot(creature.laugh, 0.24, 5, 0.1, 0.25),
  vendor: shot(creature.vendor, 0.3, 5, 0.06, 0.3),
  shout: shot(creature.shout, 0.3, 4, 0.08, 0.35),
  cough: shot(creature.cough, 0.26, 4, 0.1),
  lament: shot(creature.lament, 0.15, 4, 0.09, 0.3),
  scoop: shot(thing.scoop, 0.16, 3, 0.1),
  ambulance: shot(thing.ambulance, 0.12, 3, 0.04, 0.35),
  prayer: shot(thing.prayer, 0.24, 3, 0.03, 0.2),

  // Kept animals and wild birds.
  sheep: shot(creature.sheep, 0.34, 5, 0.09),
  cattle: shot(creature.cattle, 0.45, 4, 0.08),
  pig: shot(creature.pig, 0.34, 5, 0.08),
  horse: shot(creature.horse, 0.34, 6, 0.07),
  donkey: shot(creature.donkey, 0.32, 3, 0.06),
  camel: shot(creature.camel, 0.4, 3, 0.08),
  llama: shot(creature.llama, 0.26, 4, 0.08),
  chicken: shot(creature.chicken, 0.24, 6, 0.08),
  rooster: shot(creature.rooster, 0.3, 3, 0.05, 0.35),
  songbird: shot(creature.songbird, 0.2, 10, 0.1, 0.3),
  lark: shot(creature.lark, 0.13, 3, 0.08, 0.2),
  jungleBird: shot(creature.jungleBird, 0.22, 5, 0.1, 0.35),
  owl: shot(creature.owl, 0.3, 3, 0.07, 0.3),
  crow: shot(creature.crow, 0.22, 4, 0.08, 0.35),
  gull: shot(creature.gull, 0.22, 6, 0.08, 0.3),

  // Underfoot.
  stepEarth: shot(thing.stepEarth, 0.5, 7, 0.07, 0.04),
  stepStone: shot(thing.stepStone, 0.46, 7, 0.06, 0.12),
  stepPaving: shot(thing.stepPaving, 0.42, 7, 0.06, 0.08),
  stepSnow: shot(thing.stepSnow, 0.46, 7, 0.07, 0.02),
  stepPlanks: shot(thing.stepPlanks, 0.55, 7, 0.07, 0.1),
  stepGrass: shot(thing.stepGrass, 0.42, 7, 0.08, 0.02),
  stepMud: shot(thing.stepMud, 0.46, 7, 0.08, 0.04),
  stepWater: shot(thing.stepWater, 0.4, 4, 0.1, 0.1),

  // Hands at work.
  anvil: shot(thing.anvil, 0.32, 4, 0.03, 0.3),
  hammer: shot(thing.hammer, 0.32, 4, 0.08, 0.3),
  saw: shot(thing.saw, 0.2, 3, 0.08),
  loom: shot(thing.loom, 0.26, 3, 0.05),
  pick: shot(thing.pick, 0.32, 4, 0.08, 0.3),
  hoe: shot(thing.hoe, 0.34, 5, 0.08, 0.05),
  rustle: shot(thing.rustle, 0.24, 5, 0.12, 0.05),
  cloth: shot(thing.cloth, 0.22, 4, 0.12, 0.05),
  broom: shot(thing.sweepBroom, 0.22, 3, 0.08),
  squish: shot(thing.squish, 0.34, 5, 0.1, 0.05),
  scratch: shot(thing.scratch, 0.14, 5, 0.08, 0.05),
  paper: shot(thing.paper, 0.18, 4, 0.1, 0.05),
  typing: shot(thing.typing, 0.2, 4, 0.05, 0.05),
  coins: shot(thing.coins, 0.2, 4, 0.08, 0.1),
  bowl: shot(thing.bowl, 0.24, 5, 0.08, 0.08),
  chew: shot(thing.chew, 0.22, 3, 0.1, 0),
  clink: shot(thing.clink, 0.16, 4, 0.1, 0.15),
  thud: shot(thing.thud, 0.42, 4, 0.1, 0.1),
  breathing: loop(thing.breathing, 0.3, 0.05),
  tick: loop(thing.tick, 0.08, 0.1),
  beep: shot(thing.beep, 0.1, 2, 0.01, 0.15),

  // Bells, drums and horns.
  bell: shot(thing.bell, 0.42, 3, 0.012, 0.2),
  toll: shot(thing.tollBell, 0.32, 2, 0.01, 0.2),
  chime: shot(thing.chime, 0.2, 4, 0.04, 0.35),
  templeDrum: shot(thing.templeDrum, 0.3, 3, 0.04, 0.2),
  warDrum: shot(thing.warDrum, 0.36, 3, 0.04, 0.2),
  warHorn: shot(thing.warHorn, 0.26, 2, 0.04, 0.2),
  shipHorn: shot(thing.shipHorn, 0.28, 2, 0.04, 0.2),
  carHorn: shot(thing.carHorn, 0.12, 4, 0.08, 0.3),
  stationChime: shot(thing.stationChime, 0.18, 1, 0, 0.2),

  // On wheels, rails and in the air.
  cartHorse: shot(thing.cartHorse, 0.4, 4, 0.06, 0.1),
  cartOx: shot(thing.cartOx, 0.4, 3, 0.06, 0.1),
  handcart: shot(thing.handcart, 0.28, 3, 0.08, 0.1),
  rider: shot(thing.rider, 0.34, 4, 0.06, 0.15),
  carPass: shot(thing.carPass, 0.46, 5, 0.1, 0.1),
  oldCar: shot(thing.oldCar, 0.32, 3, 0.08, 0.1),
  electricCar: shot(thing.electricCar, 0.22, 4, 0.1, 0.1),
  traffic: loop(thing.traffic, 0.8),
  cabin: loop(thing.cabin, 0.4, 0),
  railSteam: loop(thing.railSteam, 0.5, 0.15),
  railElectric: loop(thing.railElectric, 0.42, 0.15),
  whistle: shot(thing.steamWhistle, 0.24, 2, 0.04, 0.2),
  maglev: shot(thing.maglevPass, 0.25, 3, 0.08, 0.1),
  plane: shot(thing.planePass, 0.2, 3, 0.08, 0),
  drone: shot(thing.droneBuzz, 0.07, 4, 0.1, 0.1),
  rocket: shot(thing.rocket, 0.45, 2, 0.06, 0.1),

  // Works.
  kiln: loop(thing.kiln, 0.34),
  machines: loop(thing.machines, 0.3, 0.15),
  steamWorks: loop(thing.steamWorks, 0.4, 0.15),
  watermill: loop(thing.watermill, 0.45, 0.12),

  // War.
  clash: shot(thing.clash, 0.2, 4, 0.1, 0.3),
  cheer: shot(creature.cheer, 0.34, 3, 0.06, 0.3),
  crunch: shot(thing.crunch, 0.4, 3, 0.08, 0.1),
  sinking: shot(thing.sinking, 0.34, 3, 0.08, 0.2),
  musket: shot(thing.musket, 0.3, 4, 0.08, 0),
  cannon: shot(thing.cannon, 0.55, 3, 0.1, 0),
  gunfire: shot(thing.gunfire, 0.26, 4, 0.08, 0),
  volley: shot(thing.volley, 0.3, 4, 0.07, 0),
  rifleShot: shot(thing.rifleShot, 0.2, 5, 0.12, 0.05),
  arrows: shot(thing.arrows, 0.26, 4, 0.08, 0.15),
  catapult: shot(thing.catapult, 0.3, 3, 0.08, 0.2),
  stoneHit: shot(thing.stoneHit, 0.34, 4, 0.1, 0.15),
  ramHit: shot(thing.ramHit, 0.4, 3, 0.06, 0.2),
  tankShot: shot(thing.tankShot, 0.38, 3, 0.08, 0),
  blast: shot(thing.blast, 0.4, 4, 0.1, 0),
  shellFall: shot(thing.shellFall, 0.4, 3, 0.05, 0),
  zap: shot(thing.zap, 0.14, 5, 0.12, 0.1),
  alarmBell: shot(thing.alarmBell, 0.3, 2, 0.012, 0.2),
  siren: shot(thing.siren, 0.34, 2, 0.01, 0.15),
  marchDrum: shot(thing.marchDrum, 0.26, 3, 0.02, 0.2),
  farGuns: shot(thing.farGuns, 0.36, 4, 0.1, 0.1),
  farDrums: shot(thing.farDrums, 0.34, 3, 0.05, 0.1),
  marching: loop(thing.marching, 0.34, 0.15),
  tracks: loop(thing.tracks, 0.22, 0.1),
  swarm: loop(thing.swarm, 0.14, 0.1),

  // The user's own hand.
  'cue:meteor': shot(cue.meteor, 0.95, 1, 0, 0),
  'cue:supervolcano': shot(cue.supervolcano, 0.95, 1, 0, 0),
  'cue:earthquake': shot(cue.earthquake, 0.9, 1, 0, 0),
  'cue:deluge': shot(cue.deluge, 0.8, 1, 0, 0),
  'cue:plague': shot(cue.plague, 0.7, 1, 0, 0),
  'cue:smite': shot(cue.smite, 0.95, 1, 0, 0),
  'cue:sea': shot(cue.sea, 0.6, 1, 0, 0),
  'cue:teach': shot(cue.teach, 0.45, 1, 0, 0),
  'cue:send': shot(cue.send, 0.5, 1, 0, 0),
  'cue:war': shot(cue.war, 0.55, 1, 0, 0),
  'cue:truce': shot(cue.truce, 0.45, 1, 0, 0),
  'cue:breakup': shot(cue.breakup, 0.5, 1, 0, 0),
  'cue:merge': shot(cue.merge, 0.45, 1, 0, 0),
  'cue:bless': shot(cue.bless, 0.4, 1, 0, 0),
  'cue:curse': shot(cue.curse, 0.45, 1, 0, 0),
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof SOUNDS;
export const recipe = (name: SoundName): Recipe => SOUNDS[name];

const salt = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** One take of a sound as channels of samples. The same name and take always give the same one. */
export function render(name: SoundName, take = 0): Float32Array[] {
  const what = recipe(name);
  const made = what.make(seeded(salt(name) + take * 7919));
  const channels = Array.isArray(made) ? made : [made];
  return what.loop ? strengthAt(channels, 0.14) : name.startsWith('cue:') ? channels : peakAt(channels, 0.75);
}
