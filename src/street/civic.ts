/**
 * What a town does together, as it changes one person's day. A rising comes from what history wrote
 * down; nothing here is invented that history did not do.
 */
import { mix, roll } from '../shared/rng.ts';
import type { Hour, Walker } from './day.ts';
import { DAY } from './family.ts';
import { ageAt } from './lives.ts';
import { doorstep } from './occasions.ts';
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
