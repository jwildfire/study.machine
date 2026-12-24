# study.machine

Views that replay a simulated clinical study day by day, behind one small contract.

A study (sites, participants, events and the raw tables those events wrote) goes in.
A view draws it on a fixed 960 x 600 stage as of any day you pick, forwards or backwards.
The host page owns the clock, the play controls and a side panel; a view owns only its stage.

All study data in this repository is simulated or made up. The simulated study is datasim's
prebuilt study, in `vendor/`. Two test fixtures are typed in by hand and one is simulated by sim.data, and the portfolio page's
studies are generated from fixed seeds. None of it comes from a real study, site or person.

datasim was renamed sim.data on 19 Dec 2026 (https://github.com/jwildfire/sim.data). The vendored study and the adapter keep the datasim 0.1.0 names because the study was released under that name.

For several studies on one calendar, see the optional [portfolio entry point](portfolio/README.md).
It draws a zoomable atlas with heat layers and a city built on Classic. The site's portfolio page
(`demo/portfolio/`) shows it on five made-up studies and two made-up plans.

## What is here

| Path | What it is |
|---|---|
| `core/contract.js` | The view contract (v0): what a view module exports and what its handle does, with shape checks. |
| `core/stage.js`, `core/stage.css` | The 960 x 600 stage, scaled as a whole to fit its host (pixel mode: 480 x 300 shown at 2x). |
| `core/study.js` | The study object: validation, dates, and lookups (rows an event wrote, a participant's events). |
| `core/replay.js` | A seekable replay: the state of the study at the end of any day, in any order. |
| `core/palette.js` | Shared colors for participant statuses, raw tables and event lanes. |
| `core/dom.js` | A small DOM helper that sets text as text and refuses HTML strings and inline handlers. |
| `core/emitter.js` | A tiny event emitter. |
| `core/datasim.js` | The work behind `adapter/datasim.js`. |
| `core/follow-panel.js`, `core/follow-panel.css` | A panel that follows one participant: facts, timeline, selected event with its rows, and a row tally. |
| `core/index.js` | The public API in one import. |
| `views/classic/` | The classic city view: Sim Study's isometric city, ported to the contract (see `PROVENANCE.md`). |
| `views/under-city/` | The "under the city" view: a pixel-art cross-section with the sites above ground and the stations, pipes and table tanks below. |
| `views/subway/` | The subway map view: a pixel-art transit map, with participants riding the lines and every row dropping as a ticket onto its table's platform. |
| `views/flow/` | The flow chart view: a quiet SVG chart of where participants rest, the events so far and the rows in each raw table. |
| `views/factory/` | The factory view: a pixel-art factory seen side-on, like a marble run, with participants walking the protocol and every row dropping as a cartridge into its table's tank. |
| `views/tree/` | The Christmas tree view: participants as lights stepping down the tiers of a pixel tree, events as ornaments, and every row falling into its table's present. |
| `views/index.js` | The list of views a host offers. |
| `adapter/datasim.js` | Turns datasim's prebuilt study (`datasim-prebuilt/1`) into a study object. Pure: no DOM, no network. |
| `adapter/portfolio.js` | Reads a study kept as a folder of tables (`study.portfolio/index/1`) into a study object. Its caller gives it the files' text. |
| `adapter/studybuilder.js` | Turns a study that study.builder built (as `StudyBuilder.openStudy` opens it) into a study object. Pure: no DOM, no network. |
| `vendor/datasim/0.1.0/` | datasim 0.1.0's prebuilt study and license, copied unchanged (see `SOURCE.md` there). |
| `vendor/rainbow-hex/`, `vendor/fonts/` | The landing page's look: rainbow-hex 1.1 and three font files, copied unchanged (see `SOURCE.md` in each). |
| `demo/` | A host page: data picker, view picker, clock, stage and follow panel. |
| `demo/portfolio/` | The portfolio page: made-up studies generated in the page (`records.js`), the portfolio atlas, a clock, a layer picker and a city for one study. |
| `portfolio/` | The optional portfolio entry point: the atlas, heat layers and the Classic-based city (see its `README.md`). |
| `index.html` | The landing page: the six views' previews and the portfolio atlas's, linking to the demo and the portfolio page. |
| `share.png` | The site's link-share picture (1200 x 630), named in each page's `og:image` tag. |
| `tools/share-image.js` | Remakes `share.png` from the portfolio page in headless Chromium; its first lines say how. |
| `test/` | Tests, two tiny hand-written studies used by them (`test/fixtures/tiny-study.js`, and `test/fixtures/tiny-built-study.js` in study.builder's shape), and a tiny simulated one kept as a folder (`test/fixtures/tiny-portfolio-study/`; its `make.R` says how it was made). |
| `.github/workflows/` | CI (`check.yaml`, job `views-check`: the tests on Node 22) and the Pages deploy (`pages.yaml`). |
| `hosts.md` | Every outside host the repository or its CI touches, and why. |
| `PROVENANCE.md` | Where the classic city, the under-the-city view, the subway map, the flow chart, the factory, the Christmas tree, the vendored datasim study, the landing page's look and the table names come from. |

## The view contract, in short

```js
// views/<name>/index.js
export const meta = { id: 'classic', name: 'Classic city', pixel: false, version: 0 };
export function mount(el, study, options) {
  // draw into el only
  return {
    setDay(day) {},          // draw the study as of that day, in any order
    follow(participantId) {},// highlight one participant, or null
    select(target) {},       // the host's selected site or department, { kind, id }, or null
    on(type, fn) {},         // 'select' with { kind, id }; returns off()
    destroy() {},            // remove everything, stop every timer and listener
  };
}
```

See `core/contract.js` for the full rules.

A study's sites may carry an optional `flags` list, `[{ day, flag }]` in rising day order, where `flag` is
`'green'`, `'amber'`, `'red'` or `null`. From its day an entry holds until the next. A study without it is
valid; the classic city then keeps every roof neutral. `siteFlagAt(site, day)` reads it.

## Using the core

Plain ES modules, no build step and no dependencies:

```js
import { createReplay, createStage, mountFollowPanel } from './core/index.js';

const replay = createReplay(study);   // checks the study, then indexes it once
const today = replay.at(42);          // statuses, row counts, open sites, phase, events of the day
const stage = createStage(el, { pixel: false });
const panel = mountFollowPanel(sideEl, study, replay);
panel.follow('P001');
panel.setDay(42);
```

Pages link `core/stage.css` and `core/follow-panel.css` themselves; the modules never add
styles or scripts to the page.

## Embedding the views in another page

A host page can offer every view without copying any view code into its own.

- Copy `core/`, `views/`, `adapter/`, `LICENSE`, `NOTICE` and `PROVENANCE.md` unchanged.
- Import `views/index.js`, and an adapter for the study's source: `adapter/datasim.js` for a datasim
  file, `adapter/portfolio.js` for a study.portfolio folder, `adapter/studybuilder.js` for a study
  that study.builder built.
- Link each stylesheet in `listViews()[i].stylesheets` as a same-origin `<link rel="stylesheet">`, so a `style-src 'self'` policy is enough.
- Call `mountView(el, study, { view: '<id>' })`. Any other option goes to the view unchanged.
- The host owns the clock: call `handle.setDay(day)` as the day changes.
- The host owns the selection too: call `handle.select({ kind: 'site', id })` or
  `handle.select({ kind: 'department', id })` when the page selects a site or department, and
  `handle.select(null)` to clear it. A view that draws it marks it (classic outlines it; under the
  city, subway and factory pin its card); flow and tree draw no sites, so nothing happens. It never
  sends `select` back, so a host that echoes selections does not loop. Department ids: the classic
  city's `headquarters`, `data-hub`, `data-cleaning`, `monitoring`, `safety`, `statistics` and
  `regulatory` (or the ids in `study.departments`); under the city answers to `headquarters` and
  `data-cleaning` too (and `lab`).
- The stage is 960 by 600 and letterboxed, so `el` needs a width.
- The views are dark in both page color schemes. They use no network, ids, globals or storage.

```js
import { listViews, mountView } from './views/index.js';
import { fromDatasimPrebuilt } from './adapter/datasim.js';

const study = fromDatasimPrebuilt(await (await fetch('prebuilt.json')).json());
const info = listViews().find((v) => v.id === 'tree');
for (const href of info.stylesheets) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}
const handle = mountView(document.getElementById('host'), study, { view: info.id });
handle.setDay(100);
// later: handle.destroy();
```

An unknown id throws a `RangeError` that lists the ids. A study that breaks the contract throws
the view's own `TypeError`.

## Adapters

An adapter turns one source's study into the study object the views draw. All are pure (no DOM,
no network, no clock), give the same output for the same input, and count what they moved or
dropped in `meta.sourceInfo` instead of throwing. The study.portfolio adapter also refuses a file
that is not the one its index lists.

| Adapter | Source | Entry point |
|---|---|---|
| `adapter/datasim.js` | datasim's prebuilt study (`datasim-prebuilt/1`) | `fromDatasimPrebuilt(prebuilt, options)` |
| `adapter/portfolio.js` | a study.portfolio folder (`study.portfolio/index/1`, provisional) | `readPortfolioStudy(index, readTable, options)` |
| `adapter/studybuilder.js` | a study study.builder built, as `StudyBuilder.openStudy` opens it | `fromStudyBuilder(opened, options)` |

### The datasim adapter

`adapter/datasim.js` reads datasim's prebuilt study, an already-parsed object, and returns a study
object that `validateStudy` accepts:

```js
import { fromDatasimPrebuilt } from './adapter/datasim.js';

const study = fromDatasimPrebuilt(prebuilt);   // prebuilt: the parsed prebuilt.json
study.meta.sourceInfo;                         // what was trimmed, dropped or relinked
```

- Days count from `params.start_dt`; the study ends on `as_of`.
- Sites are datasim's site events with their `Raw_SITE` row: the id is the site's `pi_number`
  (the `invid` in other tables), the name its city and country.
- Participants are the participant events, with their `Raw_SUBJ`, `Raw_ENROLL`,
  `Raw_Randomization`, `Raw_STUDCOMP` and `Raw_Death` rows. Outcomes: screen failure when
  `Raw_ENROLL` says not enrolled, died with a death row, completed or withdrew from
  `Raw_STUDCOMP`, otherwise ongoing. Only rows entered by `as_of` count, so nothing recorded
  after it decides an outcome.
- Events are datasim's event log; tables keep datasim's names, columns and values. Each table names
  `entered_dt` as its day column, so the replay counts a row from the day it reached the database.
- The prebuilt study is trimmed (two tables and the event log). datasim keeps the first rows in id
  order, so a trimmed table holds the earliest participants only; `meta.sourceInfo.tables` says how
  many participants and through which entry date.
- The adapter never throws on missing or stray rows and events: it drops or relinks them, and
  counts each case in `meta.sourceInfo`. It throws a `TypeError` only when the input is not a
  datasim prebuilt study with usable start and as-of dates.
- The palette and the classic city also accept datasim's `Raw_` table names and event types (`entry`, `query`, `datachg`, `ae`, ...).

The comments in `core/datasim.js` give every rule.

### The study.portfolio adapter

`adapter/portfolio.js` reads a study that study.portfolio wrote as a folder: an `index.json` and one
CSV file per table. It fetches nothing; `readTable(path, { bytes })` gives it each file's text.
`bytes` is the size the index gives, and the host should stop reading past it, as here:

```js
import { readPortfolioStudy } from './adapter/portfolio.js';

const get = async (path) => {
  const res = await fetch(folder + path);        // folder: the study's address, ending in /
  if (!res.ok) throw new Error(`${path}: the server answered ${res.status}`);
  return res;
};
const index = await (await get('index.json')).json();
const study = await readPortfolioStudy(index, async (path, { bytes }) => {
  const body = (await get(path)).body.getReader();
  const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });   // true keeps a byte order mark in the text
  let text = '';
  let size = 0;
  for (let part = await body.read(); !part.done; part = await body.read()) {
    size += part.value.length;
    if (size > bytes) {
      await body.cancel();
      throw new Error(`${path} is larger than the index says`);
    }
    text += utf8.decode(part.value, { stream: true });          // a character may be split between parts
  }
  return text + utf8.decode();
});
```

- `options.date` picks a snapshot (default: the last); `options.title` sets the title.
- It asks only for the tables in the snapshot's `1_raw` folder, all at once. They must be sim.data's,
  with its columns `event_id` and `entered_dt`. A snapshot with no `1_raw` folder is refused: the
  later layers do not say when a site opened, when a person was screened or when a row was entered.
- Before it asks for any, it refuses a snapshot with more than 500 raw tables, one over 64 MiB, with
  more than 1,000 columns or with more than 5,000,000 values (rows times columns), or more than 128 MiB,
  750,000 rows or 10,000,000 values in all. It also refuses one that lists `1_raw` twice or a table
  without those two columns. How many to fetch at a time is the host's to say, in `readTable`.
- A file with an event id of more than 16 parts (`a/b` has two) is refused, since a very deep one would
  take minutes to place.
- How much memory a study takes goes by its rows and values as well as its bytes. In Node, a study of
  1,000 people over two years (372,000 rows, 3.5 million values) takes about 1 GB at its peak. The most
  we could make one inside all the limits take is about 3.4 GB, and the slowest took 83 seconds on a
  busy laptop.
- A table id starts with a letter and holds letters, digits and `_`, 64 at most. study.viz's reader
  also takes a dash or a leading digit.
- `study_id`, `name` and `source.note` may be missing from the index. Of the snapshots it does not
  read, only the dates are checked.
- Each file's size, sha256, columns and rows are checked against the index. A file that differs,
  or an index in another format, is refused in a sentence that says which and why.
- The folder has no event log, so events are read back from the rows: the type and parent from
  `event_id`, the day from the row's own date. What had not been entered by the snapshot's date is
  not in the study, so a person whose death is not entered yet is still on study.
- Everything else is as in the datasim adapter. Cells are text, and an arm is passed on as written:
  `Blinded` while the study's treatment codes are held.
- The index holds no seed, so `meta.seed` is 0.

The comments in `adapter/portfolio.js` give every rule.

### The study.builder adapter

`adapter/studybuilder.js` reads a study that study.builder built: gsm.datasim-style raw tables with
a date on most rows, a snapshot date and a history of monthly snapshots, but no event log. It makes
the events from the dated rows, typed and named as the datasim adapter's are, so every view routes
them the same way:

```js
import { fromStudyBuilder } from './adapter/studybuilder.js';

const opened = await StudyBuilder.openStudy(file);   // study.builder's own reader
const study = fromStudyBuilder(opened, { title: 'My study' });
```

- Days count from the earliest site activation and the study ends on the snapshot date, the same
  clock a page that plays the built study keeps. A row dated before day 0 counts on day 0, one
  dated after the snapshot on the last day.
- Sites are `SITE` rows (id `invid`), ordered by activation. Participants are `SUBJ` rows (id
  `subjid`): screen failure or enrolled from `ENROLL` (enrolled on that row's date), randomized on
  the first dose (or a `Randomization` row where a study has one), the arm from `SUBJ`, and
  completed, withdrew or died from `STUDCOMP`.
- Events: `site`, `participant`, `enrollment`, `randomization`, `visit`, `lab_panel` (one per
  participant and lab date, under its visit) with a `lab` per `LB` row, `ae`, `pd`,
  `treatment_end`, `study_end` and `death`, plus `entry`, `query` and `datachg` for a study that has
  `DATAENT`, `QUERY` or `DATACHG`. `VS`, `EG` and `QS` rows are written by their visit.
- Tables are `Raw_<id>` with their own columns, `event_id`, and `row_dt` (the day the replay
  counts each row on) as the day column. Tables a study lacks are simply absent.
- Snapshots are the days of the study's history.
- Site risk flags: when the opened study can say how it stood on a date (`opened.at(date)`), each
  history entry without a problem is a monthly review, and its `reporting` / `Results` table gives
  each site a flag from that day: its worst absolute `Flag` over the site metrics (not the risk
  score, `srs`), at most 2, as `green`, `amber` or `red`; `null` when the site has no result. They
  go in each site's optional `flags` list (`[{ day, flag }]`, rising days). The classic city
  paints the roof in that color on the day shown, light gray before the first one, and says the
  flag in words on the site's key and the status line. The datasim adapter gives no flags.

The comments in `adapter/studybuilder.js` give every rule.

## The under-the-city view

`views/under-city/` is a pixel view (480 x 300, shown at 2x). It reads only the study object and
`createReplay(study)`.

- Above ground: one building per site (two windows lit for each participant at the site now, so
  the street dims as the study ends), and the sponsor, lab and data management buildings. People
  appear when they are screened and stand at their site, walking to its door for each visit;
  once their outcome is final they move to one of four park areas: screen failure, completed,
  withdrew, died.
- Underground: one station per workflow that handled the study's events, and one tank per raw
  table (23 for datasim). A datasim leaf workflow (`raw_...`) counts at the station of the event
  that called it, so lab results arrive at `lab_panel` and data changes at `data_entry`. Each row
  travels as a cartridge from its door, through its station, into its table's tank, on the day it
  enters the study (the table's `dayColumn` date, else its event's day). Tanks fill by the square
  root of their rows against the largest table.
- `setDay` places everything at rest for that day, in any order. When the host steps forward by
  one to three days, each day's cartridges and walkers animate in turn, unless motion is reduced.
  At most 140 cartridges travel at once (plus 40 of the followed participant's), shared fairly
  across stations and tables; the rest go straight into their tanks, and tank labels count the
  rows that have landed. Cartridges and walkers speed up when the host steps quickly; the view
  infers the pace from how often the day moves on. The animation frames stop when nothing moves.
- `follow` dims everyone else, marks the participant in yellow and frames their cartridges.
- Clicking a person sends `participant`, a site building `site`, a tank `table`, and the sponsor,
  lab or data management building `department` when `study.departments` names one for it.
  Stations and park areas show a card only. Hover cards and pinned cards sit inside the stage;
  Escape closes a pinned card. The labels over the canvas are buttons, so the keyboard reaches
  the same cards and selects.
- A tank's card shows the latest row the table holds by the day, with its real columns and values.
- A snapshot stamp shows only when the study has snapshot days.
- Colors that carry meaning come from `core/palette.js`; the scenery has its own colors.

## The subway map view

`views/subway/` is a pixel view (480 x 300, shown at 2x), laid out for that size. It reads only
the study object and `createReplay(study)`.

- The map: a trunk line from the study through the sites, the participant stop, screening and
  enrollment; a grey spur from enrollment to the screen-failure terminus; the visit line on to a
  loop (one lap per visit) with a lab line; branches for adverse events (with a medications leaf),
  deviations, and data entry, changes and queries; then treatment end, study end and a death stop,
  and one terminus per final outcome: screen-failed, completed, withdrew, died, and on study at
  the close. Two yards hold participants waiting for enrollment and participants on study between
  visits. One lamp per site, red until the site opens, green while it is open.
- Participants are dots in their status colors. They appear on the day they are screened, ride
  through the stops of that day's events, and rest in a yard or, from the day their outcome is
  final, in its terminus. Where they rest comes from the participant record (`outcome`, `endDay`)
  and their status only. A terminus holds 96 dots, the screening yard 49 and the on-study yard
  108 (datasim's busiest are 56, 18 and 63). Past that, extra dots share the last slot: the
  counts stay right, but only the first of them can be clicked.
- Stations, by event type (datasim's type, else the palette's lane name): `study`; `site`;
  `participant`; screening for `screening`, `ie`, `baseline` and visits before the enrollment day;
  enrollment for `enrollment` and `randomization`; visits for later visits; labs for `lab_panel`,
  `lab` and `pk`; adverse events for `adverse_event` and `ae`; medications for `conmed` and
  `anticancer`; deviations for `deviation` and `pd`; entry, changes and queries for `entry`,
  `datachg` and `query` (and their lane names); `treatment_end`; `study_end`; `death`. Any other
  type counts at its parent event's station (datasim's `consent` withdrawals at study end).
  Only trunk and branch events move a dot; labs, medications and data events do not.
- The database: a conveyor and one platform per raw table (23 for datasim), labeled by the table
  name without `Raw_`, shortened past 12 characters (the full name is in the card and the
  accessible label). Labels stand in one row when they all fit, else on two rows, the lower row
  hanging from its platforms by a thin leader. Every row drops as a ticket from the station that
  wrote it onto its platform on the day it enters the study (the table's `dayColumn` date, else
  its event's day).
  Platforms fill by the log of their rows against the largest table.
- `setDay` places everything at rest for that day, in any order. When the host steps forward by
  one to three days, each day's rides and tickets animate in turn, unless motion is reduced. At
  most 140 tickets travel at once (plus 40 of the followed participant's), shared fairly across
  stations and tables; the rest go straight onto their platforms, and platform labels and cards
  count the rows that have landed. A ticket aims at its stack as it stands when it turns down onto
  the platform. A station pulses when a dot reaches it (stations that only write rows pulse on
  the day's step), a stack's top sparkles as a ticket lands, and a bar lights under the lamps
  when a site opens. Rides and tickets speed up when the host steps quickly. The animation
  frames stop when nothing moves.
- `follow` fades the lines and everyone else (the yards and termini stay dark), rings the
  participant in yellow, lights their route so far from their real events, and frames their
  tickets while they are followed.
- Clicking a dot sends `participant`, a lamp `site` and a platform `table`. Stations, yards and
  termini show a card only. Hover cards and pinned cards sit inside the stage; Escape closes a
  pinned card. The labels over the canvas are buttons, so the keyboard reaches the same cards and
  selects (lamps are reached by pointer only).
- A platform's card shows the table's real columns, the latest row it holds by the day, its count,
  and how many of its rows belong to the followed participant.
- A snapshot stamp shows only when the study has snapshot days.
- Colors that carry meaning come from `core/palette.js`; the paper, depot, yards and lamps have
  their own colors.

## The flow chart view

`views/flow/` is a vector view: one SVG chart, `viewBox` 0 0 960 600, inside the stage. It
reads only the study object and `createReplay(study)`.

- Participants, where they rest now: circles in their status colors, in small grids along a
  spine: not yet screened, screening, enrollment, then one column per visit after enrollment.
  Visit columns count each participant's own visits on or after their enrollment day, in order
  (earlier visits are screening visits): a participant with three such visits rests in "Visit 3".
  There are as many columns as the most visits anyone has (7 for datasim), at most 8; past that
  the last column is "Visit 8+". A column takes the data's own name for its visits when one name
  covers at least nine in ten of them (datasim's sixth and seventh are "End of Treatment" and
  "Follow-up"), else "Visit k". A participant with no visit since enrollment rests in enrollment.
  From the day their outcome is final (`endDay`), they rest in the disposition block of their
  outcome: screen failure, completed, withdrew, died; on the last day, everyone still on study
  rests in "On study at the close". Grids are sized for the most participants a place ever holds.
- Events so far: ten nodes with the number of their events by the day. Study set-up counts
  `study` and `site`; labs `lab_panel` and `pk`; adverse events `adverse_event` and `ae`;
  deviations `deviation` and `pd`; data entry, data changes and queries `entry`, `datachg` and
  `query` (and their lane names); then `treatment_end`, `study_end` and `death`.
- Rows in each raw table: one bar per table (23 for datasim), labeled by its name without `Raw_`,
  on one row when every name fits, else on two rows, each name cut with a dot to the room two rows
  give it. When the bars are too narrow for their counts (about 40 tables or more), the counts
  under them are left out and the cards give them. Each bar rises linearly against its own
  table's total at the close of the study, so every bar ends full; the counts under the bars
  give the real sizes. Bars stand in the order of the place or node that writes most of their rows.
  Thin links join each writer to its tables. Where rows start from, by event type: screening for
  `participant`, `screening`, `ie`, `baseline` and visits before the enrollment day; enrollment
  for `enrollment` and `randomization`; the visit columns for later visits; labs also for `lab`
  results; adverse events also for `conmed` and `anticancer`. Any other type writes from its
  parent's place (datasim's `consent` withdrawals from study end).
- When the study has snapshot days, a dashed tick on each bar marks its rows at the latest
  snapshot so far.
- A strip along the bottom draws the rows in the database and the participants enrolled over the
  study, each scaled to its own total, with a line at the day. It does not move the clock.
- `setDay` places everything at rest for that day, in any order. When the host steps forward by
  one to three days, circles ease to their new places, each new row flies as a mark from its
  writer to its bar on the day it enters the study, and nodes with events glow, unless motion is
  reduced. At most 160 marks fly at once (plus 40 of the followed participant's), shared fairly
  across writers and tables; bar counts and cards count the rows that have landed. The frames stop
  when nothing moves.
- `follow` fades everyone else, draws the participant's path through the places they have
  reached, rings every node their real events reached, draws dashed lines to the treatment end,
  study end and death nodes among them, and shows their share of each bar in yellow, with a key
  beside the bars' heading.
- Clicking a circle sends `participant` and a bar `table`. Places, the visit columns, disposition
  blocks and nodes show a card only. Nodes, bars, places and blocks are in the tab order (Enter or
  Space presses them); hover and focus show cards and light the links of the thing, with the
  writers and bars at their ends; Escape, a click elsewhere or a second press closes a pinned card.
- Cards open clear of the links they light: a node's above the node, a bar's beside the bar on the
  side away from its writers, a place's or a block's from the top of the stage beside it.
- A bar's card shows the table's real columns, the latest row it holds by the day, its count, and
  how many of its rows belong to the followed participant. A visit column's card lists the visit
  names the data gives those visits.
- Colors that carry meaning come from `core/palette.js`; the chart's greys are its own.

## The factory view

`views/factory/` is a pixel view (480 x 300, shown at 2x), laid out for that size. It is
nicknamed "the Rube Goldberg machine". It reads only the study object and `createReplay(study)`.

- The hall: a hopper whose grains stand for people not yet screened (up to sixty grains; its card
  gives the exact count), one gate per site down the left wall (lamp red until the site opens,
  green while it is open; past 45 sites the gates stand in narrower columns side by side, and past
  315 sites sites share gates), then along the floor the
  front desk, the screening booth, the benches, the turnstile, the bleachers, the visit wheel
  with the lab bench over it, the first-aid hut with its pill dispenser, the deviations podium,
  the pill bottle and the arch, and five bins: screen-failed, completed, withdrew, died, and on
  study at the close. Screen failures ride a lift and an overhead rail to their bin. The
  mezzanine holds the data-entry desk and the query stamp; the basement holds the manifold and
  one tank per raw table (23 for datasim).
- Participants are small people in their status colors. They come out of their site's gate on
  the day they are screened, walk to the docks of that day's events, ride the wheel once for
  each visit, and rest on the benches while screening, in the bleachers while on study, and,
  from the day their outcome is final, in its bin. Where they rest comes from the participant
  record (`outcome`, `endDay`) and their status only, and each keeps one seat for a whole stay.
  The benches seat 21 and the bleachers 90. A bin fills four across below its upright plate and
  two across beside it, so nobody rests under the plate: with the shared palette's names a bin
  holds 72 to 100, and never fewer than 60 (datasim's busiest are 18, 63 and 56). Past that, extra people share the last seat: the
  counts stay right, but only the first of them can be clicked. When the study is over, the bins
  are the disposition chart.
- Stations, by event type (datasim's type, else the palette's lane name): the hopper for `study`;
  the gates for `site`; the front desk for `participant`; the booth for `screening`, `ie`,
  `baseline` and visits before the enrollment day; the turnstile for `enrollment` and
  `randomization`; the wheel for later visits; the lab bench for `lab_panel`, `lab` and `pk`
  (sharing the wheel's chute); the hut for `adverse_event` and `ae`; the dispenser for `conmed`
  and `anticancer`; the podium for `deviation` and `pd`; the data-entry desk for `data_entry`,
  `entry`, `data_change` and `datachg`; the stamp for `data_query` and `query`; the bottle for
  `treatment_end`; the arch for `study_end`; the halo over the arch for `death`. Any other type
  counts at its parent event's station (datasim's `consent` withdrawals at the arch). Only the
  desk, booth, turnstile, wheel, hut, podium, bottle, arch and halo move a person; labs,
  medications and data events do not.
- The database: one tank per raw table, labeled under it by the table name without `Raw_`
  (shortened past 12 characters; the full name is in the card and the accessible label), with
  its count under the name. Plates stand in one row when they all fit, else on two rows, the
  lower row hanging from its tank by a thin leader; with many tables the names are cut shorter
  and a plate near the edge moves aside to stay on the stage. Plates stay apart up to about 50
  tables; past that they may overlap. Every row drops as a cartridge from the
  station that wrote it, down a chute, along the manifold and into its tank on the day it enters
  the study (the table's `dayColumn` date, else its event's day); a site's rows start beside its
  gate. Tanks fill by the log of their rows against the largest table.
- `setDay` places everything at rest for that day, in any order. When the host steps forward by
  one to three days, each day's walks and cartridges animate in turn, unless motion is reduced.
  At most 700 cartridges travel at once (plus 40 of the followed participant's), shared fairly
  across stations and tables, and past 300 on their way they all travel twice as fast; the rest
  go straight into their tanks (on datasim's study every row travels at up to 7 days a second),
  and tank plates and cards count the rows that have landed. Bin and seat plates and cards count
  the people who have arrived. At most 300 people start a walk while others still walk; the
  followed participant and anyone on their way to a bin always walk, and the others go straight
  to where they rest. Setting the same day again changes nothing and lets what moves run on.
  The wheel carries riders at its own pace, and the last step into a bin is a quick drop. A station's
  effect plays when a person reaches it (stations that only write rows play on the day's step):
  the booth's lamp, the turnstile, the flask, the hut's siren for an adverse event a row marks
  serious, the podium's flag, the halo, the typing desk, the stamp. Walks and cartridges speed up
  when the host steps quickly. The wheel comes to rest on a quarter turn, and the animation
  frames stop when nothing moves.
- `follow` fades everyone else, rings the participant in yellow (blinking while things move),
  draws the way they have walked so far today as a yellow trail fading behind them (their whole
  latest walk once they are at rest), from their real events, and outlines their cartridges.
  The wheel's boarding step and the hopper's outlet flash white, so the many flashes there do not
  compete with the follow's yellow.
- Clicking a person sends `participant` and a tank `table`. Gates, stations, seats and bins show a
  card only. Hover cards and pinned cards sit inside the stage; Escape closes a pinned card. The
  plates over the canvas are buttons, so the keyboard reaches the same cards and selects (gates
  are numbered and reached by plate when there is room, by pointer otherwise).
- A tank's card shows the table's real columns, the latest row it holds by the day, its count,
  and how many of its rows belong to the followed participant. A bin's card shows its count.
- A snapshot stamp and the camera over the basement show only when the study has snapshot days;
  the camera flashes on each, and yellow dashes mark each tank's level at the latest one.
- Colors that carry meaning come from `core/palette.js`; the bricks, floors, pipes, glass and
  station art keep the factory's own colors.

## The Christmas tree view

`views/tree/` is a pixel view (480 x 300, shown at 2x), laid out for that size. It reads only
the study object and `createReplay(study)`.

- The tree: a star, then one tier for screening, one for enrollment and one for each visit after
  enrollment, up to seven (datasim has seven; later visits stay on the last tier, labeled with a
  `+`). Below it, a tree skirt with the disposition: one candle per participant in their status
  color for completed, withdrew and died (the died candle is not lit), and on study at the close.
  To the left, a snow drift for screen failures. Along the bottom, one present per raw table (23
  for datasim). The snow, the sky and the needles are hashes of fixed numbers, so the picture is
  the same every time. The falling snow, the twinkles and the candle flames run on a clock of
  their own: the day times a seventh of a second, plus the time since the host stepped onto the
  day, up to that seventh. So a day at rest always draws the same picture, and the snow falls
  smoothly while the host plays at 7 days a second. On the study's last day the star shines and the
  lit candles glow.
- Participants are lights in their status colors. A light enters at the star on the day the
  participant is screened, waits on the screening tier, steps to the enrollment tier on the
  enrollment day, and steps down one tier at each visit after that. A screen failure drifts off
  as a snowflake into the drift; everyone else comes down to their candle on the day their
  outcome is final (`outcome` and `endDay` on the participant record), and those still on study
  on the last day come down then. Each light keeps one slot for its whole stay on a tier: the
  free slot nearest the point it wishes for (a row picked by a hash of its id and the tier, at the
  same share of the tier's width on every tier, so a followed path runs down the tree), with lit
  neighbors counted as further away, so lights spread out. The tiers have 24 to 122 slots, more
  than datasim's busiest day needs on each. Flakes in the drift sit a pixel off their slots, by a
  hash of their id. The foot holds 93 completed, 36
  withdrew, 15 died and 30 on study candles and 41 flakes; past that, extra ones share the last
  place: the counts stay right, but only the first of them can be clicked.
- Where events go, by type (datasim's type, else the palette's lane name): the star for `study`
  and `site`; the screening tier for `participant`, `screening`, `ie`, `baseline` and visits
  before the enrollment day; the enrollment tier for `enrollment` and `randomization`; the visit
  tiers for later visits; the foot for `treatment_end`, `study_end` and `death`. Any other type
  counts where its parent event does (datasim's `consent` withdrawals at the foot).
- Ornaments: six kinds, each with its own shape and its lane color, hung on the tier where the
  participant was on the day of the event. Baubles for adverse events (`adverse_event`, `ae`),
  diamonds for deviations (`deviation`, `pd`), drums for medications (`conmed`, `anticancer`),
  bells for labs (`lab_panel`, `lab`, `pk`), candy canes for data entry and changes (`data_entry`,
  `data_change`, `entry`, `datachg`), and icicles for queries (`data_query`, `query`). One
  ornament stands for a fixed number of events of its kind, the smallest step of 1, 2, 5, 10, 20,
  50 and so on that lets every tier hang its ornaments (datasim: 10 adverse events, 5 deviations,
  10 medications, 200 labs, 500 data entries, 50 queries; the fixture: 1 each). An ornament
  appears on the day of its first event and twinkles on the day of each of its events. The cards
  say what one ornament stands for.
- The presents: boxes of three heights (by a hash of the table name) with a ribbon down and round
  them and a bow, labeled by the table name without `Raw_`, shortened past 6 characters (the full
  name is in the card and the accessible label), on one row when they fit, else two. Every row falls from the
  tier that wrote it (from the participant's light when it rests there, from the star for the
  study's and sites' rows) into its table's present on the day it enters the study (the table's
  `dayColumn` date, else its event's day). Each present fills by its rows so far against its own
  rows over the whole study, so all of them keep filling and are full on the last day; their
  labels count the rows that have landed.
- `setDay` places everything at rest for that day, in any order. When the host steps forward by
  one to three days, each day's lights and rows move in turn, unless motion is reduced. `setDay`
  to the day already shown changes nothing. At most 60 rows fall at once (plus 40 of the followed
  participant's), shared fairly across tiers and tables; the rest go straight into their presents.
  Lights and rows speed up when the host steps quickly. The animation frames stop when nothing
  moves; under reduced motion the picture is still and no frame is asked for.
- `follow` dims the tree and everyone else, draws the participant's path so far from the star
  down each tier they reached in gold, rings their light and the ornaments that hold one of their
  events by the day, keeps only their own events' twinkles, and frames their falling rows.
- Clicking a light (or flake, or candle) sends `participant`, a present `table`. Tiers,
  ornaments, the star, the drift and the groups at the foot show a card only. Hover cards and
  pinned cards sit inside the stage; Escape closes a pinned card. The labels over the canvas are
  buttons, so the keyboard reaches the tiers, presents, groups and legend.
- A present's card shows the table's real columns, the latest row it holds by the day (marked
  "still falling" while that day's rows are on their way), its count, where its rows fall from,
  and how many belong to the followed participant. A candle can be clicked anywhere on its body
  or flame.
- Colors that carry meaning come from `core/palette.js`; the night, the tree, the skirt and the
  wrapping have their own colors.

## Running the demo

The demo page lives in `demo/`. Its data picker offers "sim.data (datasim 0.1.0), seed 1 (100
participants)" (the default) and the made-up test fixture (8 participants). The sim.data study is
fetched from the site's own copy in `vendor/`, run through the adapter and replayed; if it cannot
be loaded, or a view cannot show it, the page says which and plays the fixture. A note on the
page says the data is simulated and what was trimmed. The study plays in the view picked (the
classic city, under the city, the subway map, the flow chart, the factory or the Christmas tree), with a clock (play, pause, 1, 7 or 30 days a
second, a day slider and jump to a day) and the follow panel. Clicking a site follows its first
participant, and clicking a person under the city or in the factory, a dot on the subway map, a circle in the
flow chart or a light on the Christmas tree follows them; picking a participant or an event in the panel outlines their site in
the classic city and marks them in the other views.

The front page shows a preview of each view; each of the first six previews opens the demo on
that view. You can also open `demo/?view=<id>` (for example `demo/?view=factory`) to start the
demo on a view. An unknown id opens the first view.

The seventh preview opens the portfolio atlas at `demo/portfolio/`. That page shows five made-up
studies and two made-up plans on one calendar, generated in the page from fixed seeds. It has a
clock (play, pause, 7, 30 or 90 turns a second, 30-turn steps and a turn slider) and a layer picker
(terrain, enrollment, monitoring, safety, deviations). Click a town, or focus it and press Enter,
to enter its city; Back returns to the map. The single-study demo and the portfolio page link to
each other.

It needs no build: serve the repository root with any static file server and open `/demo/` in
a browser. For example:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/demo/
```

Opening the files straight from disk (`file://`) does not work, because browsers do not load
ES modules that way.

## Running the tests

A recent Node (tested with Node 26); nothing to install.

```sh
node --test test/*.test.js
```

(`npm test` runs the same.) The tests cover everything that is not drawing: the contract
checks, study validation, the replay (seeking to a day equals stepping to it), the stage
arithmetic, the DOM helper's refusals, the follow panel's logic and DOM, the classic view's
layout, lit buildings, hit test and mount contract, the under-the-city, subway map, factory and Christmas tree
views' layout, rows by day, scene, paths, hit test, cards and mount contract, the flow chart's layout,
node mapping, visit columns, rows by day, scene, routes, cards and mount contract, using a tiny stand-in document and a
recording canvas instead of a browser. The datasim tests run the adapter, the replay and the follow
panel on the vendored study (read from disk) and check the vendored files against their sha256
values. The study.portfolio tests read the tiny folder, compare it with what sim.data's event log of the
same run gives, draw it in all six views and check every refusal. The study.builder tests run that adapter on a small made-up study in study.builder's shape,
mount all six views on it across every day, and check `handle.select` in each view. The demo's data
choice runs on the stand-in document with a stub fetch. Source checks hold
core, the views, the adapter, the demo, the pages and the workflow files to the rules below.

## Rules the code keeps

- Views and core modules touch only the element they are given.
- No network, storage, cookies, `eval`, `new Function`, string timers or dynamic imports. The one
  exception is the demo host page, which fetches the vendored datasim study from its own origin.
- The adapter is pure: no DOM, no network, no clock or randomness.
- Text from data goes in as text, never as HTML.
- No ids, no globals, no document-level queries: a view can be mounted several times on one page.
- Every HTML page carries a strict content security policy and has no inline script or style.

## License

Apache-2.0. See `LICENSE` and `NOTICE`. The classic city is ported from Sim Study under the same
license; `PROVENANCE.md` records the source and the changes. The files in `vendor/datasim/0.1.0/`
are copied unchanged from datasim v0.1.0, also Apache-2.0. `vendor/rainbow-hex/` is MIT and the
font files in `vendor/fonts/` are under the SIL Open Font License 1.1; see `NOTICE`.
