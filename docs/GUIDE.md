# Guide

The longer story of how Hearth works. For what it is and how to run it, see the [README](../README.md).

## Watching, and sitting back

At the Watch speed time follows what happens. Quiet centuries go by quickly, time slows for a
few seconds when there is news, and then it picks up again: on a new world the first fields come within
seconds, and the first state, the first town and the first war mostly within three minutes. What time
slows for is said over the map. A whole run to today still takes about 40 minutes. The choice is made
from what has already happened and never from what is to come, and it only decides when history takes
its next step, never what the step does: the same world comes out at any speed.

**Sit back** hands the camera to the app. It is offered when a world begins, and is always under the
date or on `B`. The app flies to what matters, puts on the map layer that explains it, and says the
year, the place and what is happening in a line or two. What can be seen among the houses (a siege, a
battle, a rising, a plague, a famine) it goes down to, stays until it has played, and comes up again.
It keeps to its stories: the states and wars it has shown before come first, so a war that was seen to
begin is seen to end. Between the dramas it spends an ordinary day with someone, or goes to a feast.
After today it goes to the Moon and Mars too, once people live there.

Any key, drag, turn of the wheel or click on the map gives the camera back at once, with your own
layer. **Sit back again** goes on. If your system asks for less motion, the view cuts from place to
place and does not fly.

## After today

History halts once at today. "Let history run on", or any speed button, carries it on for as long
as you like. Machines, new medicine, rockets, fusion and the rest are invented and spread; births
fall and then recover; the climate warms and the sea rises, so coastal cities build walls, float,
move inland or are lost; states join, split and fight; there are plagues, rare disasters, and
people on the Moon and Mars. Watching speed is about a year a second there, a little more when nothing happens. History up to today is
the same as before, and the future has been run to the year 2500.

### The Moon and Mars

Both are globes with their great features named and in their places, drawn by the program with no
pictures or measured heights. The chronicle records the first landing on each, the first people to
stay and the first child born there, and clicking such news takes you to it.

Nothing is there until history gets there. First comes a station by the ice at the Moon's south
pole, or a dome on a northern plain of Mars where ice lies shallow. As numbers grow, more places are
taken up (polar rims, lava tubes, canyons, a listening post on the far side), in an order that
differs from world to world. Each lives by what is there: sunlight or a reactor, ice, soil or rock
overhead, and ships that reach the Moon in days but leave for Mars only every 26 months. Come down
on one to see it built up close, and click a person or a machine to ask about it. Time stands still
there, as it does among people on Earth, until you press a speed button. Settlements are a picture
of what the history counts: they send nothing back into it.

## Two kinds of history

A new world is begun as one of two. **Like real history** is steered towards the real calendar:
people and inventions keep close to the real dates.
**Anything can happen** (the preselected one) has no steering. Births and invention follow only
what the world knows: medicine, engines and cheap bread fill and empty cradles, and the real
dates mean nothing. Knowledge can be lost when states collapse, in sacks, great plagues and long
wars, giving dark ages, and be found again later. A few times a world may take a turn that is
told as a turning point: a winter that lasts a generation, a great dying, an empire that stops the
clock, closed books, an age of wonders, engines centuries early, atomic war, a hothouse, machines
that take charge or go to war, a sky nobody can get through. The catch is that these worlds do not
match real dates, and some will still be riding horses in 2026. The header names each age from what
the world has, not from its date, and the map and its towns follow. The choice is saved with the
world (old saves are like real history) and can be set in the address as `?seed=hearth&mode=wild`
or `mode=real`. `bun scripts/history-spread.ts` runs twenty seeds side by side and prints how far
apart they end up.

## Your worlds

The start screen puts the world last played first: **Continue** goes on with it, and behind the card
the planet shows it as it was left and then lives through its history again (from the pictures the
timeline keeps; with reduced motion asked for it stands still). Below are the saved worlds, each with
a small map of its states, its age, its people and its largest state. These are worked out with every
save and kept with the world's entry; worlds saved before that get them the first time they are
listed. The three dots on a world, and the menu inside one, hold the rest:

- **Rename**: a name in place of the seed. The seed stays what it was.
- **Copy a link**: an address like `?world=ember+412&mode=real`, which offers that world on someone's
  start screen. It begins nothing until they say so, and carries only the seed and the kind of
  history: what you did in the world yourself is not part of it.
- **Save to a file**: all of the world, the timeline and the moments kept for going back included, in
  one `.hearth` file. **Open a file** on the start screen brings it in, beside the world it was made
  from if that is still there. Worlds live in the browser, so this is how to keep one safe or move it.
- **Delete** (start screen only): the world can be had back for ten seconds.

`?seed=hearth&mode=wild` is another thing: it begins a world at once, for screenshots and measurements.

## Rewind and branch

Drag the timeline back and press **Branch from here**. A new world is made that continues from
that moment, paused there, with the same seed and the same kind of history. Everything before the
branch point is shared with the original (its timeline, chronicle, statistics and followed
people); from there the two can differ. The menu of a branch has **Compare with the original**:
people over time for both with the branch point marked, a table at the latest year both have
reached (people, states, towns over a million, income, life expectancy, warming, techniques one
has and the other lacks) and a sentence or two worked out from those numbers. The history worker
takes the statistics after every step, so two worlds that are the same have the same numbers in the
same years. **Open the original** goes back, and the original's menu lists its branches. A branch
can be branched again, and is named by the years it was branched at. Branching never changes the
world it was made from.

How it works: the engine can be saved exactly between two steps, so the worker takes a full save
at fixed years (every 750 years in the early ice age, 400 to 1 CE, 150 to 1500, 100 to 1800, 40
after that and 75 after today, with the start and today always kept). The page packs each one in
a worker and keeps it in memory until the next save. The vault stores it as a record of its own,
shared by blob between a world and its branches (a blob goes when the last world that refers to it
does), and from then on the page holds only the reference. Branching loads the nearest earlier
checkpoint into a fresh history and runs it on to the exact year. `tests/rewind.test.ts` checks that a resumed run is byte for byte the run that never
stopped, for several seeds, eras and both kinds of history.

Storage (hearth, real history, whole run to 2026, `bun scripts/history-checkpoints.ts`): 37
checkpoints, 389 MB raw and 112 MB packed. One checkpoint is 2.0 MB packed in the ice age, 3.2 MB at
1 CE, 3.8 MB in 1700 and 4.4 MB in 2000. Before deflating, an engine save is laid out anew
(`src/app/enginepack.ts`): lists of records as columns, noisy decimals byte by byte, and capacity as
its difference from farmed capacity, all undone to the very same bytes. The present state, written
at every save, is only deflated, which is quicker (15 MB to 6 MB). The timeline's pictures (29 MB
for the whole run, never more than 80) keep their cells as steps from every fourth picture. A branch
costs only the checkpoints it adds, since the earlier ones are shared. Going back takes 1.3 s to
load a checkpoint plus the years to run on, 3 to 4 s in all from anywhere on that history (about 1.4
times that in a browser). If the browser refuses to store more, the oldest checkpoints are dropped
(never the start), the world is kept, and going back to old years then takes longer; the menu says
so. A world saved before this existed has no checkpoints: looking back offers **Rebuild the past**,
which runs the history again from the start in the background, checks the result against the saved
world by hash, and refuses with a message if they differ.

## How it holds billions

- **The field** counts people, land use, culture, faith, knowledge and states across a grid of
  quarter degree cells. It is the only authority on totals, and it runs in a web worker.
- **The register** keeps every person you have looked at closely, their family, and the few
  people history itself remembers.
- **The streets**, which appear on the map as you zoom in, give the people around you a day minute
  by minute: sleep, meals, the walk or the train to work, the market, the evening at home.

### Down among the houses

There is one view. Zoom into a peopled place with the wheel, a trackpad pinch or the `+` key and its houses
fade in over the map, each town on its own spot, beside the same river or coast. Closer still,
people can be told apart and clicked, and a bar appears with the time controls (pause, or from a
minute to ten years each second). History waits while those controls are in charge and takes up its
old pace when you zoom out. Dragging goes from town to town through open country. Dragging the
timeline into the past brings the view back up to the map, which is all that is kept of the past.

Houses follow the land they stand on: its climate and rain, the timber, stone and clay at hand, and
what its people know how to build. Dry river lands have mud brick and flat roofs, wet ones thatch,
reed and stilts, cold woods logs, and the north gets its beams and plaster only in its middle ages.
Peoples who are kin share colours and trim, not houses. The great house of a faith is of its own
region, age and kind of faith as well. A town keeps its looks until its craft changes.

Looking never changes history: where you point the camera cannot decide who lives or dies.
Acting does, and says so (see the next section).

Those you follow, on screen or in the **People** list, are heard of from the map as well as close in:
a marriage, a child, falling ill, a flight or a death. Click the line to go to them. When one dies,
the line and their panel offer to carry on with their children, the eldest first. A household flees
when an army takes its district, or when the chronicle records war, a sacking or destruction there,
your own strikes included: some leave for safer land nearby and live on there. Some leave a bad
sickness or a starving district in the same way.

War takes people one by one, too. When an army moves, men of 17 to 39 near the fighting or near
where it set out from may be called up for a year to three, and some never come home: more of them
from the beaten side, and those who fall do so in the battle they were called to. People near a town
that is stormed may die in the fighting. Their story says so. A world saved before this has no armies
on record, so its earlier wars take nobody.

You can go to war with them. Someone called up leaves their town for the army, and going to them
takes you to its battle, where they stand in the ranks under a gold mark and you see them fall or
come through. Those who come through walk home when the army lets them go. Click any soldier to learn
who it is: a real person of that side, with a family and a life, who fared as that soldier does.
Click a commander for the ruler who led. A ruler who took the field has it in their story, and is
away from the capital while they are gone. Others whose names history keeps (inventors, scholars,
prophets, founders and explorers) are called up like their neighbours and can fall like them, and the
chronicle says so. There are few such people, so it is a rare thing, and one whose life you have
lengthened comes through.

Watch them on the road as well. The first time you go to someone who has left for a war, or has just
come home from one, the map draws back and walks them along the way they would have taken, over land
and by sea, with how far it is and how long it takes on foot, by train or by lorry. Those who march
with the attackers join the army where it set out and follow the line of its arrow. **March with
them**, **Walk home with them** and the buttons beside those lines in their story show the road again.
History waits while they walk; **Skip** goes straight to them, and taking hold of the map calls it
off.

Your fire, meteors, supervolcanoes, earthquakes and floods kill ordinary people too, at about the
odds the history applies to their district: almost everyone in a smitten town, far fewer in an
earthquake. Their story says what took them, and no child is born to them afterwards. A raised sea
does not yet take anyone in particular.

Plague and famine take people too, the history's own and the sickness you send alike. Where a wave
or a failed harvest kills a share of a province, each person there has about that chance of dying of
it, more for the very young and the old, at some time while it lasts. Their story says which
sickness it was, or that it was hunger, and no child is born to them afterwards. Others catch a
sickness, lie ill at home for some weeks and come through it. Good health, if you have blessed them
with it, keeps a sickness off but not hunger. Those whose names history keeps are left to the
history. A world saved before this has no record of its earlier sicknesses and harvests, so they take
nobody.

What can be heard can be seen. Carts are drawn by whatever the place keeps for it (or pushed by
hand) until there are motors, boats are of their age and stay in while the water is frozen, herds
graze by the pens and fields, and the smoke from hearths, kilns, forges and works follows the season
and the hour.

War can be watched. A town an army has just reached plays the fight for it as a story from the
moment you arrive, in a view that draws back far enough to hold the army and what it came for: the army marches up the way it really came, makes camp, bombards, storms, the
walls give way and the defenders give up the town, or the attackers are driven off and withdraw, and
then it grows quiet. The line under the town's name says how far it has got, **Watch again** tells it
from the start, and history need not move for any of it. When years run by, the story keeps up with
them. There are defenders on the walls or behind barricades, volleys of arrows, muskets, shells or
whatever the age fires, houses burning, and people indoors or leaving by the far roads with what they
can carry. Soldiers fall and stay where they fell, more on the beaten side, so the ranks thin. The
size of each army, its camp and its engines follows the numbers on record, and a ruler who was there
in person is to be seen with their own. Soldiers wear their state's colour (the town's own go in
slate where the two colours are alike).

For some years after a conquest the new masters keep patrols and banners in the town, whatever
attacks are beaten off in the meantime. A town of a country at war that is not yet in it has a watch
posted, drill in the square and, where the front is near, columns marching towards it.

Where the armies met on the way, go there: in open country two armies draw up, shoot, charge and one
breaks and runs; on open water fleets of the age (galleys, ships of the line, ironclads or modern
warships) close, burn and sink. A village standing there gives up its fields to the fighting while it
lasts. An army beaten out there never got to the town it was after, which only stands on guard.

A disaster of yours that comes down on a battle stops it: those caught are thrown or fall, and the
rest run. All of this follows the history's record of wars and battles and changes nothing in it.

Sickness and famine can be watched the same way. A town where a plague wave or a failed harvest is
killing plays it as a story from the moment you arrive. A sickness comes with a few shut houses, then
doors are marked and shuttered and the stalls covered; at its worst the sick are helped or carried,
the dead are taken out and a burial ground fills; people leave by the far roads with what they can
carry; and at last it grows quiet, with new graves and emptier streets. In a famine the crops go brown
and thin, the stalls are bare, a queue forms for what is left in the store, the animals grow fewer,
people leave and some are buried. How much of this there is follows the share history says it kills:
a mild one is a few shut doors and drives nobody away, a terrible one empties the town. It looks of
its age, with crosses on the doors, biers and hand carts early on, and once there is germ theory
masks, white tents and taped notices, with ambulances where there are motors. The line under the
town's name says what it is, how bad and how far along, and **Watch again** tells it from the start.
A town that is being fought over shows the fight instead, and a plague you have just sent is shown
arriving first. The figures in these scenes are nobody in particular, and watching them changes
nothing.

A rising can be watched too, when history has overthrown a government, or a people or a colony has
thrown off another's rule, in the last few years. In the town it happened in, a crowd comes out to the
square and marches on the palace or hall, guards stand in the way and then give it up, one flag comes
down and another goes up, and the new ruler proclaims what comes after. A revolution blocks the
streets and burns the old standard; a breakaway sends the old rulers off down the road with what they
can load. It looks and sounds of its age: spears, torches and drums, then barricades and muskets, then
placards, sirens and gas. The one you follow goes with the crowd or sits behind closed shutters, and
thinks of it for days. The news of it has **Watch it there**. Nobody dies in these scenes, because
history killed nobody, and a reform or a vote is not shown as a revolt.

Every town keeps its feasts. Its people have one for their living (the harvest of their first crop,
the young of their herds, or the great gathering of bands that grow nothing) and one for the turn of
the year (the rains in the tropics, midwinter or midsummer or the sowing elsewhere), and its faith
keeps a holy day. The days are the same every year, follow from the world's seed and move by half a
year south of the equator. On them the square is hung with colours, a procession goes through the
streets with music, tables are set out, and the night ends in dancing, a great fire, lamps or, once
there is powder, rockets. The one you follow dresses for it and walks or watches, unless their work
never stops or something in their own family comes first. A newly crowned ruler is celebrated the
same way on the day their capital is first seen. **Next feast** lets the days go by to the next one,
and a person's card names it under *Coming days*. No feast is kept in plague, famine or a rising,
and war leaves room only for a crowning.

### What you hear

Sound starts with your first click or key. `M` or the speaker button turns it off, the slider beside
the button sets how loud, and both are remembered. A hidden tab is silent.

- A town is heard from where its things are on the screen: left on the left, louder towards the
  middle and the closer you are. It has only what it has. Animals are those its people keep, carts
  need the wheel, engines need engines, a burnt town smoulders and a ruin is hollow and quiet.
- Between towns there is wind, birds by day, insects and owls at night, water where there is water,
  and rain, thunder and snow with the weather.
- Following someone, you hear their footsteps (earth, stone, paving, snow, planks) and what they are
  doing. Everything else is muffled as if under water, and comes back when you drag away.
- A town under attack rings its bell or winds its siren, the market falls silent, and each volley is
  heard where and when it is seen. The sound follows the story: marching feet, the crash of walls,
  the cheer or the retreat, and quiet at the end. Battles in the open and at sea are heard the same
  way, down to oars, rams and sinking ships, and a disaster that stops a fight is what you hear
  instead. A front that is only near is a dull thudding (or distant drums) from the side it lies on.
- A sickness is heard as it is seen: coughing behind shut doors, a bell tolling for the dead, the
  spade, the dead cart or a far ambulance, someone weeping, and a market that falls quiet. A famine is
  a dry quiet: a thin wind, a scoop in an empty bin, few animals and no one crying their wares.
- Higher up the town fades into the sound of what lies under the view: sea, surf and rivers, woods,
  birds, rain and the season's wind, a faint stir of villages or the hum of lit country, ships,
  trains and aircraft where there are such, and far drums or guns, a tolling or a dry wind where
  there is war, plague or famine. Over a whole region and out at the globe it grows thinner and
  quieter.
  Night falls there too: an hour later for every fifteen degrees you go east, and always on the map
  of lights after dark.
- Paused, nobody walks or works. While the years race, nobody is followed by ear.
- Each god power has a sound of its own.

All of it is synthesized in `src/sound` with the Web Audio API. It reads the view and changes
nothing in the world.

### The map as it changes

What the history works out is shown on the map of the world while it happens.

- **Growth.** Land just cleared for farming glows for a few seconds and then settles into the
  colour of fields. A new town arrives with a ring of light, and a place that has become a town, a
  city or a metropolis is ringed once. From afar every settlement is a dot sized by its people, so
  the land fills in over the millennia.
- **People on the move.** A line of beads with a few walkers and a cart, or a boat over water, goes
  where settlers went: to land nobody lived on, to land nobody had farmed, over the sea with a
  voyage the chronicle tells of, or from a motherland to its new colony. The history says where
  they arrived; for families the map takes the nearest land of their own people, or the nearest
  older fields, as the place they came from. No more than six such streams show at once.
- **Borders.** On the map of states, land that changes hands is swept over from the side of its new
  owner, or outwards from the capital of a new state, and stays lighter for about three seconds.
  The land and name of a fallen state fade. A state's name is lettered by the size of its land.
- **Colours.** A state, faith or people keeps its colour for life, through every change of rank,
  name or border, so a new colour means a new owner. The one exception: when two in the very same
  colour come to touch, the one that has had it for less time takes another. Two that never touch
  may share one; if both are in the legend, it adds the name of the largest town of each.
- **News.** Each kind of news has its own small picture over its place. Point at one to read it,
  click it for its story. At most six show at once, two of a kind, the weightiest first. They go
  after six to fourteen seconds of running history, and stay while it is paused. One of them the
  chronicle does not have: the largest city there has ever been, which the page works out from the
  worlds it has seen.

Only years you watch go by are shown as change. Drag the timeline, return to the present or skip
ahead, and the map is simply that of the new year. If your system asks for reduced motion, colours
and marks still change, but nothing sweeps, walks or bobs.

### War on the map

Every attack is drawn as it happens: an arrow in the colour of the attacking state from where the
army set out, its column marching along it, defenders facing them, and a mark with smoke where the
fighting is. The way goes over the real ground: round water, away from high and hard country, along
rivers and roads, and by sea where it must cross it, with the soldiers taking ship for that stretch.
A journey of more than about a thousand kilometres also goes by sea where that is the sensible way
for the ships of the age: bronze-age armies march, iron-age ones sail a little more readily, and
from the age of gunpowder a long voyage often beats a long march (never by choice through the
Arctic ice, and not where roads and railways make the march the easier way). A shorter journey that
has open sea to cross is made from port to port too, not by marching to the nearest cape first, from
the iron age on. They look like the age (spears and riders, then muskets and cannon, then tanks and
planes). A war band is two or three small figures under a small mark; the host of an empire is a long
column of large ones.

The two great ship canals are on the map once history has dug them (see "Trade and money"): Suez in
the railway age, and Panama once people also know where fevers come from and have electricity. Each shows as a short cut with its name beside it, from the
whole globe down, and ships pass through it. Before that, a long voyage goes round Africa or South
America. Only those who set out from near an isthmus walk across it and take ship on the far side, as
people did, and a trip ending on the near side of the far sea may land and march. In a
world saved before history dug canals, the map judges by the railways and airlines it can see
(`src/atlas/canal.ts`).

An army that sets out from near a coast on a long journey keeps to the sea as far as the sea goes,
and does not march across the middle of a continent to save distance, unless its own roads and
railways make that easier. One that starts far inland marches.

Where fights crowd together not all of that is drawn at once. From far off some show nothing and
some only their mark, a war not otherwise in sight getting its turn before another fight of one that
is; then come the arrow and whoever leads the way, and last the column, defenders, aircraft and
refugees, as you zoom and there is room for them. An arrow into a crowded place is drawn no longer
than there is room for, and a column fills out as its arrow grows long enough on screen. Fights at
one spot share one mark, the latest one's. While history plays, what is already shown keeps its
place and a newer fight in a crowd waits its turn, so that nothing jumps about between one update
and the next.

The marks tell the fights apart. Rest the pointer on one to read who is fighting where, and click it
to fly down there; history waits while you are there.

- **Crossed swords in a red circle**: the army took the town (or the province).
- **A shield**: the attack was held off. The arrow is broken, ends in a bar, and the army goes home
  along it.
- **A diamond**: the two armies met in open country on the way. With swords the attackers won and
  went on to the town; with a shield they were driven off and never reached it.
- **A blue circle**: a fight at sea, with a ship if the attackers got through and a shield if not.

After a town is taken, people stream out of it on foot and with carts, away from the army and towards
land of their own where there is any, for as long as the battle is news.

Two states at war that share a border and have taken nothing lately have troops drawn up facing each
other along it, so a war you start shows at once. Where they share none, a broken red line joins
their nearest coasts and the fleet of the one that began it stands off the other (over dry land, the
two muster at either end of the line). Coasts that a ship can sail between are preferred, so that
the line does not set out from a closed sea such as the Black Sea or the Caspian, and since the
countries in between are other people's, a long one goes round them by sea. Border troops too make
way from afar for a fight or for another border's troops. They stay where they stand for as long as
the border runs there.

A battle is news for three years, and at speed its mark lingers a few seconds so that it can be
seen. From far off one mark stands for a crowd of them. All of it fades away as the houses come into
view, and none of it changes history (`src/atlas/war.ts`; the ways are found in `route.ts`, a few
milliseconds in each frame; until a way is known a short arrow goes straight and a long one waits).

### The wars in a list

The **Wars** button (key `W`) opens an account of every war being fought and of those over within
the last 150 years, those that are over taking a line each until you open them. A war shows its two
sides in their map colours, when it began, how long it has run and the place it began over; for each
side the provinces it has taken, the attacks it has beaten off, its soldiers lost and its civilians
killed; and who has the upper hand, or won. That is judged by provinces taken; where those are level,
by who lost fewer people, then by who beat off more attacks. Civilians are those history killed in
the land taken; soldiers are counted from the armies on record, a fifth of the side that came through
a battle and rather more than a third of the side that was beaten (no battle takes more than a
twentieth of a state's people). Both come off the world's population, the soldiers from every
province of the state that sent them. The wars of one great war stand together under
its name. A war's battles are listed newest first, with who attacked where, whether it was taken,
whether the armies met on the way and how many they were: click one to go to the town, or **Field
fight** or **Sea fight** to go where they met. Click a side for its card; the enemies on a state's
card lead back to the war. Looking back, only the wars then being fought are shown, with their
latest battles. A war already being fought when an older saved world last stopped has its two sides
and nothing more (`src/app/wars.ts`).

### Someone to follow

A new world offers a few peoples to follow, each with a line about where and how they live. Take
one, let chance pick, or choose **Nobody**: the offer also leaves by itself. Later, **Follow**
stands on the card of every people, state and town, and the search finds peoples by name. One is
followed at a time.

A strip then stays in view. It says how many they are, their place in the world and which way both
are going, who leads them, whom they fight and who is ahead; click the name to go there. Under it
comes their news: a war on them, an alliance sworn or broken, a town lost, a new ruler, a plague, an
invention that reaches them, a rival passed. What matters most is told first, small things only when
it has been quiet, and nothing before the last piece could be read, so it keeps the same pace at any
speed. News told there is not told again by the world's own line.

When a state falls, the strip says how and offers who carries it on: the state that took it, those
that rose from it, or its people under new masters. When a state breaks apart and lives on smaller,
the offer leaves by itself and you stay with it. A people that is absorbed passes on in the same
way, and a ruined town is still followed, as people may come back to it. **Their story** shows all
of it: people and rank over time with the turning points marked (click one for its story), who
became whom, and their height. Years before you began to follow are filled in from the pictures kept
of the past, so they are coarser.

When a war that could go either way breaks out, you are asked once who will win. Let it go by and
you are asked less often. The answer comes when the war is over, and the count is kept in their
story.

Following only looks: it changes nothing in the history. Whom you follow, their course and your
guesses are saved with the world and pass on to a branch, cut back to the year it begins in. Looking
back, the strip shows them as they were then (`src/app/rooting.ts`; what is told is decided in
`src/app/tidings.ts`).

Sit back goes well with it: the app's camera puts what happens to them before other news, the strip
stays in view, and no guesses are asked.

### Why things happen

A state's card says who rules and what they are like, how steady the state is, which way it is
heading, what is pulling it down or holding it up, and the shocks of its last years. A war says why
it began, how worn out each side is and how it ended. A fallen state's card says how it fell and
what was weighing on it, and a place names its sicknesses and famines and their toll. These are the
causes history itself used or wrote down as things happened (`src/history/polity.ts`,
`src/app/affairs.ts`); none is worked out afterwards, so a world saved before they were kept says
less about its past.

### Friends, rivals and camps

States swear alliances, send tribute and fall into rivalries, each for reasons that can be read:
a shared border, language or faith, how they are governed, marriages between ruling houses, an
enemy or a feared neighbour in common, old wars and broken promises. Allies and protectors are
called when a friend is attacked, and some fail it. Two great industrial powers at war drag their
friends in on both sides. Powers that hold the bomb do not fight each other: their quarrel is a
cold war, fought through others. Great wars end in a congress, and an age with fast news founds a
body of nations that makes war between its members less likely, until a great war breaks it.

A state's card lists its allies, rivals and tribute with the reasons and the year. The **Wars**
sheet shows the two sides of a great war, for whom a smaller war is fought, and the cold wars of
the day. On the political map the **Camps** switch in the legend colours every state by the camp it
is in (`src/history/diplomacy.ts`, `coalitions.ts`).

### Trade and money

Twenty four goods that mattered are traded, from salt and obsidian to machines and chips. Each is
found or grown where it really was: tin in Cornwall and Malaya, amber on the Baltic, nutmeg in the
Moluccas, silver at Potosi. A good needs the art to get it and an age that wants it. Crops and crafts
such as silk, sugar, tea and porcelain are carried in time to other lands that suit them.

Every few years history works out who can have what from where, and at what price. Goods take the
cheapest way along the roads, rivers and sea lanes there are, and cost more the longer and harder it
is: a border, a war and bad money all add to it. What carriers and market towns earn on the way makes
those places richer and larger. People who grow rich buy only so much more pepper or silk, and part of what
is left over goes on machines. No route is written in. When a mine gives out, a way is shut or a
crop is planted nearer to home, trade moves.

Ten straits and canals matter to it, from the Danish straits to Malacca. Whoever holds the shore can
take a toll, and shuts the strait to enemies in a war. Trade then goes round or stops. States that
live by a strait fall out with whoever holds it. One with harbours and ships may go to war over it from
far off and land on its shore. The card of the war says so.

Money comes in stages:

- **Barter:** goods are swapped for goods.
- **Weighed metal:** silver, copper and gold go by weight.
- **Coins:** a state with towns and metal stamps its own, or uses those of its neighbours.
- **Bills:** banks in different cities honour each other's paper.
- **Paper:** notes are worth what people believe, so a state can print too many.
- **Electronic:** most money is a number in a machine.

Each stage makes trade cheaper. A ruler worn down by war waters the coin or prints notes, and prices
rise until people are used to them. New silver makes everything dearer, and mines that give out make
coin scarce. Where there are banks, credit builds up and breaks, and a crash runs along the lines of
trade to the states that trade most with the first to fall. Bad money weighs on how steady a state is.

To see it, choose **Trade** among the map layers (key `8`). Lines are as wide as what they carry is
worth, in the colour of what is worth most on them, and the dashes run the way it goes. Pick one good
in the legend to see it alone, with rings where most of it comes from. Rest the pointer on a lane or
a strait to read what passes. The card of a state or a town lists what it sells and buys, from how far
off, what it lives by and what money it uses, and a good on a card leads to its map. Down in the
streets the same goods lie on the stalls, the quays and the carts, and coins are heard only where
there are coins.

The table of goods, with where the places were taken from, is in `src/history/goods.ts`. The rest is in
`trade.ts`, `straits.ts` and `money.ts` beside it.

## God powers

The **Powers** button (key `G`) opens a bar above the timeline with three families of acts,
each in a colour of its own.

A harm done while a town is on screen close up is seen to happen there: the town stands until the
blow lands and then turns, piece by piece, into what history says it now is. It is only a show. It
is gone if you zoom out, rewind or undo, and a power used from higher up has none.

- **Wrath** (coral): a meteor (a city, a country, or an extinction), a supervolcano, a plague
  (you pick patient zero and how bad it is), an earthquake, a deluge, raising or lowering the
  sea, and fire from the sky on one city. Whoever history remembers in a smitten city, or at the
  heart of a meteor or a supervolcano, dies in the fire, and so does a ruler who held court there.
  Their states take new rulers, and the chronicle says who died.
  A burnt town looks and is called burnt (or bombed) close up until it has grown back to a
  quarter of the people it burnt with.
- **Gifts** (green): teach a people an invention, or hand back an art the world has lost. The
  gift brings the arts under it that the place lacks, at most five in all, and then spreads as
  any art does. A first printing from your hand does not bring its age at once: the new states of
  that age rise over the following generations, slowly at first. Or send someone great, born
  grown where you click: a genius (the place and its
  neighbours think of what they are ready for far sooner), a conqueror (who takes the state,
  makes it stronger in war and marches), or a prophet (who founds or spreads a faith from
  there). They are real people of the world, and the chronicle says at their death what they
  left.
- **Meddling** (blue): start a war between two states, force a truce, break up an empire of
  four provinces or more, or merge two states that touch. A state is whoever owns the land you
  click; a war and a merge take two clicks.

Choose one, click where it falls (on the flat map or the planet; Esc cancels), read what it
will do and who or what it concerns, and press Do it. The spot stays marked, with the card to one
side of it. The engine says why when it will not.
The pace stays as it was. Powers work at any zoom, down among the houses too. Acts are off while
the timeline is dragged into the past.

The golden rule changes with this. It used to be that watching never changes history. Now
**the same seed, the same mode and the same acts at the same steps always give the same
history.** Looking still changes nothing. Every act is kept in the world's state (`s.acts`), is
saved with it, and is written in the chronicle as something you did, followed by what it
caused. `replayActs` in `src/history/engine.ts` applies a list of acts to a fresh world and
gives the same hash as the one that lived through them; a world with no acts hashes exactly as
before. Acts use only keyed rolls (the act's number is in the salt), never `Math.random` or the
clock, and run between steps.

In **Like real history** a world you have acted on is still steered: people and inventions go on
at the real pace wherever your act did not reach, while states, wars and names go their own way.
The harm stays done. What the act kills, at once or in the years it goes on killing (40 at most,
for a sickness, a dim sky or poisoned or drowned ground), comes off the number of people the world
is steered towards, so large families elsewhere do not make it good; a world that has lost much of
its humanity also thinks up new things more slowly. Winters, poisoned ground, dark ages and
forgotten arts work as they do in the other kind of world, but nothing else of that kind (its
turning points, its slow forgetting) happens to a steered world. The pace keeper has let go of
everything at today in any case. Worlds saved by an older version were freed from the calendar by
their first act; they go on that way, and their header reads "Like real history, until you stepped
in". A meteor can never leave fewer than one person in a hundred alive, however many are stacked.
Winters from several acts take the strongest, not the sum. In **Anything can happen** nothing is
steered, before an act or after.
A branch of a world with acts (see rewind and branch) does the acts that came before its moment at
the steps they were done at, and none after it; an act at the very step of the branch moment is
not done, since that step is what the branch is made from. A checkpoint is taken just before every
act, so the world as it was before you did it is always cheap to go back to, and the Today card
offers "Undo: branch from just before it". The engine of the powers is `src/history/gods.ts`, with
the rules of gifts and meddling in `gifts.ts` and `meddling.ts` beside it; the numbers each power uses, which the
page quotes before you agree, are in `src/shared/acts.ts`.

### Fate

The panel of the person you follow has a **Fate** action: bless them with a long life
(death comes about 25 years later), many children (three more than their household would have
had, born in the years after) or good health (no more spells of illness), or curse them with an
early death (within about four and a half years, when the dice say), no children (none born from
then on) or a sickly life (ill in more than half the years). It asks first, then it is an act like
any other: saved, replayed, pinned on the timeline in violet and written in the chronicle ("You
blessed Ada of Memphis with a long life."). What the person has already lived stays; only what
follows changes. A person carries at most one blessing and one curse: a later one of a side takes
the place of the earlier, and the same one twice is refused. An ordinary life is derived from the
person's identity and the world's acts (`Families.use` in `src/street/lives.ts`), so a world
branched from before the act has the original life, and the people you follow there are set
right as it opens (`alignRegister`). Fates are listed with the other acts, in violet, and can be
undone the same way. For a notable (a ruler, an inventor, a prophet) a long life or an early death
goes through the engine and changes history.

