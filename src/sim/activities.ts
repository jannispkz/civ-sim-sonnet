import { SK, type Skill } from './skills.ts';

export const A = {
  Idle: 0,
  Sleep: 1,
  Eat: 2,
  Water: 3,
  Warm: 4,
  Rest: 5,
  Gather: 6,
  Hunt: 7,
  Fish: 8,
  Farm: 9,
  Herd: 10,
  Chop: 11,
  Mine: 12,
  Build: 13,
  Toolmaking: 14,
  Tailor: 15,
  Pottery: 16,
  Smith: 17,
  Cook: 18,
  Preserve: 19,
  Herbs: 20,
  Heal: 21,
  Socialize: 22,
  Court: 23,
  Teach: 24,
  Learn: 25,
  Play: 26,
  Story: 27,
  Worship: 28,
  Mourn: 29,
  Explore: 30,
  Experiment: 31,
  Study: 32,
  Trade: 33,
  Raid: 34,
  Childcare: 35,
  Migrate: 36,
  Govern: 37,
  Festival: 38,
  Carried: 39,
} as const;

export type Activity = (typeof A)[keyof typeof A];

export type ActivityCategory = 'rest' | 'food' | 'work' | 'craft' | 'social' | 'learn' | 'care' | 'travel' | 'conflict';

export interface ActivityInfo {
  name: string;
  category: ActivityCategory;
  skill: Skill | -1;
  /** Title used when this is what a person mostly does. */
  job: string;
  /** How much an hour of it says about who someone is; chores count for little. */
  calling?: number;
}

export const ACTIVITIES: ActivityInfo[] = [
  { name: 'Idle', category: 'rest', skill: -1, job: '' },
  { name: 'Sleeping', category: 'rest', skill: -1, job: '' },
  { name: 'Eating', category: 'food', skill: -1, job: '' },
  { name: 'Fetching water', category: 'food', skill: -1, job: '' },
  { name: 'Warming by the fire', category: 'rest', skill: -1, job: '' },
  { name: 'Resting', category: 'rest', skill: -1, job: '' },
  { name: 'Gathering', category: 'work', skill: SK.Forage, job: 'forager' },
  { name: 'Hunting', category: 'work', skill: SK.Hunt, job: 'hunter', calling: 1.6 },
  { name: 'Fishing', category: 'work', skill: SK.Fish, job: 'fisher', calling: 1.6 },
  { name: 'Farming', category: 'work', skill: SK.Farm, job: 'farmer', calling: 5 },
  { name: 'Herding', category: 'work', skill: SK.Herd, job: 'herder', calling: 2 },
  { name: 'Cutting wood', category: 'work', skill: SK.Wood, job: 'woodcutter', calling: 1.2 },
  { name: 'Quarrying', category: 'work', skill: SK.Mine, job: 'quarrier', calling: 2 },
  { name: 'Building', category: 'work', skill: SK.Build, job: 'builder', calling: 1.5 },
  { name: 'Making tools', category: 'craft', skill: SK.Craft, job: 'toolmaker', calling: 1.2 },
  { name: 'Making clothes', category: 'craft', skill: SK.Textile, job: 'clothmaker', calling: 1.5 },
  { name: 'Shaping pottery', category: 'craft', skill: SK.Pottery, job: 'potter', calling: 2.5 },
  { name: 'Working metal', category: 'craft', skill: SK.Smith, job: 'smith', calling: 3 },
  { name: 'Cooking', category: 'food', skill: SK.Cook, job: 'cook', calling: 0.15 },
  { name: 'Preserving food', category: 'craft', skill: SK.Cook, job: 'cook', calling: 0.4 },
  { name: 'Collecting herbs', category: 'work', skill: SK.Heal, job: 'herbalist' },
  { name: 'Healing', category: 'care', skill: SK.Heal, job: 'healer', calling: 2 },
  { name: 'Talking', category: 'social', skill: -1, job: '' },
  { name: 'Courting', category: 'social', skill: -1, job: '' },
  { name: 'Teaching', category: 'learn', skill: SK.Teach, job: 'teacher' },
  { name: 'Learning', category: 'learn', skill: -1, job: '' },
  { name: 'Playing', category: 'social', skill: -1, job: '' },
  { name: 'Telling stories', category: 'social', skill: SK.Ritual, job: 'storyteller', calling: 0.4 },
  { name: 'Praying', category: 'social', skill: SK.Ritual, job: 'priest', calling: 0.5 },
  { name: 'Mourning', category: 'social', skill: -1, job: '' },
  { name: 'Exploring', category: 'travel', skill: -1, job: 'explorer', calling: 0.8 },
  { name: 'Experimenting', category: 'learn', skill: SK.Craft, job: 'inventor', calling: 0.8 },
  { name: 'Studying', category: 'learn', skill: SK.Scholar, job: 'scholar', calling: 0.8 },
  { name: 'Trading', category: 'travel', skill: SK.Trade, job: 'trader', calling: 3 },
  { name: 'Raiding', category: 'conflict', skill: SK.Fight, job: 'warrior' },
  { name: 'Minding children', category: 'care', skill: -1, job: 'caregiver', calling: 0.2 },
  { name: 'Moving camp', category: 'travel', skill: -1, job: '' },
  { name: 'Governing', category: 'social', skill: SK.Lead, job: 'leader' },
  { name: 'Celebrating', category: 'social', skill: -1, job: '' },
  { name: 'Being carried', category: 'care', skill: -1, job: '' },
];

export const N_ACTIVITIES = ACTIVITIES.length;
