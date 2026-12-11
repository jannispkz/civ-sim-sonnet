/**
 * What a town does together, as it changes one person's day: a rising, which comes only from what
 * history wrote down, and the feasts the town keeps (see `feasts.ts`).
 */
import { mix, roll } from '../shared/rng.ts';
import type { PlaceContext } from '../shared/world.ts';
import { along, type Hour, processionOf, type Walker } from './day.ts';
import { DAY, eraOf } from './family.ts';
import { type Feast, feastOn } from './feasts.ts';
import { ageAt } from './lives.ts';
import { doorstep, type Rite } from './occasions.ts';
import type { Ground, Point } from './place.ts';
import { aForm, formOf, mannerOf, seatOf } from './revolt.ts';

const hour = (start: number, title: string, why: string, thought: string, kind: Hour['kind'], at: Point): Hour => ({ start, title, why, thought, kind, at });

/** Puts other hours in place of those from `from` up to `to`. */
function replace(w: Walker, from: number, to: number, hours: Hour[]) {
  w.plan = [...w.plan.filter((h) => h.start < from || h.start >= to), ...hours].sort((a, b) => a.start - b.start);
}

/**
 * The day a government falls or a state breaks away, and the two days after. Many go to the square
 * and on to the seat of government; others keep their shutters closed.
 */
export function rising(w: Walker, ground: Ground, date: number, sheltered: boolean) {
  const up = ground.place.uprising;
  if (!up) return;
  const days = Math.round((date - ground.place.year) / DAY);
  if (days < 0 || days > 2) return;
  const { p, home } = w;
  const age = ageAt(p, date);
  const rule = seatOf(ground);
  const manner = mannerOf(ground.place);
  const overthrow = up.kind === 'overthrow';
  const old = overthrow ? `the ${formOf(up.from.government)}` : up.from.name;
  const fresh = overthrow ? aForm(up.to.government) : up.to.name;
  const salt = mix(p.key, up.polity, days);
  const pick = <T>(list: readonly T[], n = 0): T => list[mix(salt, n, 411) % list.length];
  const spot = (at: Point, spread: number) => doorstep(ground, at, mix(p.key, 412), spread);
  const square = spot(rule.square, 3);
  const seat = spot({ u: rule.front.u + rule.du * 2, v: rule.front.v + rule.dv * 2 }, 2.6);
  const wake = w.plan[1].start, morning = wake + 48, supper = w.plan[w.plan.length - 3].start;
  const ruler = p.notable?.name === up.to.ruler;
  const joins = ruler || (!sheltered && age >= 15 && age < 62 && roll(p.key, up.polity, 413) < 0.5);

  if (days > 0) {
    const talk = [
      `Is ${fresh} really any different?`,
      overthrow ? `The ${formOf(up.from.government)} is gone. I keep saying it.` : `We answer to nobody in ${up.from.name} now.`,
      `${up.to.ruler} had better keep their word.`,
      age < 13 ? 'Everyone is still talking about it.' : 'There will be a price for this, one way or another.',
    ];
    let n = 0;
    w.plan = w.plan.map((h) => (h.kind === 'meal' || h.kind === 'social' ? { ...h, thought: pick(talk, n++) } : h));
    if (joins && !ruler) {
      replace(w, supper - 88, supper, [
        hour(supper - 88, 'Going back to the square', 'Nobody can stay at home yet.', pick(talk, 7), 'travel', square),
        hour(supper - 50, 'Clearing the square', manner === 'spears' ? 'Burnt wood and broken pots are carried off.' : 'The barricades come down plank by plank.', 'It looks smaller by daylight.', 'work', square),
      ]);
    }
    return;
  }

  if (ruler) {
    replace(w, morning, supper, [
      hour(morning, 'Waiting for word', `The crowd is moving on the ${rule.name}.`, 'If this fails, I will not see another spring.', 'rest', home),
      hour(660, `Going up to the ${rule.name}`, 'The way is being opened.', 'Walk slowly. Let them see me.', 'travel', rule.front),
      hour(720, `Proclaiming ${fresh}`, `From today ${overthrow ? `${up.to.name} is ${fresh}` : `${up.to.name} stands on its own`}.`, 'Say it loud enough to reach the back.', 'social', rule.front),
      hour(900, `Taking over the ${rule.name}`, 'There are seals, keys and papers to be found.', 'Winning it was the easy part.', 'work', rule.front),
    ]);
    return;
  }

  if (joins) {
    const carrying = pick(manner === 'spears'
      ? ['A torch from the hearth is in their hand.', 'They have brought the hay fork.', 'They have tied red cloth round one arm.']
      : manner === 'powder'
      ? ['They have a red ribbon pinned to their coat.', 'They carry a pole with a red cloth nailed to it.', 'They have borrowed an old musket that may not fire.']
      : manner === 'modern'
      ? ['They painted the placard on the back of a box.', 'They hold their phone up to film it.', 'They have a scarf ready against the gas.']
      : ['Their link shows the whole square at once.', 'They carry a strip of light bright enough to read by.']);
    replace(w, morning, supper, [
      hour(morning, 'Going out to the square', overthrow ? `Word has gone round: today they stand against ${old}.` : `Word has gone round: today they break with ${old}.`, pick(['I will not be the one who stayed at home.', 'My heart is going like a drum.', 'Someone has to be there.']), 'travel', square),
      hour(morning + 70, 'Standing in the crowd', carrying, pick(['I have never seen so many of us.', 'Whoever started this, it is all of ours now.', 'Where are they all coming from?']), 'social', square),
      hour(660, `Marching on the ${rule.name}`, `The whole square is moving towards the ${rule.name}.`, pick(['Do not stop now.', 'Keep close to the others.', 'They cannot send all of us home.']), 'travel', seat),
      hour(720, `Facing the ${rule.name}`, overthrow ? `Guards stand between the crowd and the ${formOf(up.from.government)}.` : `The people sent by ${up.from.name} are still inside.`, pick(['Would they really turn on their own neighbours?', 'Hold. Hold.', 'My throat is raw from shouting.']), 'social', seat),
      hour(840, 'Cheering the proclamation', `${up.to.ruler} proclaims ${fresh}.`, pick(['I will tell my grandchildren I was here.', 'Now we find out what we have done.', 'Listen to that noise!']), 'social', seat),
    ]);
    return;
  }

  if (sheltered || age < 15 || roll(p.key, up.polity, 414) < 0.55) {
    replace(w, morning, supper, [
      hour(morning, age < 15 ? 'Kept indoors' : 'Keeping the shutters closed', 'There are crowds in the streets.', age < 13 ? 'Why can’t I go and see?' : pick(['Let them shout. Someone has to keep the house.', 'Please let nobody I love be out there.', 'I have seen what comes after shouting.']), 'rest', home),
      hour(720, 'Eating behind a barred door', 'The noise from the square rises and falls.', age < 13 ? 'Something big is happening and I am missing it.' : 'Is that smoke?', 'meal', home),
      hour(780, 'Listening at the window', 'A neighbour calls the news across the lane.', `${fresh[0].toUpperCase() + fresh.slice(1)}. We shall see how long that lasts.`, 'rest', home),
    ]);
    return;
  }
  w.plan = w.plan.map((h) => (h.kind === 'work' ? { ...h, why: 'The work does not stop for what is happening in the square.', thought: pick(['They can shout all day; this still needs doing.', 'I can hear them from here.', 'I wonder who is winning.']) } : h));
}

/** Minutes of the day a procession sets out, gets there, and the daytime of the feast is over. */
export const LEAVES = 660, ARRIVES = 750, FEASTED = 960;

const routes = new WeakMap<Ground, Map<number, Rite>>();

/** Where a feast's procession sets out and ends, the same for all who walk in it and all who look on. */
export function festivalRite(ground: Ground, feast: Feast): Rite {
  let found = routes.get(ground);
  if (!found) routes.set(ground, (found = new Map()));
  let rite = found.get(feast.key);
  if (rite) return rite;
  const square = ground.site('square', 0);
  const rule = seatOf(ground);
  const first = (kind: 'shrine' | 'burial' | 'field' | 'hall') => ground.sites.get(kind)?.[mix(feast.key, 421) % (ground.sites.get(kind)!.length || 1)];
  const far = (a: Point, b: Point) => Math.hypot(a.u - b.u, a.v - b.v);
  let from: Point | undefined, at = square;
  if (feast.kind === 'crowning') {
    from = rule.front;
    at = first('shrine') ?? square;
  } else if (feast.kind === 'deity' || feast.kind === 'founder') from = first('shrine');
  else if (feast.kind === 'ancestors') {
    from = square;
    at = first('burial') ?? square;
  } else if (feast.kind === 'harvest' || feast.kind === 'sowing') from = first('field');
  // Too short or too long a way is no procession: it sets out from a door a few streets off.
  if (!from || far(from, at) < 4 || far(from, at) > 20) {
    const homes = (ground.sites.get('home') ?? []).filter((h) => far(h, at) > 5 && far(h, at) < 12);
    from = homes[mix(feast.key, 422) % (homes.length || 1)] ?? from ?? rule.front;
  }
  const of = feast.kind === 'crowning' && ground.place.crowning ? [ground.place.crowning.ruler] : [];
  rite = { kind: 'festival', key: feast.key, of, from, at, leaves: LEAVES, arrives: ARRIVES, ends: FEASTED, era: eraOf(ground.place), feast };
  found.set(feast.key, rite);
  return rite;
}

interface Words {
  /** The ceremony at the end of the procession: its title, what is done and what is thought of it. */
  rite: [title: string, why: string];
  thoughts: readonly string[];
}

function words(feast: Feast, place: PlaceContext): Words {
  const crop = place.grows[0] ?? 'food';
  const faith = place.faith?.name ?? 'the old ways';
  switch (feast.kind) {
    case 'harvest':
      return { rite: [`Offering the first ${crop}`, `The first of the ${crop} is set down before everyone.`], thoughts: ['There will be enough this winter.', 'My back remembers every sheaf.', `I never tire of new ${crop}.`] };
    case 'sowing':
      return { rite: ['Blessing the seed', 'A handful from every house goes into one bowl.'], thoughts: ['Let it be a kind year.', 'Tomorrow we begin in the low field.'] };
    case 'herds':
      return { rite: ['Garlanding the young beasts', 'The first born are led out for all to see.'], thoughts: ['A good dropping this year.', 'The little one with the white ear is ours.'] };
    case 'gathering':
      return { rite: ['Greeting the other bands', 'Gifts are laid out and old quarrels talked through.'], thoughts: ['My cousin has grown so tall.', 'Who is that by the fire?'] };
    case 'midwinter':
      return { rite: ['Lighting the great fire', 'Each house takes a flame home from it.'], thoughts: ['From tonight the days grow longer.', 'My fingers are frozen and I do not care.'] };
    case 'midsummer':
      return { rite: ['Gathering for the long evening', 'Nobody means to sleep tonight.'], thoughts: ['It hardly gets dark at all.', 'Save me a place by the music.'] };
    case 'rains':
      return { rite: ['Calling the rain', 'Water is poured on the ground so the sky will answer.'], thoughts: ['I can smell it coming.', 'Let it fall on us all.'] };
    case 'ancestors':
      return { rite: ['Feeding the dead', 'Food and lamps are set out among the graves.'], thoughts: ['Grandmother liked this kind best.', 'One day someone will do this for me.', 'We have not forgotten you.'] };
    case 'deity':
      return { rite: ['Making the offering', `The keepers of ${faith} lead the prayers.`], thoughts: ['I saw the face under the canopy.', 'Keep my house from harm another year.'] };
    case 'founder':
      return { rite: ['Hearing the words read', `The words that began ${faith} are read aloud.`], thoughts: ['I still do not understand that part.', 'I have heard it every year and it still moves me.'] };
    case 'teaching':
      return { rite: ['Listening to the disputation', 'A question is put and anyone may answer it.'], thoughts: ['I would have answered differently.', 'That one argues just to hear themself.'] };
    case 'newyear':
      return { rite: ['Seeing in the year', 'Debts are settled and good wishes traded.'], thoughts: ['This year I mean to do better.', 'Where did the last one go?'] };
    case 'crowning':
      return { rite: ['Watching the crown set on', `${place.crowning!.ruler} swears to rule ${place.polity?.name ?? 'the land'}.`], thoughts: ['Long may it go well for us.', 'The last one made promises too.', 'So that is what a ruler looks like.'] };
  }
}

/** Work that does not stop for a holiday. */
const NEVER_STOPS = new Set(['Nurse', 'Driver', 'Herder', 'Innkeeper', 'Care worker', 'Soldier']);

/** How the night is spent, once supper is over. */
const NIGHT: Record<Feast['night'], [title: string, why: string, thought: string]> = {
  bonfire: ['Sitting round the great fire', 'The fire in the square is fed all evening.', 'Look how high the sparks go.'],
  dancing: ['Dancing in the square', 'There is music, and nobody is allowed to only watch.', 'One more round and then I stop.'],
  lanterns: ['Walking among the lanterns', 'Every door and bough has its light.', 'I wish it could be like this every night.'],
  fireworks: ['Watching the fireworks', 'Powder bursts in colours over the roofs.', 'There! Did you see that one?'],
};

/** The day of a feast or a crowning, as it changes one person's. */
export function feasting(w: Walker, ground: Ground, offset: number, sheltered: boolean) {
  const place = ground.place;
  const feast = feastOn(place, offset);
  if (!feast) return;
  const { p, home, work } = w;
  const rite = festivalRite(ground, feast);
  const said = words(feast, place);
  const salt = mix(p.key, feast.key);
  const pick = <T>(list: readonly T[], n = 0): T => list[mix(salt, n, 423) % list.length];
  const age = ageAt(p, place.year);
  const little = age < 13;
  const spot = (at: Point, spread: number, n = 0) => doorstep(ground, at, mix(p.key, 424, n), spread);
  const square = spot(ground.site('square', 0), 5);
  const there = spot(rite.at, 3.4, 1);
  const wake = w.plan[1].start, morning = wake + 48, supper = w.plan[w.plan.length - 3].start;
  const name = feast.name;
  if (sheltered) {
    w.plan = w.plan.map((h) => (h.kind === 'sleep' ? h : { ...h, thought: little ? 'I can hear the music and I cannot go.' : `Of all days, to miss ${name}.` }));
    return;
  }
  const kept = (h: Hour) => h.start < morning || h.start >= supper;
  const night = NIGHT[feast.night];
  const late = Math.min(1380, supper + 175);
  const evening: Hour[] = [
    hour(supper, 'Eating out among the neighbours', 'Tables are set in the open for ' + name + '.', pick(['Try this one, it is theirs.', 'I have eaten more than is decent.', 'Pass it down the table.']), 'meal', square),
    hour(supper + 55, night[0], night[1], night[2], 'social', square),
    hour(late, 'Walking home from the feast', 'The music follows them down the street.', little ? 'Carry me.' : 'My feet are sore and I am glad of it.', 'travel', home),
    hour(Math.min(1415, late + 25), 'Sleeping', 'It has been a long, good day.', 'The drums are still in my ears.', 'sleep', home),
  ];
  const ruler = feast.kind === 'crowning' && p.notable?.name === place.crowning?.ruler;
  if (ruler) {
    w.plan = [
      ...w.plan.filter((h) => h.start < morning),
      hour(morning, 'Being robed', 'Today they are crowned.', 'Stand still. Breathe.', 'rest', home),
      { ...hour(LEAVES, 'Riding at the head of the procession', 'The whole town has turned out to see them.', 'Smile. Not too much.', 'travel', rite.at), rite },
      { ...hour(ARRIVES, 'Being crowned', `They swear to rule ${place.polity?.name ?? 'the land'}.`, 'It is heavier than I thought.', 'social', rite.at), rite },
      hour(FEASTED - 90, 'Receiving homage', 'One after another they come to pledge themselves.', 'I must remember who stayed away.', 'work', rite.at),
      ...evening,
    ];
    return;
  }
  if (NEVER_STOPS.has(work.title) && !little) {
    w.plan = [
      ...w.plan.filter((h) => h.start < supper).map((h) => (h.kind === 'work' || h.kind === 'meal' ? { ...h, thought: `Others have the day for ${name}. Somebody has to work.` } : h)),
      ...evening,
    ];
    return;
  }
  w.dress = 'festive';
  const dressing = hour(morning, `Dressing for ${name}`, feast.why, pick([little ? 'Is it today? Is it now?' : 'The good cloth, today.', 'I can hear them practising.', 'No work today.']), 'rest', home);
  const feastingHours: Hour[] = [
    hour(ARRIVES + 60, 'Feasting', 'Every house has brought what it can.', pick(said.thoughts, 2), 'meal', square),
    hour(ARRIVES + 120, little ? 'Playing at the feast' : pick(['Trading news with old friends', 'Watching the games', 'Resting in the shade of the stalls'], 3), 'The afternoon has nothing in it but this.', little ? 'I won a round!' : pick(said.thoughts, 4), 'social', square),
  ];
  // Some take their places along the way instead of walking in it.
  if (age >= 62 || age < 5 || roll(p.key, feast.key, 425) < 0.2) {
    const path = processionOf(ground, rite);
    const side = spot(along(path, 0.25 + roll(p.key, 426) * 0.6), 0.9, 2);
    w.plan = [
      ...w.plan.filter(kept).filter((h) => h.start < supper),
      dressing,
      hour(LEAVES - 40, 'Finding a place to watch', 'The way is already lined.', 'Not behind the tall ones.', 'travel', side),
      hour(LEAVES, 'Watching the procession go by', feast.why, pick(said.thoughts), 'social', side),
      hour(ARRIVES - 20, 'Following the crowd', 'The last of it has passed.', pick(said.thoughts, 1), 'travel', there),
      hour(ARRIVES, said.rite[0], said.rite[1], pick(said.thoughts, 1), 'social', there),
      ...feastingHours,
      ...evening,
    ].sort((a, b) => a.start - b.start);
    return;
  }
  const meet = spot(rite.from, 1.4, 3);
  w.plan = [
    ...w.plan.filter((h) => h.start < morning),
    dressing,
    hour(LEAVES - 75, 'Going to meet the procession', 'They gather where it always sets out.', 'Hurry, or we walk at the very back.', 'travel', meet),
    hour(LEAVES - 30, 'Waiting for it to set out', 'The drums are being tried.', pick(said.thoughts), 'social', meet),
    { ...hour(LEAVES, 'Walking in the procession', feast.why, pick(said.thoughts), 'travel', there), rite },
    { ...hour(ARRIVES, said.rite[0], said.rite[1], pick(said.thoughts, 1), 'social', there), rite },
    ...feastingHours,
    ...evening,
  ];
}
