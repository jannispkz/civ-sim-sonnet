<img src="assets/icon.svg" width="64" height="64" alt="">

# civ-sim: Hearth

A civilisation you can watch one person at a time. A few hundred foragers wake up on a
generated continent; every one of them has a body, genes, a temperament, a family, skills,
memories and a day of their own. Nobody steers them. Click anyone and follow them, or let
the years run and see what their descendants build.

## Run it

```sh
bun install
bun run dev        # http://localhost:5317
```

`bun run build` writes a static copy to `dist/`. The world saves itself in the browser.

## What you can do

| Action | How |
| --- | --- |
| Follow someone through their day | Click a person, or press `R` for a stranger |
| Move and zoom | Drag, scroll, `W` `A` `S` `D` |
| Change the speed of time | `Space` to pause, `1` to `8` |
| Read the history | Chronicle, Peoples, Knowledge and World on the left |
| Start over | New world (seed, size, pace of invention) |

At the slower speeds the world runs minute by minute. From one day a second upward it
fast forwards: work, birth, death and discovery carry on, but nobody walks around.

## What is modelled

- Hunger, thirst, sleep, warmth, company, sickness, injury and age, per person.
- Births, deaths and inheritance, with human mortality and fertility curves.
- Foraging, hunting, fishing, farming, herding, crafts, building, trade and raids, using
  real goods taken from real tiles of land.
- Knowledge held in individual heads. Someone has to think of a technique and then teach
  it. If the last person who knows it dies before writing exists, it is lost.
- Settlements that form, grow, split, move and merge, with leaders, faiths and cultures.
- Seasons, weather, drought, wild animals, forests that are cut down and grow back.

It is a model, not the real past. Invention is far faster than in history, the world is
capped at about five thousand people, and fast forward simplifies each day.

## For working on it

```sh
bun test                                   # simulation and interface tests
bun run headless -- --years 200            # run history in the terminal
bun run snapshot -- --out snapshots        # draw the map to PNG files
```

`src/sim` is the deterministic simulation with no browser code, `src/render` draws it on a
canvas, and `src/ui` is the Preact interface.
