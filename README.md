<p align="center">
  <img src="public/favicon.svg" width="96" height="96" alt="">
</p>

<h1 align="center">civ-sim: Hearth</h1>

<p align="center">
  The real Earth from 10,000 BCE to today and beyond, with a history that never happened.<br>
  Watch it unfold, follow anyone through their day, or play god.
</p>

<p align="center"><em>Made by Claude Sonnet 5.6 / Next.</em></p>

<p align="center">
  <img src="docs/images/history.webp" width="100%" alt="Time-lapse of one world from 9,500 BCE to 2020: states spread across empty continents until they cover the Earth">
</p>

It starts with a few million foragers: no farms, no towns, no states. Farming, cities, borders,
roads, sea lanes, railways, flights and night lights then appear on their own.

The land, climate, rivers and the places where wild crops, animals and ores are found are the real
ones. Peoples, states, cities, faiths, wars and inventors are simulated, so every seed gives a
different world, and the same seed always gives the same one.

## Run it

```sh
bun install
bun run dev        # http://localhost:5317
```

You need [Bun](https://bun.sh) and a browser with WebGL2. `bun run build` writes a static copy to
`dist/`. Worlds save themselves in the browser; the start screen can save one to a file, or copy a link
that gives someone else the same history.

## Zoom all the way in

Keep zooming into a peopled place and little houses and people appear on the map itself, growing as
you come closer. Drag from town to town across the country. Click anyone and follow them through the
day: sleep, meals, the walk or the train to work, the market, the evening at home. Where there are
wheels and no motors yet, carts roll through the streets; boats work the rivers and the coast, herds
wander, and chimneys smoke harder on a cold morning.

Stay with them for years. Wherever you are, Hearth tells you when someone you follow marries, has a
child, flees a war or a disaster, or dies, and then you can carry on with their child. Called up,
they march off with their army: walk the road with them, find them in the ranks, and see whether they
come home.

<table>
  <tr>
    <td width="50%"><img src="docs/images/street-medieval.webp" alt="Domed houses and market stalls, following a potter at work"></td>
    <td width="50%"><img src="docs/images/street-modern.webp" alt="A crowded modern city with trains and towers, following a nurse walking from the station"></td>
  </tr>
  <tr>
    <td align="center">A potter at work, 1200</td>
    <td align="center">A nurse walking from the station, 2020</td>
  </tr>
</table>

## Listen

Down among the houses you hear the town that is there: voices where people are out, the market, the
forge, the animals it keeps, carts or cars as its age allows, birds by day and owls by night, rain
and the sea. Follow someone and you hear their steps and their work, while the rest sinks away as if
under water. Every sound is made in the browser as it is needed, with no recordings.

## Or all the way out

Zoom out past the whole world and the map curls into a planet.

<p align="center">
  <img src="docs/images/planet.webp" width="85%" alt="The planet at night, with city lights across India and China">
</p>

## Play god

Drop a meteor, open a supervolcano, loose a plague, shake the ground or raise the sea. Hand a people
the printing press, send them a genius or a prophet, start a war or break an empire apart. Bless or
curse the very person you are following. Do your worst while close enough to see the houses and it
happens in front of you: fire falls, roofs burn and come down, water creeps up the streets and people
run.

<img src="docs/images/meteor.webp" alt="A meteor aimed at a country, with a card telling what it will do before you agree">

## Rewind, branch, compare

Drag the timeline back, press **Branch from here** and change what happens. Then compare your world
with the one it came from.

<p align="center">
  <img src="docs/images/compare.webp" width="75%" alt="A branch compared with its original: what the meteor cost in people, states and income">
</p>

## Past today

History halts once at today. Let it run on for machines, fusion, rising seas, new plagues and people
on the Moon and Mars, and go and see them: zoom out to the planet, travel there, and come down on a
settlement among its habitats, rovers and people at work. Or begin an **Anything can happen** world with no steering towards the real
calendar at all, where some peoples are still riding horses in 2026.

## Controls

| Action | How |
| --- | --- |
| Pause, watch, fast, flat out | The buttons by the date, or `Space`, `,` and `.` |
| Sit back and let the app show you | **Sit back** under the date, or `B`; any key or drag gives you the map again |
| Move and zoom the map | Drag, scroll, arrows, `+`, `-`, `0` for the whole world |
| See the planet | Zoom out past the whole world; drag to spin it, zoom in to unroll the map again |
| Visit the Moon or Mars | The buttons over the planet, or the Moon and Mars counts under the date; `Esc` comes back |
| Change what the map shows | `1` to `7`: natural, political, population, faith, culture, wealth, night |
| See houses and people | Keep zooming into a peopled place; zoom out to leave them |
| Follow someone | Click them, "Follow someone here" on a place, or `F` for anyone on Earth |
| Read the history | `C` chronicle, `S` statistics, `P` people you follow |
| Use your powers | `G` |
| Sound on or off, and how loud | The speaker button (its slider on hover), or `M` |
| Look back in time | Drag the timeline, or `[` and `]`; `End` returns to the present |

At watching speed history takes about forty minutes, quick through the quiet centuries and slow when
something happens; flat out it takes a few.

## More

The [guide](docs/GUIDE.md) covers the two kinds of history, rewind and branch, every god power and
how the simulation holds billions of people. The plan this was built from is in
[docs/PLAN.md](docs/PLAN.md).

## What it is not

It is a model, not the past and not a forecast (the future part least of all). Soil, wild plants,
animals and ore fields are hand drawn approximations. Ordinary people's choices do not steer events;
numbers and notable individuals do. `bun run scorecard` shows how close a set of histories comes to
real figures.

## For working on it

```sh
bun test                      # engine, map, street and interface
bun run scorecard             # whole histories checked against the real past
bun scripts/history-checkpoints.ts   # size of checkpoints and time to branch, for a whole run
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
| `src/sound` | What is heard, and the synthesis of every sound |
| `src/shared` | The grid, dates, names and the contract between the parts |

## Data

Built from [Natural Earth](https://www.naturalearthdata.com/) (public domain), NOAA NCEI
[ETOPO1](https://www.ncei.noaa.gov/products/etopo-global-relief-model) (public domain) and the
Koeppen-Geiger maps of Beck et al., 2023
([data](https://doi.org/10.6084/m9.figshare.21789074), CC BY 4.0). Details and changes are in
[public/data/ATTRIBUTION.md](public/data/ATTRIBUTION.md).
