import { A, type Activity } from './activities.ts';
import { G } from './goods.ts';
import type { Sim } from './sim.ts';
import type { Person, Settlement } from './types.ts';

const BY_ACTIVITY: Partial<Record<Activity, string[]>> = {
  [A.Gather]: [
    'The bushes past the ridge are still heavy.',
    'Careful. Some of these are bitter.',
    'If I fill this twice, we eat well tonight.',
    'My mother showed me which roots are good.',
  ],
  [A.Hunt]: ['Fresh tracks. Stay downwind.', 'Quiet now.', 'If I miss, it is roots again tonight.', 'There, between the trees.'],
  [A.Fish]: ['The fish rest where the water is shaded.', 'Patience. The water tells you.', 'A good day for a full net.'],
  [A.Farm]: ['The soil is dark and soft here.', 'Weeds again. Always weeds.', 'Let the rain come, but not too much.', 'This grain will carry us through winter.'],
  [A.Herd]: ['The young ones keep wandering off.', 'Fat and healthy. Good.', 'I know each of them by their face.'],
  [A.Chop]: ['This old tree has stood longer than my grandmother.', 'Swing, breathe, swing.', 'The fire needs wood before the cold comes.'],
  [A.Mine]: ['Good flint rings when you tap it.', 'My shoulders will remember this.', 'There is more under this layer.'],
  [A.Build]: ['This wall will outlast me.', 'Hold it steady.', 'A dry roof is a fine thing.'],
  [A.Toolmaking]: ['One careful strike.', 'A sharp edge makes light work.', 'That flake is wasted. Again.'],
  [A.Tailor]: ['Small stitches keep the wind out.', 'The little ones will need warmer things.'],
  [A.Pottery]: ['Thin walls, even heat.', 'If it cracks in the fire I will weep.'],
  [A.Smith]: ['Watch the colour of the flame.', 'Hotter. It must be hotter.'],
  [A.Cook]: ['Smells good already.', 'A pinch more of the green leaves.'],
  [A.Preserve]: ['This must last until spring.', 'Keep the smoke slow.'],
  [A.Herbs]: ['Willow for fever, yarrow for wounds.', 'Pick the young leaves only.'],
  [A.Heal]: ['Rest now. I am here.', 'The fever must break tonight.'],
  [A.Experiment]: ['What if I heated it first?', 'There must be a better way.', 'Strange. Why did it do that?'],
  [A.Study]: ['These marks hold the words of people long gone.', 'If this is true, then so is that.'],
  [A.Explore]: ['What lies past those hills?', 'No one has walked here in a long time.'],
  [A.Teach]: ['Watch my hands.', 'Slowly. Now you try.'],
  [A.Learn]: ['Show me again.', 'I think I understand.'],
  [A.Play]: ['I am the hunter and you are the deer!', 'You cannot catch me!', 'One more game before dark.'],
  [A.Story]: ['They love the one about the flood.', 'In the first days, the sun was cold...'],
  [A.Socialize]: ['It is good to talk.', 'I have been meaning to tell someone this.'],
  [A.Court]: ['My heart is loud. Can they hear it?', 'Be calm. Smile.'],
  [A.Eat]: ['I needed this.', 'Nothing tastes better after a long day.'],
  [A.Water]: ['Cold and clear.', 'My throat is dry as dust.'],
  [A.Warm]: ['My fingers are finally warm.'],
  [A.Rest]: ['Just a moment of quiet.'],
  [A.Mourn]: ['I keep listening for a voice that will not come.'],
  [A.Govern]: ['Both of them think they are right.', 'Will the stores last until the thaw?'],
  [A.Childcare]: ['Little hands, always reaching.', 'Sleep, small one.'],
  [A.Trade]: ['Do not take the first offer.', 'A long road, but a good bargain at the end.'],
  [A.Raid]: ['Stay close to the others.', 'We have no choice. Our children are hungry.'],
  [A.Migrate]: ['Everything we own on our backs again.'],
  [A.Festival]: ['Tonight we sing until the stars fade.'],
};

export function thoughtFor(sim: Sim, p: Person, act: Activity): string {
  const rng = sim.rng;
  const s = sim.settlements.get(p.settlementId);
  if (p.disease >= 0) return rng.pick(['Everything aches.', 'So cold, and then so hot.', 'Water. Please.']);
  if (p.injury > 0.3) return `Still sore from being ${p.injuryCause}.`;
  if (p.nutrition < 0.35) return rng.pick(['There is never enough.', 'The little ones look so thin.', 'We cannot go on like this.']);
  if (act === A.Sleep) {
    const partner = sim.people.get(p.spouseId);
    return partner && rng.chance(0.4) ? `Dreaming of ${partner.name}.` : rng.pick(['Dreaming of running deer.', 'Dreaming of the sea.', 'Dreaming of home.', 'Deep, dreamless sleep.']);
  }
  if (p.moodShift < -0.35 && rng.chance(0.6)) return 'I keep expecting to hear a voice that will not come.';
  if (p.pregnantDay >= 0 && rng.chance(0.25)) return rng.pick(['The baby kicked today.', 'What shall we name the child?']);
  if (rng.chance(0.18)) {
    const personal = personalThought(sim, p);
    if (personal) return personal;
  }
  if (rng.chance(0.1) && s) {
    if (s.foodDays < 5) return 'The stores are nearly bare.';
    if (sim.season() === 'Autumn') return 'The nights are turning cold. Winter is coming.';
    if (sim.weather.droughtDays > 0) return 'When did it last rain?';
    if (sim.weather.omen > 0) return 'That light in the sky. What does it mean?';
  }
  const lines = BY_ACTIVITY[act];
  return lines ? rng.pick(lines) : '';
}

function personalThought(sim: Sim, p: Person): string {
  const rng = sim.rng;
  const kids = p.children.map((id) => sim.people.get(id)).filter((c): c is Person => !!c && sim.age(c) < 14);
  if (kids.length && rng.chance(0.5)) return `${rng.pick(kids).name} is growing so fast.`;
  let friend: Person | undefined;
  let rival: Person | undefined;
  for (const [id, r] of p.relations) {
    if (r.aff > 0.5 && rng.chance(0.3)) friend = sim.people.get(id) ?? friend;
    if (r.aff < -0.35) rival = sim.people.get(id) ?? rival;
  }
  if (p.spouseId < 0 && sim.age(p) >= 16 && sim.age(p) < 40 && friend && friend.female !== p.female) {
    return `${friend.name} smiled at me by the fire.`;
  }
  if (rival && rng.chance(0.4)) return `${rival.name} had better keep out of my way.`;
  if (friend) return `I wonder what ${friend.name} is doing.`;
  return '';
}

/** A line of conversation and a reply. */
export function chatter(sim: Sim, a: Person, b: Person, s: Settlement | undefined): [string, string] {
  const rng = sim.rng;
  const lines: [string, string][] = [
    ['Did you sleep well?', 'Like a stone.'],
    ['My knees say rain is coming.', 'Your knees say that every day.'],
    ['I saw an eagle this morning.', 'A good sign.'],
    ['Come eat with us tonight.', 'Gladly.'],
    ['Remember the great snow?', 'How could I forget it?'],
    ['I dreamed of my mother.', 'What did she say?'],
  ];
  if (s) {
    if (s.foodDays < 6) lines.push(['The stores are almost empty.', 'We must hunt further out.'], ['Are the children eating?', 'Not enough.']);
    if (s.foodDays > 40) lines.push(['The stores are full.', 'May it stay so.']);
    if (s.stores[G.Clothing] < s.members.length * 0.5) lines.push(['We need more warm hides.', 'Before the frost.']);
    if (!s.nomadic) lines.push(['The grain is coming up well.', 'If the birds leave it alone.']);
    const leader = sim.people.get(s.leaderId);
    if (leader && leader !== a && leader !== b) lines.push([`What do you make of ${leader.name}?`, rng.pick(['Wise enough.', 'Talks too much.', 'We could do worse.'])]);
  }
  const partner = sim.people.get(b.spouseId);
  if (partner && partner !== a) lines.push([`How is ${partner.name}?`, rng.pick(['Well, thank you.', 'Tired.', 'Still snoring.'])]);
  const child = sim.people.get(rng.pick(b.children.length ? b.children : [-1]));
  if (child && sim.age(child) < 10) lines.push([`${child.name} is getting big!`, 'And eats like a bear.']);
  if (sim.weather.droughtDays > 0) lines.push(['The stream is lower every day.', 'The old ones are worried.']);
  if (sim.weather.omen > 0) lines.push(['Have you seen the star with the tail?', 'I cannot look away.']);
  if (sim.season() === 'Winter') lines.push(['This cold bites.', 'Sit closer to the fire.']);
  if (a.spouseId === b.id) lines.push(['Come here, you.', 'You smell of smoke.'], ['What are you thinking?', 'About us.']);
  return rng.pick(lines);
}
