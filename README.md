<img src="assets/icon.svg" width="64" height="64" alt="">

# civ-sim: Hearth

The real Earth, from 10,000 BCE to today and on into the future, with a history that never happened. A few million
foragers, no farms, no towns, no states. Watch farming, cities, borders, roads, sea lanes,
railways, flights and night lights appear, then zoom into any place, click anyone and follow
them through their day.

The land, climate, rivers and the places where wild crops, animals and ores are found follow
the real world. Peoples, states, cities, faiths, wars and inventors are simulated, so every
seed gives a different world, and the same seed always gives the same one.

## Run it

```sh
bun install
bun run dev        # http://localhost:5317
```

`bun run build` writes a static copy to `dist/`. Worlds save themselves in the browser.

## What you can do

| Action | How |
| --- | --- |
| Pause, watch, fast, flat out | The buttons by the date, or `Space`, `,` and `.` |
| Move and zoom the map | Drag, scroll, arrows, `+`, `-`, `0` for the whole world |
| See the planet | Zoom out past the whole world; drag to spin it, zoom in to unroll the map again |
| Change what the map shows | `1` to `7`: natural, political, population, faith, culture, wealth, night |
| Go down to a street | Keep zooming into a peopled place, or "Follow someone here" |
| Follow anyone on Earth | `F` |
| Read the history | `C` chronicle, `S` statistics, `P` people you follow |
| Look back in time | Drag the timeline, or `[` and `]`; `End` returns to the present |

At watching speed history takes about forty minutes; flat out it takes a few.

## After today

History halts once at today. "Let history run on", or any speed button, carries it on for as long
as you like. Machines, new medicine, rockets, fusion and the rest are invented and spread; births
fall and then recover; the climate warms and the sea rises, so coastal cities build walls, float,
move inland or are lost; states join, split and fight; there are plagues, rare disasters, and
people on the Moon and Mars. Watching speed is two years a second there. History up to today is
the same as before, and the future has been run to the year 2500.

## Two kinds of history

A new world is begun as one of two. **Like real history** is steered towards the real calendar:
people and inventions keep close to the real dates, and everything above is as described.
**Anything can happen** (the preselected one) has no steering. Births and invention follow only
what the world knows: medicine, engines and cheap bread fill and empty cradles, and the real
dates mean nothing. Knowledge can be lost when states collapse, in sacks, great plagues and long
wars, giving dark ages, and be found again later. A few times a world may take a turn that is
told as a turning point: a winter that lasts a generation, a great dying, an empire that stops the
clock, closed books, an age of wonders, engines centuries early, atomic war, a hothouse, machines
that take charge or go to war, a sky nobody can get through. The catch is that these worlds do not
match real dates, and some will still be riding horses in 2026. The header names each age from what
the world has, not from its date, and the map and streets follow. The choice is saved with the
world (old saves are like real history) and can be set in the address as `?seed=hearth&mode=wild`
or `mode=real`. `bun scripts/history-spread.ts` runs twenty seeds side by side and prints how far
apart they end up.

## How it holds billions

- **The field** counts people, land use, culture, faith, knowledge and states across a grid of
  quarter degree cells. It is the only authority on totals, and it runs in a web worker.
- **The register** keeps every person you have looked at closely, their family, and the few
  people history itself remembers.
- **The street** gives the people around you a day minute by minute: sleep, meals, the walk or
  the train to work, the market, the evening at home.

Looking never changes history: where you point the camera cannot decide who lives or dies.
Acting does, and says so (see the next section).

## God powers

The **Powers** button (key `G`) opens a bar above the timeline with seven acts: a meteor (a
city, a country, or an extinction), a supervolcano, a plague (you pick patient zero and how bad
it is), an earthquake, a deluge, raising or lowering the sea, and fire from the sky on one city.
Choose one, click where it falls (on the flat map or the planet; Esc cancels), read what it
will do and who is in reach, and press Do it. The pace stays as it was. Acts are off while the
timeline is dragged into the past and while a street is open.

The golden rule changes with this. It used to be that watching never changes history. Now
**the same seed, the same mode and the same acts at the same steps always give the same
history.** Looking still changes nothing. Every act is kept in the world's state (`s.acts`), is
saved with it, and is written in the chronicle as something you did, followed by what it
caused. `replayActs` in `src/history/engine.ts` applies a list of acts to a fresh world and
gives the same hash as the one that lived through them; a world with no acts hashes exactly as
before. Acts use only keyed rolls (the act's number is in the salt), never `Math.random` or the
clock, and run between steps.

In **Like real history** the first act ends the steering: the world becomes one of the other
kind, from that moment, with a neutral temper so that the switch is smooth. The header then
reads "Like real history, until you stepped in" and the Today card says when. A meteor can never
leave fewer than one person in a hundred alive, however many are stacked. Winters from several
acts take the strongest, not the sum. In **Anything can happen** nothing needs switching.
The engine of the powers is `src/history/gods.ts`; the numbers each power uses, which the
page quotes before you agree, are in `src/shared/acts.ts`.

### Fate

In a street, the panel of the person you follow has a **Fate** action: bless them with a long life
(death comes about 25 years later), many children (three more than their household would have
had, born in the years after) or good health (no more spells of illness), or curse them with an
early death (within about four and a half years, when the dice say), no children (none born from
then on) or a sickly life (ill in more than half the years). It asks first, then it is an act like
any other: saved, replayed, pinned on the timeline in violet and written in the chronicle ("You
blessed Ada of Memphis with a long life."). What the person has already lived stays; only what
follows changes. A person carries at most one blessing and one curse: a later one of a side takes
the place of the earlier, and the same one twice is refused. An ordinary life is derived from the
person's identity and the world's acts (`Families.use` in `src/street/lives.ts`), so a world
branched from before the act has the original life. For a notable (a ruler, an inventor, a
prophet) a long life or an early death goes through the engine and changes history.

## What it is not

It is a model, not the past and not a forecast (the future part least of all). Soil, wild plants, animals and ore fields are
hand drawn approximations. Ordinary people's choices do not steer events; numbers and notable
individuals do. `bun run scorecard` shows how close a set of histories comes to real figures.

## For working on it

```sh
bun test                      # engine, map, street and interface
bun run scorecard             # whole histories checked against the real past
bun scripts/browser.ts <scenario.ts> <folder>   # screenshots in a muted headless Chrome
bun scripts/earth/bake.ts <raw files folder>    # rebuild the Earth data
```

| Folder | Holds |
| --- | --- |
| `src/earth` | Loading the baked Earth |
| `src/history` | The history engine and its worker |
| `src/atlas` | The WebGL2 world map and planet |
| `src/app` | The interface around the map, saving and the timeline |
| `src/street` | Streets, households and followed lives |
| `src/shared` | The grid, dates, names and the contract between the parts |

The plan this was built from is in [docs/PLAN.md](docs/PLAN.md).

## Data

Built from [Natural Earth](https://www.naturalearthdata.com/) (public domain), NOAA NCEI
[ETOPO1](https://www.ncei.noaa.gov/products/etopo-global-relief-model) (public domain) and the
Koeppen-Geiger maps of Beck et al., 2023
([data](https://doi.org/10.6084/m9.figshare.21789074), CC BY 4.0). Details and changes are in
[public/data/ATTRIBUTION.md](public/data/ATTRIBUTION.md).
