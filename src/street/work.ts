import { roll } from '../shared/rng.ts';
import type { NotableRole, PlaceContext, Technique } from '../shared/world.ts';
import { CALL_AGES } from '../shared/war.ts';
import { ageAt, type Life } from './lives.ts';

export type Site =
  | 'home'
  | 'wild'
  | 'field'
  | 'pen'
  | 'workshop'
  | 'kiln'
  | 'water'
  | 'dock'
  | 'market'
  | 'shrine'
  | 'hall'
  | 'mine'
  | 'mill'
  | 'office'
  | 'school'
  | 'hospital'
  | 'station'
  | 'square'
  | 'burial';
export interface Work {
  title: string;
  site: Site;
  activity: string;
  why: string;
  thought: string;
  tool: 'basket' | 'staff' | 'pot' | 'book' | 'hammer' | 'bag' | 'none';
}
const job = (title: string, site: Site, activity: string, why: string, thought: string, tool: Work['tool']): Work => ({
  title,
  site,
  activity,
  why,
  thought,
  tool,
});
const jobs = {
  forager: job('Forager', 'wild', 'Gathering roots', 'The household needs fresh food before dusk.', 'The damp ground loosens easily here.', 'basket'),
  fisher: job(
    'Fisher',
    'water',
    'Mending a fishing net',
    'A broken mesh lets the whole catch slip through.',
    'One more knot before the water rises.',
    'basket',
  ),
  farmer: job(
    'Farmer',
    'field',
    'Tending the crop',
    'The family works its plot while the light holds.',
    'These rows need another pair of hands.',
    'staff',
  ),
  herder: job(
    'Herder',
    'pen',
    'Counting the herd',
    'The young animals need water and a sound enclosure.',
    'One of the young ones always hangs back.',
    'staff',
  ),
  potter: job(
    'Potter',
    'kiln',
    'Coiling a clay vessel',
    'The next firing needs a full shelf of dry pots.',
    'I can feel the thin spot under my thumb.',
    'pot',
  ),
  weaver: job('Weaver', 'workshop', 'Passing the shuttle', 'A neighbour is waiting for a length of cloth.', 'The edge pulls tight if I hurry.', 'basket'),
  builder: job(
    'Builder',
    'workshop',
    'Fitting a lintel',
    'The doorway needs a sound beam before work continues.',
    'That corner sits a finger too high.',
    'hammer',
  ),
  porter: job(
    'Porter',
    'dock',
    'Unloading the hold',
    'The crew has to clear the cargo before the tide turns.',
    'I can carry one more bale before the bell.',
    'bag',
  ),
  merchant: job(
    'Merchant',
    'market',
    'Measuring out goods',
    'People have come to exchange their household surplus.',
    'That measure was full when I set it down.',
    'basket',
  ),
  levy: job('Soldier', 'hall', 'Drilling with the levy', 'They came for everyone my age.', 'I would rather be at home.', 'staff'),
  soldier: job('Soldier', 'hall', 'Standing watch', 'Someone must keep the gate staffed.', 'My relief should be here by sundown.', 'staff'),
  priest: job(
    'Faith keeper',
    'shrine',
    'Preparing the gathering',
    'Neighbours are coming to observe the rites together.',
    'I remember the words my teacher used.',
    'none',
  ),
  scribe: job(
    'Scribe',
    'hall',
    'Recording deliveries',
    'The storekeepers need an account of what came in.',
    'There was another sack at the back.',
    'book',
  ),
  miner: job(
    'Miner',
    'mine',
    'Sorting the ore',
    'Good stone must be separated before the next load.',
    'This piece feels heavier than the others.',
    'hammer',
  ),
  mill: job(
    'Mill hand',
    'mill',
    'Tending the spinning frames',
    'A broken thread holds up the next length of yarn.',
    'There it goes again, the third spindle.',
    'hammer',
  ),
  clerk: job(
    'Clerk',
    'office',
    'Checking the accounts',
    'The books must balance before the office closes.',
    'I should check yesterday’s figures.',
    'book',
  ),
  teacher: job('Teacher', 'school', 'Teaching a lesson', 'The class is learning to read and count.', 'Let the quieter ones have a turn.', 'book'),
  nurse: job(
    'Nurse',
    'hospital',
    'Making the ward rounds',
    'Patients need their observations checked before handover.',
    'I promised I would come back to this bed.',
    'bag',
  ),
  driver: job(
    'Driver',
    'station',
    'Working the bus route',
    'The next stop serves people coming off their shifts.',
    'There is someone running for the stop.',
    'bag',
  ),
  programmer: job(
    'Programmer',
    'office',
    'Testing a program',
    'A colleague needs a working build this afternoon.',
    'I know where that extra record came from.',
    'book',
  ),
  pupil: job('Pupil', 'school', 'Practising a lesson', 'The teacher has set the class a new exercise.', 'I think I can do this one by myself.', 'book'),
  baker: job('Baker', 'workshop', 'Setting the loaves to bake', 'Half the street takes its bread from this oven.', 'The heat is in the stones. Now.', 'basket'),
  innkeeper: job('Innkeeper', 'market', 'Serving those off the road', 'Travellers want a meal and somewhere to sleep.', 'That one has not paid for yesterday.', 'pot'),
  carter: job('Carter', 'square', 'Loading the cart', 'Grain and timber have to be across town by noon.', 'The near wheel is creaking again.', 'staff'),
  washer: job('Washer', 'water', 'Beating the wash clean', 'Other households pay to have their linen done.', 'My hands will not be warm till evening.', 'basket'),
  servant: job('Servant', 'hall', 'Seeing to a great house', 'There are floors, fires and water to be carried.', 'They never notice unless it is missed.', 'pot'),
  shopkeeper: job('Shop assistant', 'market', 'Filling the shelves', 'The morning has emptied half of them.', 'Somebody will want the one at the very back.', 'bag'),
  cook: job('Cook', 'market', 'Getting the orders out', 'The midday rush has no patience.', 'Two more, and then I sit down.', 'pot'),
  carer: job('Care worker', 'hospital', 'Helping someone to wash and dress', 'Those who cannot manage alone are waiting.', 'Slowly. We have time for this.', 'bag'),
  assembler: job('Assembler', 'mill', 'Fitting parts on the line', 'The next one is already on its way along.', 'That screw never sits straight the first time.', 'hammer'),
  mechanic: job('Mechanic', 'workshop', 'Taking an engine apart', 'Its owner cannot get to work without it.', 'There is the worn one.', 'hammer'),
  electrician: job('Electrician', 'workshop', 'Tracing a fault in the wiring', 'A whole house is sitting in the dark.', 'Test it before you touch it.', 'bag'),
  child: job('Child', 'square', 'Playing a chasing game', 'The other children have finished their chores.', 'One more turn before we go home.', 'none'),
  infant: job('Small child', 'home', 'Being cared for', 'Someone at home is looking after the little one.', 'A familiar voice is close by.', 'none'),
  elder: job('Elder', 'home', 'Helping at home', 'The household shares its lighter work.', 'I have done this since I was small.', 'basket'),
  healer: job('Healer', 'home', 'Dressing a sore foot', 'A neighbour has come for care.', 'Clean cloth first, then the binding.', 'bag'),
};
/**
 * How common a trade is beside the others of its sector, 1 if not listed: at first, and then as each
 * technique takes more of it over (the latest that is known counts).
 */
type Share = [first: number, ...later: [Technique, number][]];
const byHand: Share = [1, ['factories', 0.15], ['electricity', 0.06], ['computing', 0.02], ['robotics', 0]];
const SHARES = new Map<Work, Share>([
  [jobs.potter, byHand],
  [jobs.weaver, byHand],
  [jobs.miner, [0.4, ['factories', 0.6], ['automobile', 0.25], ['computing', 0.08], ['robotics', 0]]],
  [jobs.mill, [1, ['automobile', 0.6], ['computing', 0.25], ['robotics', 0.05]]],
  [jobs.assembler, [1, ['ai', 0.6], ['robotics', 0.1]]],
  [jobs.mechanic, [0.6, ['robotics', 0.3]]],
  [jobs.electrician, [0.4, ['robotics', 0.2]]],
  [jobs.baker, [0.8, ['factories', 0.4], ['computing', 0.15], ['robotics', 0.05]]],
  [jobs.innkeeper, [0.5, ['computing', 0.3]]],
  [jobs.carter, [0.7]],
  [jobs.washer, [0.6]],
  [jobs.servant, [0.7, ['automobile', 0.25], ['computing', 0.05], ['robotics', 0]]],
  [jobs.shopkeeper, [1, ['ai', 0.6], ['robotics', 0.2]]],
  [jobs.cook, [0.6]],
  [jobs.builder, [1, ['factories', 0.7], ['robotics', 0.3]]],
  [jobs.porter, [1, ['automobile', 0.4], ['containers', 0.1], ['robotics', 0]]],
  [jobs.driver, [1, ['robotics', 0.1]]],
  [jobs.soldier, [1, ['factories', 0.6], ['computing', 0.25]]],
  [jobs.clerk, [1, ['ai', 0.5]]],
  [jobs.priest, [0.3]],
]);
/** Teachers go by the pupils: of the grown, this share of the share who can read, which is about one to twenty pupils. */
const TEACHERS = 0.018;
/** Scribes go by how many can read, and there are fewer as print, offices and then machines write instead. */
const SCRIBES: Share = [0.1, ['printing', 0.025], ['banking', 0.015], ['factories', 0.005], ['computing', 0]];
const latest = ([first, ...later]: Share, place: PlaceContext) => later.findLast(([t]) => place.techniques.includes(t))?.[1] ?? first;
/** What the hours of someone's work are called, which for some is no work. */
export const whereabout = (work: Work) =>
  work === jobs.pupil ? 'At school' : work === jobs.child ? 'At play' : work === jobs.elder || work === jobs.infant ? 'At home' : 'At work';
/**
 * What someone history remembers does on an ordinary day. Their deed belongs to their life story,
 * not to this morning.
 */
function renown(role: NotableRole, place: PlaceContext): Work {
  const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
  const written = has('writing');
  switch (role) {
    case 'ruler':
      if (has('computing')) return job(role, 'hall', 'Working through the day’s briefings', 'Choices nobody else may make wait on the desk.', 'Whatever I answer, somebody will be angry.', 'book');
      if (has('printing')) return job(role, 'hall', 'Meeting the ministers', 'The business of the country is laid out each morning.', 'Two of them want the same money.', 'book');
      if (written) return job(role, 'hall', 'Hearing petitions', 'People bring the quarrels they could not settle at home.', 'Both of them sound certain.', 'staff');
      return job(role, 'hall', 'Sharing out the stores', 'Followers stay with a leader who shares fairly.', 'Remember who brought what.', 'staff');
    case 'general':
      if (has('computing')) return job(role, 'hall', 'Studying the maps', 'An army that is not ready invites trouble.', 'Fuel first, then everything else.', 'book');
      return job(role, 'square', 'Drilling the fighters', 'An army that is not ready invites trouble.', 'Their line still bends on the left.', 'staff');
    case 'prophet':
      return job(role, 'shrine', 'Teaching those who gather', 'People have walked a long way to listen.', 'Say it simply, then say it again.', 'staff');
    case 'scholar':
      if (written) return job(role, 'hall', 'Writing by the window', 'An idea kept only in one head dies with it.', 'That line is not right yet.', 'book');
      return job(role, 'hall', 'Reciting the old accounts', 'The young ones must carry every word.', 'The third verse always slips them.', 'staff');
    case 'inventor':
      return job(role, 'workshop', has('electricity') ? 'Testing a prototype' : 'Trying a new way of working', 'The last attempt came close.', 'If it holds this time, everyone will want one.', 'hammer');
    case 'founder':
      return job(role, 'square', 'Pacing out the new streets', 'A town grows where someone insists on it.', 'Water has to reach this side too.', 'staff');
    case 'explorer':
      if (written) return job(role, 'hall', 'Drawing up a chart', 'The next voyage rests on what the last one saw.', 'Nobody has seen past that cape.', 'book');
      return job(role, 'square', 'Questioning travellers', 'Every traveller knows a path nobody else does.', 'Two days past the river, they said.', 'staff');
  }
}
export function careerChange(p: Life) {
  const year = Math.floor(p.born) + 32 + p.key % 22;
  return roll(p.key, year, 204) < .48 ? year : Infinity;
}
export function occupation(p: Life, place: PlaceContext): Work {
  const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
  const age = ageAt(p, place.year);
  if (p.notable) return renown(p.notable.role, place);
  if (p.served && place.year >= p.served.from && place.year < p.served.until) return jobs.levy;
  const school = has('writing') && roll(p.key, Math.floor(p.born), 201) < place.health.literacy;
  if (age < 5) return jobs.infant;
  if (age < (school ? 16 : 12)) return school ? jobs.pupil : jobs.child;
  if (age > 68 && roll(p.key, Math.floor(p.born), 203) < 0.7) return jobs.elder;
  // A second career has the same start year on every visit.
  const change = careerChange(p);
  const period = Math.min(place.year, p.death ?? Infinity) >= change ? change : Math.floor(p.born);
  const sector = roll(p.key, period, 205);
  const grown = age >= 16;
  const options: Work[] = [];
  if (sector < place.economy.farmShare) {
    options.push(has('farming') && place.grows.length ? jobs.farmer : jobs.forager);
    if (place.keeps.length) options.push(jobs.herder);
    if (place.transport.port || has('boats')) options.push(jobs.fisher);
  } else if (sector < place.economy.farmShare + place.economy.industryShare) {
    options.push(jobs.builder);
    if (has('pottery')) options.push(jobs.potter);
    if (has('weaving')) options.push(jobs.weaver);
    if (has('iron') || has('copper')) options.push(jobs.miner);
    // The mills are most of industry until engines are built by the line.
    const engines = has('automobile') || has('computing');
    if (has('factories')) options.push(jobs.mill, engines ? jobs.assembler : jobs.mill);
    if (has('factories') && engines) options.push(jobs.mechanic);
    if (has('factories') && engines && place.has.electricity > 0) options.push(jobs.electrician);
  } else {
    // A band of foragers has nobody to sell to, and nobody to bake or wash for.
    const band = place.settlement?.kind === 'camp' || (!place.settlement && !has('farming'));
    options.push(band ? jobs.healer : jobs.merchant);
    if (!band) {
      if (has('farming')) options.push(jobs.baker, jobs.innkeeper);
      if (has('wheel') && !has('automobile')) options.push(jobs.carter);
      if (has('weaving') && !has('electricity')) options.push(jobs.washer);
      if (has('masonry') && place.polity) options.push(jobs.servant);
      if (has('factories')) options.push(jobs.shopkeeper, jobs.cook);
      if (has('germ-theory') && has('electricity')) options.push(jobs.carer);
    }
    if (place.transport.port) options.push(jobs.porter, jobs.porter);
    if (place.polity) options.push(jobs.soldier);
    if (place.faith && place.faith.kind !== 'secular') options.push(jobs.priest);
    if (has('writing')) options.push(jobs.scribe, jobs.teacher);
    if (has('banking')) options.push(jobs.clerk);
    if (has('germ-theory')) options.push(jobs.nurse, jobs.nurse);
    if (has('automobile') && place.transport.road) options.push(jobs.driver);
    if (has('computing') && place.has.electricity > 0) options.push(jobs.programmer);
  }
  // Those who bear arms are those war calls up (see `calledTo`).
  const fights = !p.female && age >= CALL_AGES[0] && age < CALL_AGES[1];
  const share = (work: Work) => {
    // Teachers and scribes are not a matter of sector: they are drawn from all the grown, below.
    if (work === jobs.teacher || work === jobs.scribe || (work === jobs.soldier && !fights)) return 0;
    return latest(SHARES.get(work) ?? [1], place);
  };
  // Whoever was followed before trades were weighed keeps theirs, if anyone could still have it.
  const kept = p.trade?.period === period ? options.find((o) => o.title === p.trade!.title) : undefined;
  if (kept && (kept === jobs.teacher ? grown : kept === jobs.scribe ? grown && latest(SCRIBES, place) > 0 : share(kept) > 0)) return kept;
  if (grown && has('writing')) {
    if (roll(p.key, period, 207) < place.health.literacy * TEACHERS) return jobs.teacher;
    if (roll(p.key, period, 208) < place.health.literacy * latest(SCRIBES, place)) return jobs.scribe;
  }
  // An even pick, held to as often as the trade is still common and made again by share if not:
  // so each trade comes out at its share, and most keep their work as the years change the shares.
  const pick = options[Math.floor(roll(p.key, period, 206) * options.length)];
  if (roll(p.key, period, 209) < share(pick)) return pick;
  let left = roll(p.key, period, 210) * options.reduce((sum, o) => sum + share(o), 0);
  return options.find((o) => (left -= share(o)) < 0)!;
}
