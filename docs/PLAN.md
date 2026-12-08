# Hearth 2: the real Earth, from 10,000 BCE to today

Merged from six independent plans (three Claude Fable 5.2, three GPT 6.2 Astra), 8 December 2026.
Everything here is locked except the one item under "Your call".

## The promise

A map of the real Earth with foragers on every inhabited continent in 10,000 BCE. Run history and
watch farms, cities, borders, roads, railways, shipping lanes, flight routes and night lights appear
until the calendar reaches today. At any moment, zoom into any place, click anyone and follow them
through their day. Leave, come back years later and find the same person, their children or their
grave.

## Your call: whose history?

| | Alternate history (default) | Our history |
| --- | --- | --- |
| Land, climate, rivers, crops, ores | Real | Real |
| Countries, cities, faiths, wars | Simulated and invented | The real ones, on their dates |
| What you see in 2026 | A modern world of about 200 states that is not ours. No Rome, London or World War II. Industry might start in China. | A world you recognise by name |
| Do individuals shape events? | Yes, the notable ones | No. Everyone lives inside a fixed record |
| Extra risk | History may miss the real pace | Needs a historical borders dataset with a usable licence, not yet found |

Five of the six planners chose alternate history, because scripted events and free individuals work
against each other. The rest of this plan assumes it. Choosing "our history" changes Phases 2 to 4.

## Locked decisions

| Topic | Decision |
| --- | --- |
| Map | Real Earth, flat and wrapping so the whole world is visible at once. Cells of 0.25 degrees (about 250,000 on land, roughly 28 km wide). Close-up ground is generated when you look. Rivers, seas and mountains keep their real names. |
| Dates | 10,000 BCE to today, real calendar, no year zero. It pauses at "Today". Running further is allowed but not checked against anything. |
| Waiting time | About 40 minutes at watching speed, about 15 flat out. Recent centuries get more screen time. |
| Billions of people | Three levels, described below. |
| Golden rule | Watching never changes history. |
| Pace keeper | One global multiplier (0.5 to 2) on invention and births, keeping the calendar near reality. No per-region adjustments and no scripted winners. |
| Keep | TypeScript, Bun, Vite, Preact; how a person lives their day (needs, tasks, relations, memories, thoughts); sprites; person panel; chronicle; tests. |
| Rewrite | World generation, fast forward, settlement growth, society, discovery, saving, map drawing. |
| Runtime | Stays in the browser. Simulation in Web Workers over shared typed arrays, drawing in WebGL2, saves written off the main thread. No WASM, no GPU computing, no game engine. |
| Old saves | Will not load. The current version stays in git. |

## How billions work

**The one real trade-off.** Today every person's work and ideas add up to the world's progress.
With billions that cannot hold: history is driven by the counts and by notable individuals.
Ordinary people still live real, followable days, but their individual choices no longer move the
world.

| Level | Holds | Size | Time step |
| --- | --- | --- | --- |
| Field | Counts per cell: people by age and sex, land use, culture, faith, known techniques, state, roads and power. The only authority on totals. | Every person on Earth | 5 years early, then yearly, quarterly after 1800 |
| Register | Real individuals who persist: anyone you have looked at closely enough to matter, their families and descendants, and notables | Up to 300,000 | Yearly |
| Stage | Real individuals around the camera, minute by minute, running today's engine | Up to 5,000 | 1 minute |

Rules that make a followed person real:

1. The Field never reads the Stage. Where you look cannot change who lives or dies.
2. The one exception is notables (rulers, inventors, prophets, founders). They always exist, and
   their traits do affect events.
3. The first look at a place creates its households from the cell's counts, with two generations of
   ancestors.
4. Nothing created is ever generated again. Followed people stay in the Register. Others are stored
   compactly and brought forward when you return.
5. Every chance event is keyed to the person and date, so a fate does not depend on being watched.
6. When someone dies their record stays and you are offered a child, so one family can carry you
   across 12,000 years.

## Architecture

| Module | Job |
| --- | --- |
| `earth/` | Build script that bakes open data into the grid (height, climate, rivers, soil, wild crops and animals, ores, disease belts). Under 40 MB. |
| `field/` | Cell arrays, split across workers. |
| `polity/` | States, settlements, faiths, armies, and a transport network (porter, cart, river, sail, steam, rail, road, container, air) carrying people, goods, ideas and disease. |
| `register/` | Permanent individuals in packed columns. |
| `stage/` | Today's person engine over generated local ground. |
| `scene/`, `gl/` | Turns state into draw lists without a browser (so it can be tested), then draws them. Existing sprites become a texture atlas. |
| `store/` | Changed blocks saved by a worker, plus one checkpoint per era. |

Determinism: chance comes from hashes, not a shared random stream; cell updates are double buffered
so the thread count cannot matter; own `exp`, `log` and `pow`; world hashes compared at fixed years.

Shared memory needs two response headers in the Vite config, so the dev server is restarted once.

### Budgets (targets, to be proven)

| | Target |
| --- | --- |
| Frame rate | 60 per second at every zoom |
| One world year at 8 billion people | Under 40 ms on workers |
| Whole history in the browser, flat out | 15 minutes |
| Clicking to following someone | Under 1 second |
| Memory | Under 1.5 GB |
| Save | Under 60 MB, no stutter over 5 ms |

## What appears on screen

| Period | What gets simulated | What you see |
| --- | --- | --- |
| 10,000 to 4000 BCE | Migration, farming invented only where wild crops grow, villages | Fields creep out of a few valleys; camps become villages |
| 4000 BCE to 1 CE | Cities, writing, metals, states limited by travel time, war, money, organised faiths | Borders, walls, roads, sails on inland seas; empires swell and break |
| 1 to 1500 | Collapse and recovery, long trade routes, pandemics that travel along them, paper and printing | Plague waves, abandoned towns, caravans, shifting borders |
| 1500 to 1800 | Ocean crossing, crops and diseases exchanged between hemispheres, colonies, slavery and forced labour, science | Sea lanes across every ocean, colonies along coasts, populations crash and recover |
| 1800 to 1914 | Coal, factories, rail, steam, telegraph, falling child deaths | Rail webs, smoke, cities spilling outward, mass migration, first night glow |
| 1914 to 1950 | Industrial war, revolutions, fertiliser, antibiotics, radio, nuclear arms | Fronts moving, ruined cities, new states, spreading lights |
| 1950 to 2026 | Independence, cars, flight, containers, computing, internet, phones, AI, falling births, warming | Megacities, motorways, flight arcs, a lit night side |

War, slavery and epidemics are modelled as institutions and numbers and shown soberly.

### Watching it

- Four zoom levels in one continuous motion: world, region, city, street.
- Map layers: natural, political, population, faith, culture, wealth, night.
- A timeline from 10,000 BCE to today with pins for firsts, empires, plagues, wars and inventions.
  Clicking one flies you there. Dragging back replays the map (viewing only).
- "Follow someone here", "Follow anyone on Earth", and following a family line.
- A followed day must read like its time: a potter by a river in 3000 BCE, a porter in a port in
  1500, a nurse catching a train in 2026.

## Realism scorecard

Run across 20 seeds; the median must land in the band.

| Check | Reality | Pass |
| --- | --- | --- |
| World population, 1 CE | about 230 million | 150 to 330 million |
| 1500 | about 480 million | 350 to 600 million |
| 1800 | about 1 billion | 0.8 to 1.2 billion |
| 1900 | 1.65 billion | 1.4 to 1.9 billion |
| 2026 | about 8.2 billion | 7 to 9.5 billion |
| Independent origins of farming | about 8 | at least 4 |
| Largest state, 1 CE | 5 to 6.5 million km2 | 3 to 8 million |
| States in 2026 | about 195 | 120 to 300 |
| Urban share, 1800 / 2026 | 7% / 58% | 4 to 12% / 48 to 68% |
| Life expectancy, 1800 / 1950 / 2023 | 29 / 46 / 73 | 24 to 35 / 40 to 52 / 66 to 78 |
| Internet users, 2026 | about 68% | 55 to 80% |
| Warming, 2026 | 1.3 to 1.5 C | 1.0 to 1.7 C |

The reference figures are the planners' and get checked against the datasets before they are used.

## Data

Only public domain, CC0 and CC BY data ship, with an attribution file.

| Data | Use |
| --- | --- |
| Natural Earth | Coasts, rivers, lakes (public domain) |
| NOAA ETOPO 2022 | Height and sea depth |
| CHELSA 2.1 | Heat and rain |
| SoilGrids | Soil |
| USGS | Minerals, coal, oil |
| HYDE 3.3, Maddison, UN World Population Prospects | Checking results only |

Not every licence has been verified yet. Phase 0 confirms each one before anything is bundled.

## Phases

Each phase from 1 onward ends in something worth watching, so you can stop after any of them.
The whole plan is roughly 30,000 lines of new or ported code (today's app is about 14,000).

### Phase 0: three tests that can kill the plan (throwaway code)

Nothing else is built until all three pass.

| Test | Passes when | If it fails |
| --- | --- | --- |
| History kernel | Counts, farming, ideas and states on the real grid run from 10,000 BCE to 2026 in under 10 minutes and land in the population bands with one global set of numbers | Steer regional populations toward the historical record, and tell you that history is now partly guided |
| Watching changes nothing | Same seed with different camera paths gives the same world hash; a followed family survives 20 departures, returns and a move, with population counts exact | Redesign the three levels before going on |
| Zoom | World to street on fake data with 30,000 sprites holds 60 frames per second | Fewer sprites and coarser far views |

### Phases 1 to 5

| Phase | You can watch | Done when (checked without a browser) | Rough size |
| --- | --- | --- | --- |
| 1. Earth and first farmers, to 3000 BCE | Zoom from the planet to a person; follow anyone anywhere; fields spreading | Farming arises independently in 4+ regions; a world year takes under 40 ms; a followed person's line survives 500 years | 8,000 lines |
| 2. Cities and empires, to 1500 | States, borders, war, roads, faiths, plagues, collapse, timeline | Population bands for 1 CE and 1500; at least 3 empires over 1 million km2 rise and fall; a cut trade route causes shortages | 7,000 lines |
| 3. One ocean and industry, to 1914 | Ocean ships, colonies, printing, science, steam, rail | 1800 and 1900 bands; steam appears between 1650 and 1850; no coal means no mill output | 6,000 lines |
| 4. Our century, to today | Great wars, new states, cars, flights, grids, internet, night lights | Every scorecard row passes | 6,000 lines |
| 5. Finish | Saves, timeline replay, guided tour, "Today" screen | Full run in 15 minutes; save under 60 MB; same seed gives the same world | 3,000 lines |

## Other risks

- Every run turns out the same, or runs are chaos: report the spread across seeds.
- A nuclear war can end a run before today: allowed, rare, and counted.
- The Stage and the Field can disagree (a watched village starves while the numbers say it thrives):
  the Field wins and local stores are corrected. Tested in Phase 1.

## Not doing

Real private people, real street plans, real countries or events (under alternate history), player
control, multiplayer, 3D, phone layouts, forecasts beyond 2026, and simulating 8 billion people
minute by minute.
