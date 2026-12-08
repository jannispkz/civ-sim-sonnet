export const SK = {
  Forage: 0,
  Hunt: 1,
  Fish: 2,
  Farm: 3,
  Herd: 4,
  Wood: 5,
  Mine: 6,
  Build: 7,
  Craft: 8,
  Textile: 9,
  Pottery: 10,
  Smith: 11,
  Cook: 12,
  Heal: 13,
  Teach: 14,
  Trade: 15,
  Lead: 16,
  Fight: 17,
  Scholar: 18,
  Ritual: 19,
} as const;

export type Skill = (typeof SK)[keyof typeof SK];

export const SKILL_NAMES = [
  'Foraging',
  'Hunting',
  'Fishing',
  'Farming',
  'Herding',
  'Woodworking',
  'Quarrying',
  'Building',
  'Toolmaking',
  'Clothmaking',
  'Pottery',
  'Metalwork',
  'Cooking',
  'Healing',
  'Teaching',
  'Trading',
  'Leadership',
  'Fighting',
  'Scholarship',
  'Ritual',
];

export const N_SKILLS = SKILL_NAMES.length;
