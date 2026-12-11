/**
 * The days that are not like other days: a birth, a wedding, a deathbed, a burial and the mourning
 * after it, and the slow weeks before a natural death. Each follows from the dates of the family, so
 * all who share an occasion work out the same place and the same hours for themselves.
 */
import { roll } from '../shared/rng.ts';
import type { FaithKind } from '../shared/world.ts';
import type { Hour, Walker } from './day.ts';
import { daysSince, declineOf, type Era, eraOf, firstName, household, listed, today } from './family.ts';
import type { Feast } from './feasts.ts';
import { dryLine } from './layout.ts';
import { ageAt, deadAt, type Families, type Life, livesAt, type Relation, type Relative } from './lives.ts';
import type { Ground, Point } from './place.ts';

export function doorstep(ground: Ground, p: Point, key: number, spread = 0.6): Point {
  const at = { u: p.u + (roll(key, 1) - 0.5) * spread, v: p.v + (roll(key, 2) - 0.5) * spread };
  return ground.depth(at.u, at.v) < -0.5 && dryLine((u, v) => ground.depth(u, v), at, p) ? at : p;
}
/** The door of a household, the same for all who live behind it. */
export const door = (ground: Ground, house: number) => doorstep(ground, ground.site('home', house), house, 0.7);

/** A gathering that moves: from a house to the grave, to where the vows are made, or through a feast. */
export interface Rite {
  kind: 'funeral' | 'wedding' | 'festival';
  /** The day it is part of, where it is a festival's procession. */
  feast?: Feast;
  /** One for all who attend the same one. */
  key: number;
  /** Whose it is: the one buried, or the two who marry. */
  of: readonly string[];
  from: Point;
  at: Point;
  /** Minutes of the day at which they set out, get there and are done. */
  leaves: number;
  arrives: number;
  ends: number;
  era: Era;
}
const LEAVES = 660, ARRIVES = 705, BURIED = 765, FEASTED = 840;

/** Whether there is a body to bury at home: not for those lost to war or to the user's wrath. */
export const buried = (p: Life) => !p.struck || p.struck === 'plague' || p.struck === 'famine';

export function funeralRite(families: Families, ground: Ground, dead: Life): Rite {
  return {
    kind: 'funeral',
    key: dead.key,
    of: [dead.id],
    from: door(ground, families.homeKey(dead, dead.death! - 1e-6)),
    at: ground.site('burial', dead.key),
    leaves: LEAVES,
    arrives: ARRIVES,
    ends: BURIED,
    era: eraOf(ground.place),
  };
}

export function weddingRite(families: Families, ground: Ground, p: Life, partner: Life): Rite {
  const house = families.homeKey(p, p.marriage);
  const faith = ground.place.faith?.kind;
  const sacred = faith && faith !== 'secular' && faith !== 'philosophical';
  return {
    kind: 'wedding',
    key: house,
    of: p.female ? [p.id, partner.id] : [partner.id, p.id],
    from: door(ground, house),
    at: ground.site(sacred ? 'shrine' : ground.modern ? 'hall' : 'square', house),
    leaves: LEAVES,
    arrives: ARRIVES,
    ends: FEASTED,
    era: eraOf(ground.place),
  };
}

/** Days for which a death is mourned. */
export const MOURNING: Record<Era, number> = { band: 8, village: 20, old: 40, industrial: 120, modern: 21, future: 10 };
/** Days for which a mother stays by her newborn. */
const LYING_IN = 30;

const NEAR: Record<Relation, number> = { Partner: 0, Daughter: 1, Son: 1, Mother: 2, Father: 2, Sister: 3, Brother: 3 };
const nearest = (kin: readonly Relative[]) => [...kin].sort((a, b) => NEAR[a.relation] - NEAR[b.relation]);

/** The words of a burial, by way of life. `{}` is the first name of the dead. */
const BURIAL: Record<Era, { ready: [string, string]; rite: [string, string]; after: string }> = {
  band: {
    ready: ['Painting {} with red earth', 'The body is washed and flowers are laid beside it.'],
    rite: ['Laying {} in the ground', 'Their knife and their beads go with them.'],
    after: 'The band eats together and tells what {} did.',
  },
  village: {
    ready: ['Wrapping {} in a woven mat', 'The women of the house see to the body.'],
    rite: ['Laying {} in the ground', 'A pot of food is set beside them for the road.'],
    after: 'The neighbours bring bread so the house need not cook.',
  },
  old: {
    ready: ['Washing {} and sewing the shroud', 'The body will be carried out on a bier.'],
    rite: ['Burying {}', 'The words for the dead are said at the graveside.'],
    after: 'The house feeds all who walked behind the bier.',
  },
  industrial: {
    ready: ['Closing the coffin on {}', 'The curtains are drawn and everyone wears black.'],
    rite: ['Burying {}', 'The coffin goes down on ropes and the earth follows.'],
    after: 'There is tea and cold meat for those who came.',
  },
  modern: {
    ready: ['Gathering in dark clothes for {}', 'The family meets at the house before the service.'],
    rite: ['Burying {}', 'Each of them drops a handful of earth.'],
    after: 'People stay for food and tell stories about {}.',
  },
  future: {
    ready: ['Gathering to remember {}', 'Those too far to come are joining over their links.'],
    rite: ['Giving {} back to the earth', 'Their ashes go into the roots of a young tree.'],
    after: 'They share a meal and play back {}’s own voice.',
  },
};
function graveside(kind: FaithKind | undefined, faith: string, name: string, era: Era): string | null {
  if (era === 'band' || era === 'village' || era === 'future') return null;
  if (kind === 'temple' || kind === 'prophetic') return 'A keeper of ' + faith + ' says the rites over ' + name + '.';
  if (kind === 'ancestral') return 'The names of those gone before are spoken, so they will know ' + name + '.';
  return null;
}

const VOWS: Record<Era, [string, string]> = {
  band: ['Sitting together by the fire', 'The band sings and calls them one household.'],
  village: ['Joining the two households', 'Gifts of grain and cloth change hands.'],
  old: ['Making the vows', 'Both families hear the promise made.'],
  industrial: ['Making the vows', 'They sign the register before two witnesses.'],
  modern: ['Making the vows', 'Rings are exchanged and the register is signed.'],
  future: ['Trading vows', 'Those too far to travel are watching over their links.'],
};
const FEAST: Record<Era, string> = {
  band: 'There is roast meat, and dancing until dusk.',
  village: 'The whole lane is fed from both houses.',
  old: 'Pipes and drums, and food for anyone who stops.',
  industrial: 'There is a cake, a fiddle and a long toast.',
  modern: 'Speeches, a cake and somebody’s playlist.',
  future: 'Long tables, with music nobody has to play.',
};

/**
 * Rewrites an ordinary day where the family's own dates call for it. The plan given is the usual one:
 * sleep, waking, breakfast, the day, then supper, the evening and sleep.
 */
export function occasions(w: Walker, ground: Ground, date: number) {
  const { p, clan, home } = w;
  w.gone = deadAt(p, date);
  const families = clan.families;
  const place = ground.place;
  w.dress = undefined;
  w.frail = false;
  const kin = clan.around(p, date).filter((k) => k.person.born <= date && (k.relation !== 'Partner' || p.marriage <= date));
  const cell = livesAt(p, date);
  const here = (q: Life) => livesAt(q, date) === cell;
  const alive = (k: Relative) => !deadAt(k.person, date) && here(k.person);
  const mates = household(families, p, kin, date);
  const era = eraOf(place);
  const age = ageAt(p, date);
  const little = age < 13;
  const wake = w.plan[1].start, morning = wake + 48, supper = w.plan[w.plan.length - 3].start;

  const hour = (start: number, title: string, why: string, thought: string, kind: Hour['kind'], at: Point, extra: Partial<Hour> = {}): Hour =>
    ({ start, title, why, thought, kind, at, ...extra });
  /** Puts other hours in place of those from `from` up to `to`. */
  const replace = (from: number, to: number, hours: Hour[]) => {
    w.plan = [...w.plan.filter((h) => h.start < from || h.start >= to), ...hours].sort((a, b) => a.start - b.start);
  };
  /** A place of one's own in a crowd round a spot. */
  const ring = (spot: Point, close: number, wide = 0.9) => {
    const turn = roll(p.key, 321) * Math.PI * 2, far = close + roll(p.key, 322) * wide;
    return doorstep(ground, { u: spot.u + Math.cos(turn) * far, v: spot.v + Math.sin(turn) * far }, p.key, 0.1);
  };
  /** A spot so far to the right of a place and so far in front of it, as it is seen. */
  const standing = (at: Point, across: number, front: number) => doorstep(ground, { u: at.u + (front + across) / 2, v: at.v + (front - across) / 2 }, p.key, 0.08);
  const reword = (from: number, change: (h: Hour) => Partial<Hour>) => {
    w.plan = w.plan.map((h) => (h.start >= from ? { ...h, ...change(h) } : h));
  };

  const period = MOURNING[era];
  const lost = nearest(kin.filter((k) => {
    const death = k.person.death;
    if (death === null || death > date) return false;
    const close = k.relation !== 'Sister' && k.relation !== 'Brother';
    return daysSince(death, date) < (close ? period : period / 2);
  }))[0]?.person;
  if (lost) mourn(lost);

  const own = declineOf(p, date);
  if (own && own.stage !== 'failing') return abed(own.stage, own.ailment.signs, own.ailment.thought);

  const childToday = kin.find((k) => (k.relation === 'Son' || k.relation === 'Daughter') && today(k.person.born, date))?.person;
  if (p.female && childToday) return labour(childToday, true);

  const partner = today(p.marriage, date) ? families.partnerOf(p, clan.culture) : null;
  if (partner && here(partner)) return wedding(weddingRite(families, ground, p, partner), [p, partner], true);

  const dead = nearest(kin.filter(({ person }) =>
    person.death !== null && today(person.death, date) && buried(person) && livesAt(person, person.death) === cell
  ))[0]?.person;
  if (dead) return funeral(dead);

  for (const k of kin) {
    if (k.relation === 'Partner' || k.relation === 'Mother' || k.relation === 'Father' || !today(k.person.marriage, date) || !alive(k)) continue;
    const spouse = families.partnerOf(k.person, clan.culture);
    if (spouse && here(spouse)) return wedding(weddingRite(families, ground, k.person, spouse), [k.person, spouse], false);
  }

  const dying = nearest(kin.filter((k) => alive(k) && (mates.includes(k) || NEAR[k.relation] < 3) && declineOf(k.person, date)?.stage === 'last'))[0];
  if (dying) return keepWatch(dying.person, mates.includes(dying));

  // A birth under this roof, to their own partner or their mother.
  const baby = childToday ?? mates.find((k) => today(k.person.born, date))?.person;
  if (baby && age >= 1) return labour(baby, false);

  if (p.female) {
    const nursling = kin.find((k) => (k.relation === 'Son' || k.relation === 'Daughter') && alive(k) && daysSince(k.person.born, date) < LYING_IN)?.person;
    if (nursling) return nursing(nursling);
  }
  if (daysSince(p.born, date) < LYING_IN) {
    reword(0, (h) => ({ title: h.kind === 'sleep' ? 'Sleeping' : 'Newly born', why: 'Someone is always within reach.', thought: 'Warm and still.', at: home, kind: h.kind === 'travel' || h.kind === 'work' ? 'rest' : h.kind, ride: undefined }));
    return;
  }
  if (own) return failing(own.ailment.signs, own.ailment.thought);
  const sick = mates.find((k) => declineOf(k.person, date)?.stage === 'bed')?.person;
  if (sick) tend(sick);

  function mourn(lost: Life) {
    const name = firstName(lost), days = daysSince(lost.death!, date);
    w.dress = 'mourning';
    const under = families.homeKey(lost, lost.death! - 1e-6) === w.house;
    if (under && days >= 1 && days < 3) {
      replace(morning, supper, [
        hour(morning, 'Mourning at home', 'Nobody in the house is working since ' + name + ' died.', 'It still does not seem true.', 'rest', home),
        hour(720, 'Eating a little', 'A neighbour has left food at the door.', 'I am not hungry.', 'meal', home),
        hour(770, 'Receiving those who call', 'People come to sit and say what they remember of ' + name + '.', 'It helps to hear them say ' + name + '.', 'social', home),
      ]);
    } else if (days >= 1 && days < 8) {
      const grave = ring(ground.site('burial', lost.key), 0.5, 0.5);
      const finish = supper - 126;
      replace(finish, supper, [
        hour(finish, 'On the way to the burial ground', 'The earth over ' + name + ' is still fresh.', 'I will not stay long.', 'travel', grave),
        hour(finish + 38, 'Visiting ' + name + '’s grave', 'They stand a while by the new grave.', little ? 'Can ' + name + ' hear us?' : 'There was more I meant to say to you.', 'social', grave, { grave: ground.site('burial', lost.key) }),
        hour(finish + 82, 'Returning home', 'The light is going.', 'The house will feel large tonight.', 'travel', home),
      ]);
    }
    const lines = little
      ? ['Is ' + name + ' coming back?', 'Everyone is quiet because of ' + name + '.']
      : ['I keep thinking of ' + name + '.', 'I still listen for ' + name + ' at the door.', name + ' would have laughed at that.'];
    let n = roll(p.key, Math.floor(days), 323) * lines.length | 0;
    w.plan = w.plan.map((h) => (h.kind === 'meal' || (h.kind === 'social' && days >= 8) || h.title === 'Washing and waking' ? { ...h, thought: lines[n++ % lines.length] } : h));
  }

  function abed(stage: 'bed' | 'last', signs: string, thought: string) {
    const last = stage === 'last';
    const lying = { abed: true };
    w.plan = [
      hour(0, last ? 'Sinking' : 'Sleeping fitfully', signs, thought, 'sleep', home, lying),
      hour(wake, last ? 'Too weak to rise' : 'Waking in bed', signs, last ? 'Stay by me.' : thought, 'rest', home, lying),
      hour(wake + 24, 'Taking a little water', 'Someone holds the cup for them.', 'Just a mouthful.', 'meal', home, lying),
      hour(morning, last ? 'Lying very still' : 'Keeping to bed', signs, last ? 'Are they all here?' : thought, 'rest', home, lying),
      hour(supper, last ? 'Slipping in and out of sleep' : 'Trying a little supper', signs, last ? 'I am not afraid.' : 'You eat it. I cannot.', 'meal', home, lying),
      hour(supper + 54, 'Listening to the household', 'The voices in the room are low.', mates.length ? 'Do not stop talking. I like to hear you.' : 'It is very quiet.', 'rest', home, lying),
      hour(w.plan[w.plan.length - 1].start, last ? 'Sinking' : 'Sleeping fitfully', signs, thought, 'sleep', home, lying),
    ];
    w.dress = undefined;
  }

  function failing(signs: string, thought: string) {
    w.frail = true;
    const lunch = w.plan.filter((h) => h.kind === 'meal')[1]?.start ?? 720;
    replace(lunch - 40, supper, [
      hour(lunch - 40, 'Walking home slowly', signs, 'I will have to stop on the way.', 'travel', home),
      hour(lunch, 'Eating the midday meal', 'They cannot manage a whole day out any more.', thought, 'meal', home),
      hour(lunch + 42, 'Resting in the afternoon', signs, thought, 'rest', home),
    ]);
    reword(supper + 1, (h) => (h.kind === 'sleep' ? {} : { thought }));
  }

  function tend(sick: Life) {
    const name = firstName(sick);
    const lunch = w.plan.filter((h) => h.kind === 'meal')[1]?.start ?? 720;
    const finish = supper - 126;
    replace(finish, supper, [
      hour(finish, 'Hurrying home', name + ' is too ill to be left long.', 'I hope ' + name + ' has slept.', 'travel', home),
      hour(finish + 38, 'Sitting with ' + name, 'The household takes turns at the bedside.', little ? 'I brought ' + name + ' some water.' : name + ' is thinner than last week.', 'social', home),
    ]);
    reword(lunch, (h) => (h.kind === 'meal' ? { thought: 'Is ' + name + ' eating anything?' } : {}));
  }

  function keepWatch(dying: Life, under: boolean) {
    const name = firstName(dying);
    const thought = little ? 'Why is everyone whispering?' : 'Stay a little longer, ' + name + '.';
    if (under) {
      replace(morning, supper, [
        hour(morning, 'Keeping watch beside ' + name, name + ' may not have many days left.', thought, 'rest', home),
        hour(720, 'Eating by the bedside', 'Nobody wants to leave the room.', 'Someone should sleep, and nobody will.', 'meal', home),
        hour(770, 'Keeping watch beside ' + name, 'The household stays close.', thought, 'social', home),
      ]);
    } else {
      const house = ring(door(ground, families.homeKey(dying, date)), 0.2, 0.4);
      replace(780, supper, [
        hour(780, 'Going to ' + name + '’s bedside', 'Word has come that ' + name + ' is sinking.', 'Let me be in time.', 'travel', house),
        hour(825, 'Sitting with ' + name, 'They hold a hand and talk of old days.', thought, 'social', house),
        hour(900, 'Walking home', 'Others will watch through the night.', 'I may not see ' + name + ' again.', 'travel', home),
      ]);
    }
  }

  function labour(baby: Life, mother: boolean) {
    const name = firstName(baby), girl = baby.female ? 'a girl' : 'a boy';
    const ward = !ground.camp && place.techniques.includes('germ-theory') && ground.sites.has('hospital');
    const mine = !mother && kin.some((k) => (k.relation === 'Son' || k.relation === 'Daughter') && k.person.id === baby.id);
    const goes = ward && (mother || mine);
    const at = goes ? ring(ground.site('hospital', baby.key), 0.1, 0.4) : home;
    const help = ward ? 'A midwife on the ward is looking after her.' : era === 'band' ? 'The older women of the band are with her.' : 'The midwife has come, and the water is on to boil.';
    const hours = goes ? [hour(morning, 'Going to the hospital', 'The baby is coming.', mother ? 'Not on the way, please.' : 'Have we got everything?', 'travel', at)] : [];
    hours.push(
      mother
        ? hour(morning + 42, 'In labour', help, 'Breathe. Again.', 'rest', at, goes ? {} : { abed: true })
        : hour(morning + 42, 'Waiting for the baby', help, little ? 'Is the baby here yet?' : 'I cannot sit still.', 'rest', at),
      hour(780, mother ? 'Holding ' + name + ' for the first time' : 'Meeting ' + name, 'It is ' + girl + ', and they have called the child ' + name + '.', mother ? 'So small. Hello, ' + name + '.' : little ? name + ' has tiny fingers.' : 'Welcome, ' + name + '.', 'social', at),
    );
    if (goes) hours.push(hour(FEASTED, 'Taking ' + name + ' home', 'The house has one more in it tonight.', 'Careful on the step.', 'travel', home));
    replace(morning, supper, hours);
    if (!goes) reword(780, (h) => (h.start === 780 ? { at: home } : {}));
    reword(supper, (h) => (h.kind === 'sleep' ? {} : { why: name + ' was born today.', thought: mother ? 'I cannot stop looking at ' + name + '.' : little ? 'Can I hold ' + name + '?' : name + ' has the family’s chin.' }));
  }

  function nursing(child: Life) {
    const name = firstName(child);
    replace(morning, supper, [
      hour(morning, 'Nursing ' + name, 'A newborn needs feeding every few hours.', 'You were awake half the night, ' + name + '.', 'rest', home),
      hour(720, 'Eating the midday meal', 'Someone else has cooked.', 'Eat while the baby sleeps.', 'meal', home),
      hour(762, 'Rocking ' + name + ' to sleep', 'The work can wait a few weeks.', 'Sleep now. Please sleep.', 'rest', home),
    ]);
  }

  function gathering(rite: Rite, ready: [string, string], thought: string): Hour[] {
    const house = ring(rite.from, 0.5);
    return [
      hour(morning, 'Getting ready', ready[1], thought, 'rest', home),
      hour(625, 'On the way to the house', ready[1], thought, 'travel', house, { rite }),
      hour(645, ready[0], ready[1], thought, 'social', house, { rite }),
    ];
  }

  function funeral(dead: Life) {
    const name = firstName(dead), words = BURIAL[era];
    const say = (text: string) => text.replaceAll('{}', name);
    const rite = funeralRite(families, ground, dead);
    const spot = ring(rite.at, 0.7), after = ring(rite.from, 0.4);
    const faith = place.faith;
    const grief = little ? 'Why does ' + name + ' not wake up?' : 'I did not think it would be so soon.';
    w.dress = 'mourning';
    replace(morning, supper, [
      ...gathering(rite, [say(words.ready[0]), say(words.ready[1])], grief),
      hour(rite.leaves, 'Carrying ' + name + ' to the burial ground', 'The household and their kin walk behind.', little ? 'Everyone is walking so slowly.' : 'One step, and then the next.', 'travel', spot, { rite }),
      hour(rite.arrives, say(words.rite[0]), graveside(faith?.kind, faith?.name ?? '', name, era) ?? say(words.rite[1]), little ? 'I put a flower there for ' + name + '.' : 'Go well, ' + name + '.', 'social', spot, { rite }),
      hour(rite.ends, 'Walking back from the grave', 'It is done.', 'I did not want to leave ' + name + ' there.', 'travel', after),
      hour(790, 'Eating the funeral meal', say(words.after), little ? 'I am allowed two helpings.' : name + ' always sat just there.', 'meal', after),
      hour(FEASTED, 'Returning home', 'The mourners go their ways.', 'The house will feel large tonight.', 'travel', home),
    ]);
    reword(supper + 54, (h) => (h.kind === 'sleep' ? {} : { title: 'Remembering ' + name, why: 'The evening goes in stories about ' + name + '.', thought: little ? 'Tell the one about ' + name + ' again.' : name + ' told that better than any of us.' }));
  }

  function wedding(rite: Rite, couple: [Life, Life], mine: boolean) {
    const names = listed(couple.map(firstName));
    const [bride] = couple[0].female ? couple : [couple[1], couple[0]];
    const other = firstName(couple[0].id === p.id ? couple[1] : couple[0]);
    const faith = place.faith;
    w.dress = mine ? (p.id === bride.id ? 'bride' : 'groom') : 'guest';
    // The two stand side by side under the arch; the guests make a block to either hand, so that
    // nobody stands between the pair and whoever is looking.
    const hand = p.id === bride.id ? 1 : -1;
    const spot = mine
      ? standing(rite.at, hand * 0.45, 0)
      : standing(rite.at, (roll(p.key, 321) < 0.5 ? -1 : 1) * (1.2 + roll(p.key, 322) * 2.2), roll(p.key, 324) * 2.4 - 0.4);
    const vows = VOWS[era];
    const why = (era === 'old' || era === 'industrial') && (faith?.kind === 'temple' || faith?.kind === 'prophetic')
      ? 'A keeper of ' + faith.name + ' blesses them before everyone.'
      : era === 'old' && faith?.kind === 'ancestral'
      ? 'They bow to the ancestors of both houses.'
      : vows[1];
    const ready: [string, string] = [mine ? 'Dressing for the wedding' : 'Gathering for ' + names, mine ? 'Today they marry ' + other + '.' : names + ' are to be married today.'];
    replace(morning, supper, [
      ...gathering(rite, ready, mine ? 'My hands will not keep still.' : little ? 'I get to walk at the front.' : 'It seems only yesterday they were small.'),
      hour(rite.leaves, mine ? 'Walking to be married' : 'Walking in the wedding party', 'The households go together, so that the whole street knows.', mine ? 'Everyone is looking.' : 'Mind the flowers.', 'travel', spot, { rite }),
      hour(rite.arrives, mine ? vows[0] : 'Watching ' + names + ' marry', why, mine ? other + ' looks as frightened as I feel.' : little ? 'I cannot see past the grown ones.' : 'May they be patient with each other.', 'social', spot, { rite }),
      hour(750, 'At the wedding feast', FEAST[era], mine ? 'So this is married life.' : little ? 'I have never seen so much food.' : 'One more cup for the pair of them.', 'meal', spot, { rite }),
      hour(rite.ends, 'Going home from the feast', 'The music is still going behind them.', mine ? 'Home, ' + other + '.' : 'My feet are sore.', 'travel', home),
    ]);
    reword(supper, (h) => (h.kind === 'sleep' ? {} : { thought: mine ? 'This is my own house now.' : 'That was a good day.' }));
  }
}

/** What a day's plans put into the streets besides people: the gatherings, and the new graves visited. */
export function gatherings(walkers: readonly Walker[]) {
  const rites = new Map<string, Rite>(), graves = new Map<number, Point>();
  for (const w of walkers) {
    for (const h of w.plan) {
      if (h.rite) rites.set(h.rite.kind + h.rite.key, h.rite);
      if (h.grave) graves.set(h.grave.u * 1000 + h.grave.v, h.grave);
    }
  }
  return { rites: [...rites.values()], graves: [...graves.values()] };
}
