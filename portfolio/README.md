# Portfolio

Use this optional entry point when a host has several simulated studies and one clock.
The six single-study views and their selection events are unchanged. Include
`portfolio/portfolio.css` and give each mount a positioned container with a width and height.

```js
import { mountMap, mountCity, calendar } from './portfolio/index.js';

const clock = { ...calendar(cities), turn: 0 };
const map = mountMap(world, cities, { clock, navigate });
let city;
function navigate(id) {
  const record = cities.find(c => c.id === id);
  if (!record?.series || !record.study) return;
  world.hidden = true;
  city = mountCity(detail, record, { clock, back });
  city.on('select', onSelect);
}
function back() {
  city.destroy();
  city = null;
  world.hidden = false;
  map.setDay(clock.turn);
}
function seek(turn) {
  clock.turn = turn;
  (city || map).setDay(turn);
}
```

The host supplies the records, the two containers, the clock and an `onSelect` handler.
Dispose of both handles with `destroy()`. The host owns requests, conversion, history,
playback, and any panel that responds to site and department picks.

## Records

Each record has a stable string `id`, display `name`, `country` (therapeutic area), and
optional `phase` and enrollment `target`. Send `planned: true` for a plan, with optional
`sites` and `months`. Pass a short `error` for an unreachable study. A record without
any of these states or a series shows as loading.

A playable record carries a v0 `study` and a `series` supplied by the host.

- `start` is day zero in UTC milliseconds. `lock` and `analysis` are local day numbers.
- `sites` and `reviews` are ordered arrays of events with a `day` and optional `name`.
- `days` is indexed from 0 through analysis. A row carries cumulative `enrolled`,
  open `sites`, `status`, `ae`, `pd`, `withdrawals`, and `flags`. Use null for missing
  measures. The optional `status(day, dates)` helper takes `first`, `lastEnroll`, `lock`
  and `analysis` on the same local calendar.
- `flags` is null until a review has results, then the most recent review through that
  day. Supply `red`, `amber`, `reviewed` site counts and optionally a `bySite` Map
  from site id to 1 (amber) or 2 (red). Count a site once at its worst flag.

After new files arrive, run `Object.assign(clock, calendar(cities))`, then
`map.refresh(cities, message)` and `map.setDay(clock.turn)`. Turn zero is the earliest
start. A city's local day is the turn minus its offset. All measures hold at analysis.

## Looking around

- `map.locate(id)` highlights a study without requesting navigation. The World button resets the camera.
- `map.setLayer(id)` selects `enrollment`, `monitoring`, `safety`, `deviations` or `''` for terrain.
  The first two show percentages of target and reviewed sites. The others count events
  per 100 enrolled. A participant can have multiple events. These descriptive scales are
  fixed across turns. They are not clinical risk thresholds. Gray means unknown.
- For the town alone, import `town` and call `town.mount(el, study, options)`.
  It uses Classic's scene, exposes the v0 handle and optionally accepts `target` and
  `flagsAt(localDay)`. With a supplied stage it mounts inside that stage's root.
