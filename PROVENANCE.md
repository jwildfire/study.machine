# Provenance

Most of this repository is original. One part is ported from another open-source project, one
data file is copied from another, and the homepage's stylesheets and fonts are copied from two more.

## The classic city (`views/classic/`)

The city drawing in `views/classic/city.js`, `views/classic/draw.js` and `views/classic/index.js`
is ported from Sim Study.

| | |
|---|---|
| Source repository | https://github.com/jwildfire/sim.study |
| Tag | v0.7.2 |
| Commit | 57737d1fef7c0abd0bd9ea64dbc6a543912e8074 |
| File | `ui.js` |
| sha256 of that file | `6bcbdd62a8afd7399cb0be05c23143d22ee92ab19431627a2c3d7662f2ccc500` |
| License | Apache License, Version 2.0 (the same license as this repository; see `LICENSE`) |

Sim Study ships no NOTICE file at that tag. Each ported file opens with a comment naming the
source repository, tag, commit and file, and saying that it was modified.

### Lines ported

Line numbers are those of `ui.js` at the commit above.

| Lines in `ui.js` | What they do | Where it is now |
|---|---|---|
| 28-37 | Grid size, the ring of twelve site slots, the seven campus buildings | `city.js`: `GRID`, `RING`, `CAMPUS` |
| 40-58 | Site slots for any number of sites, roads, seeded trees | `city.js`: `layoutCity` |
| 60-61 | Tile size and the isometric projection | `city.js`: `projection` |
| 62-83 | `shade`, `poly`, `box`, `label` | `draw.js` |
| 84-85 | Floors per enrolled participant, site height | `city.js`: `perFloorFor`, `siteHeight` |
| 86-90 | A van's position on its road | `city.js`: `pathPoint` |
| 91-100 | Which campus buildings are lit | `city.js`: `campusLit` |
| 102-136 | Drawing the ground, trees, buildings, sites, vans and labels in depth order | `draw.js`: `paintCity`; `city.js`: `cityScene` |
| 137 | The end-of-study banner | `draw.js`: end of `paintCity` |
| 594 | A van from each site that sent data on each daily cut | `index.js`: `vansFor` and the van list; `city.js`: `sendersByDay` |
| 600-606 | The animation frame loop (at most four cuts a frame) | `index.js`: `frame`, `VAN_DAYS` |
| 648-656 | The click hit test (a site within reach, else a department building) | `city.js`: `hitTest`; `index.js`: the click listener |

Nothing else from Sim Study is in this repository: no pictures, no vendor files, no other code
or text.

### What was changed

- **Structure.** The city's module-level state (`SPOT`, `roads`, `trees`, `TW`, `ox`, `oy`, the
  2D context) became arguments and return values of pure functions, so layout, projection, lit
  buildings and the hit test run without a browser and are tested. Drawing helpers take the
  context and projection as arguments.
- **Stage.** The city draws on the shared 960 x 600 stage (`core/stage.js`) instead of a canvas
  sized to its container. The projection is Sim Study's formula applied to 960 x 600.
- **Data.** The day's picture comes from the seekable replay (`core/replay.js`):
  - a site is active when it is open on that day; a site past its close day shows as an empty
    lot labelled "closed day N" (Sim Study had no closing sites);
  - site height comes from the replay's enrollment per site. Sim Study divided by a planned
    target; the study object has none, so the target is the number of participants who enroll
    in the whole study. As in Sim Study there is no cap on floors, so a site that enrolls far
    more than its share can rise past the top of the stage;
  - site labels use the site id where Sim Study used a site number.
- **Lit buildings.** Sim Study's `campusOn` read its own phases and counters. Here the phase is the
  replay's (start-up, enrolling, treatment, follow-up, closed):
  - "running" is enrolling, treatment or follow-up (Sim Study: enrolling, treatment, cleaning);
  - Data cleaning lights while running when the study has data cleaning at all (any event of
    type `data_entry`, `data_query` or `data_change`, or a `QUERY`, `DATAENT` or `DATACHG`
    table), as Sim Study does for a built study;
  - Monitoring lights while running once a study snapshot has been taken;
  - Safety lights while running once an adverse event exists;
  - Statistics and Regulatory light when the study is closed (Sim Study lit Statistics from
    analysis and Regulatory at reporting, and never lit Regulatory for a built study; here it
    lights at close, as in Sim Study's made-up trial).
- **Departments.** The seven buildings keep their places, sizes and colors. The head-office
  building's label is spelled out as "Headquarters". Each building has a department id that is
  sent with `select`; `study.departments` may rename them.
- **Roofs and signs.** A site's roof is Sim Study's risk color on the day shown (green `#4fae49`,
  amber `#e0a526`, red `#d2443a`; `ROOF` in ui.js) when the study gives the site `flags`
  (`study.sites[].flags`, filled by the study.builder adapter from gsm's monthly results). Before a
  site's first flag, or with no `flags`, the roof keeps Sim Study's neutral `#cfcfcf`, as a site with
  no review. Sim Study's "!" sign over a red site is not drawn. The flag is also said in words on
  the site's key and the status line. Monitor vans and the
  "monitor on the way" sign are left out: the study object has no monitoring-visit events.
- **Vans.** As in Sim Study, a van leaves each site that sent data on a day: here, each site with
  an event on that day (rows belong to events, so this covers every site with rows). When the
  host moves the day forward, vans go for each day passed; a long jump sends only the last four
  days' vans, as Sim Study ran at most four daily cuts per frame. At most 40 vans at once. The
  stagger is fixed (`(i * 53) % 200` ms) instead of random, so runs repeat. No vans with reduced
  motion, as in Sim Study. Going back in time clears the vans.
- **Animation.** Sim Study redrew every frame forever. Here frames run while vans move or the hub
  is lit, and a frame repaints only when a van moved or the hub's light turned. The light blinks
  as in Sim Study (on for half of each second), with or without reduced motion; with no animation
  frames at all it stays on. `destroy()` cancels any waiting frame.
- **Banner.** Sim Study's end-of-study banner (same band, colors, font and place) shows when the
  replay's phase is `closed`. Its default text is Sim Study's "READY TO SUBMIT"; `options.banner`
  changes it (Sim Study's built mode said "LOCKED AND ANALYZED") or turns it off.
- **Selection.** A click selects a site or a department and sends `select` with `{ kind, id }`
  instead of switching Sim Study's tabs; `follow(participantId)` outlines that participant's site.
  As in Sim Study, a department click leaves a picked site outlined, and a click on empty ground
  clears the pick. A lot's label keeps its grey whether picked or not.
- **Keyboard row (an addition).** A row of buttons, one per site and per department, offers the
  same choices to keyboard and screen-reader users. It is hidden at rest; while one of its
  buttons has focus it shows over the bottom of the city, covering part of the picture.
- **Left out.** The open-query count on the Data cleaning label, and everything in `ui.js` outside
  the city (study chooser, scenarios, training, charts, panels, ticker, storage, network calls).

## The under-the-city view (`views/under-city/`)

`views/under-city/` is original to this repository. It is ported from an earlier, unpublished
design sketch made by the same project, and contains no third-party code. The sketch's made-up
study, its invented row values and its page chrome were not carried over; the view reads only the
study object and the replay.

## The subway map view (`views/subway/`)

`views/subway/` is original to this repository. It is ported from an earlier, unpublished
design sketch made by the same project, and contains no third-party code. The sketch's made-up
study, its invented row values and lists of terms, its workflow notes and its page chrome were
not carried over; the view reads only the study object and the replay, and its station texts
were rewritten in general terms.

## The flow chart view (`views/flow/`)

`views/flow/` is original to this repository. It is ported from an earlier, unpublished
design sketch made by the same project, and contains no third-party code. The sketch's made-up
study, its invented row values and lists of terms, its workflow notes and its page chrome were
not carried over; the view reads only the study object and the replay, and its card texts were
rewritten in general terms.

## The factory view (`views/factory/`)

`views/factory/` is original to this repository. It is ported from an earlier, unpublished
design sketch made by the same project, and contains no third-party code. The sketch's made-up
study generator, its own replay and clock, its invented row values, its workflow notes and its
page chrome were not carried over; the view reads only the study object and the replay, and its
station texts were rewritten in general terms. A few small pure helpers were copied from
`views/subway/`, as comments there and here say.

## The Christmas tree view (`views/tree/`)

`views/tree/` is original to this repository and contains no third-party code. It was written
for this repository, not ported from anything. Three small pure helpers (a string hash, a count
of sorted values up to a limit and the table order) and the table label rule are copied from `views/subway/`, which
is also original here; comments in `views/tree/world.js` say so. The view reads only the study
object and the replay.

## The vendored datasim study (`vendor/datasim/0.1.0/`)

`vendor/datasim/0.1.0/prebuilt.json` and `vendor/datasim/0.1.0/LICENSE.md` are copied unchanged
from datasim's public repository (datasim is now sim.data, https://github.com/jwildfire/sim.data), tag v0.1.0, under the
Apache License, Version 2.0. `vendor/datasim/0.1.0/SOURCE.md` gives the commit, the path of each
file at that commit and its sha256; `test/vendor.test.js` checks that the files still match.
The study in `prebuilt.json` is simulated.

The adapter (`adapter/datasim.js`, its work in `core/datasim.js`) that reads it is original to this repository.

## The simulated test study (`test/fixtures/tiny-portfolio-study/`)

Made for this repository with sim.data 0.5.0 (https://github.com/jwildfire/sim.data, commit
0dd5773f63411af83c1f7435bdfa8b41d8f64521) and written with study.portfolio's own functions
(https://github.com/jwildfire/study.portfolio), both Apache-2.0. `make.R` there gives the seed,
the settings and the steps. The adapter that reads it (`adapter/portfolio.js`) is original to this
repository.

## The homepage's look (`vendor/rainbow-hex/`, `vendor/fonts/`)

The homepage (`index.html`, `index.css`) is styled with rainbow-hex, the look sim.data's site uses.

- `vendor/rainbow-hex/rainbow-hex.css`, `rainbow-hex-tokens.css`, `hex-mark.svg` and `LICENSE` are
  copied unchanged from rainbow-hex (https://github.com/jwildfire/rainbow-hex), version 1.1,
  commit c68361e42652371bf28d3130cd576eb4439d3a05, under the MIT License.
- `vendor/fonts/` holds three Latin font files (Instrument Sans, Instrument Serif regular, IBM Plex
  Mono medium) and their license texts, copied unchanged from the Fontsource npm packages, version
  5.3.0, by way of sim.data's site, which carries the same files. They are under the SIL Open Font
  License 1.1.
- Each folder's `SOURCE.md` gives the source, what was not copied (for rainbow-hex, the Google Fonts
  link its README suggests; for the fonts, the faces this page does not use), what uses each file,
  and each file's bytes and sha256; `test/vendor.test.js` checks
  that the files still match.

`index.css` adapts some rules from sim.data's site (`site/assets/site.css`, Apache-2.0, by the same
author), as of sim.data commit 0ed735331741df8a1441743927c504aa9096b661: the header's faded
honeycomb band (whose mask itself comes from rainbow-hex's `.hexband.fade`), the three
`@font-face` declarations (paths changed from `../vendor/` to `vendor/`), the dark-scheme accent
and band values, and the repository link's hover. The rest of `index.css` is original to this
repository.

## Table names

The study object keeps the raw table names of the data it is given; nothing here invents them.

- The 23 tables datasim writes come from datasim's public repository
  (now sim.data, https://github.com/jwildfire/sim.data, tag v0.1.0). datasim names them `Raw_<name>`
  (`Raw_AE`, `Raw_SUBJ`, `Raw_ENROLL`, ...), and the adapter keeps those names. The palette in
  `core/palette.js` lists the same 23 tables by their short names (`SUBJ`, `ENROLL`, ...; `Raw_AE`
  as it is).
- The palette and the classic city also accept datasim's `Raw_` names and event types: a `Raw_` table with no entry of its own uses the entry without the prefix, and datasim's event types `ae`, `entry`, `query`, `datachg`, `pd` and `lab` use the lane of `adverse_event`, `data_entry`, `data_query`, `data_change`, `deviation` and `lab_panel`.
- The palette also lists two planned tables, `BURDEN` and `SDRWORKLOAD`, that datasim v0.1.0
  does not write.
- Studies that study.builder builds (with gsm.datasim) also have `EG` (ECG) and `QS`
  (questionnaire) raw tables. The study.builder adapter names every raw table `Raw_<id>`, as datasim
  does, and the palette gives `EG` and `QS` colors of their own.

## Portfolio

The drawings, styles, calendar and layout under `portfolio/` adapt the corresponding
top-level files from [Sim Study at 66591a7](https://github.com/jwildfire/sim.study/tree/66591a76af5e7c6267b07d1d4117b5a25bac89a4)
under Apache-2.0. The collection takes prepared data from its host. The single-study
town uses Classic's geometry and replay. The art is original procedural drawing.

The portfolio page under `demo/portfolio/` is original to this repository. No code was copied for
it. Its record builder takes the idea of counting a daily series from each study (cumulative
enrollment, open sites, events, and the latest review's flags) from Sim Study's
`portfolio-data.js` and `portfolio-host.js` at the same commit, and writes it anew for made-up
studies generated in the page.
