# study.machine 0.4.0

- New adapter for studies that study.portfolio keeps as a folder of tables: `readPortfolioStudy(index,
  readTable, options)` in `adapter/portfolio.js`, exported as `./adapter/portfolio`. Give it a study's
  parsed `index.json` and a function that returns a file's text; it returns a study all six views
  draw. It fetches nothing itself.
- It reads one snapshot's raw tables, checks every file against the index (size, sha256, columns and
  rows) and refuses one that differs in a sentence that names it. The folder layout
  (`study.portfolio/index/1`) is provisional, and any other format is refused.
- It reads at most 5,000,000 values (rows times columns) in a table, and 750,000 rows and 10,000,000
  values in all.
- An event id may have at most 16 parts, since the time to place one goes by the square of them.
- The study shows what the database held on the snapshot's date. Anything not entered by then is left
  out, a death included.
- The datasim adapter's work moved to `core/datasim.js` so that both can use it. `adapter/datasim.js`
  exports the same names and gives the same studies.
- A site opens on the day it was entered, and vital signs and responses take their visit's date: the
  adapter has no rule for their own dates, which never changed anything for sim.data's tables.
- No change to the views, the demo or the pages. The site's copy of `core/` and `adapter/` also gets
  the two new files, `core/datasim.js` and `adapter/portfolio.js`.

# study.machine 0.3.5

- Classic city: a site that enrolls far more than its share no longer rises out of the top of the picture, so its roof and label stay whole. When the tallest building would not fit, every floor stands for a few more participants; studies whose buildings already fit look the same as before.

# study.machine 0.3.4

- Risk colors are back on site roofs in the classic city. A site's roof is green, amber or red by
  its risk flag on the day shown, as in Sim Study, and light gray (`#cfcfcf`) before its first
  review, or when the study says nothing about flags. Going back in time shows the earlier color.
  The flag is also said in words: each site's key reads "..., red flag" and the status line (the
  canvas's text for a screen reader) adds "Site flags: 1 red, 2 amber."
- The study object gets one optional field: a site's `flags`, a list of `{ day, flag }` in rising day
  order, with `flag` one of `green`, `amber`, `red` or `null` (a review with no result). A study
  without it is valid and draws as before. `validateStudy` checks it; `siteFlagAt(site, day)` and
  `SITE_FLAGS` are exported from `core`.
- The study.builder adapter fills it from the monthly reviews when the opened study has
  `at(date)`: a site's flag is its worst absolute `Flag` over its site metrics (not the risk score),
  at most 2, from the review's day. This is Sim Study's own rule. The datasim adapter has no
  reviews and gives none, so this site's own demo, which plays a sim.data study, keeps gray roofs.
- The other five views are unchanged.

# study.machine 0.3.3

- A link-share picture. When a link to the site is shared in a chat or a social app, the preview
  now shows `share.png`: a 1200 x 630 picture of the portfolio atlas, captured from the real page
  at turn 600, with the name "study.machine" and the line "Simulated clinical studies, replayed day
  by day". The studies in it are the made-up ones the portfolio page generates.
- The home page, the demo and the portfolio page each carry a `description` and the link-share
  tags: `og:type`, `og:site_name`, `og:title`, `og:description`, `og:url` (the page's own
  address), `og:image` (the full address of `share.png`), its width, height and alt text, and
  `twitter:card` (`summary_large_image`). The pages never load the picture themselves; each page's
  content security policy is unchanged.
- The Pages workflow now copies `share.png` into the site. Nothing else in it changed.
- `tools/share-image.js` remakes the picture in headless Chromium from a local server, and keeps
  only the chunks a PNG needs (no text, time or color-profile chunks).
- No change to the six views, `core/`, `portfolio/` or `adapter/`.

Checked: `node --test test/*.test.js` passes. New tests check that each of the three pages has
every tag once, with its own address, the full image address, 1200 and 630, and
`summary_large_image`; that `share.png` is a PNG of exactly 1200 x 630 (read from its header),
under 1 MB, with no text chunks; and that the Pages workflow copies it. They failed before the
change and pass after. The site was assembled as the Pages workflow does and each page opened in
headless Chromium at 1280 x 800, with no console errors and no request to another host, and the
tags were read back from the page.

Not checked: how a given chat or social app shows the preview, and the published GitHub Pages
site.

# study.machine 0.3.2

- Portfolio map: each town button now names its study first, at every map size and with any layer
  on. Before, a screen reader heard something else first. On the smallest map the study's name is
  hidden from view, so the button was read as its count ("♟ 12") or its plan line. With a layer
  on, at any size, the rate badge came first ("Enrolled / plan 40%"). With no layer, a study that
  gained people that week was read with its gain first ("+4"). The button now carries its
  own label: the study's name, then its phase, therapeutic area, status, a red or amber flag,
  the counts and the layer's rate. That is what the label and the hover card show.
- No change to how the map looks, to the six views, `core/` or `adapter/`.

Checked: `node --test test/*.test.js` passes. A new test mounts a map with one study and one plan
and checks, with no layer and with two layers, on three days, that each button's label starts with
the study's name, and checks one full label word for word. The portfolio page was opened in
headless Chromium at 1280 x 800 and 390 x 844. Chromium's own accessible name for each of the seven
towns was read at all four map sizes, with no layer and with the enrollment layer. Before the
change 42 of 112 started with the study's name; after it, 112 of 112.

Not checked: a real screen reader, browsers other than Chromium, and the published GitHub Pages
site.

# study.machine 0.3.1

- A portfolio page, `demo/portfolio/`, shows the portfolio entry point from 0.3.0. It has five
  made-up studies and two made-up plans on one calendar, with different start days, phases,
  therapeutic areas and targets. The page owns the clock (play, pause, speed, 30-turn steps and a
  turn slider) and a layer picker. Click or press Enter on a town to enter its city. Back returns
  to the map and puts focus back on that town.
- The studies are generated in the page from fixed seeds, so the page always shows the same
  portfolio. `demo/portfolio/records.js` builds each study and counts its daily series as the
  portfolio README describes. Enrollment is counted by enrollment day, as the city counts its
  sites. The monitoring flags use made-up review cut-offs: amber at 1.25 times the study's rate of
  adverse events and deviations per participant, red at 1.6 times. Nothing is fetched.
- The home page has a seventh card, "Portfolio atlas", with its own preview gif and still. The
  single-study demo links to the portfolio page, and the portfolio page links back.
- The Pages workflow now copies `portfolio/` into the site. Before, the published site did not
  have it.
- No change to the six views, `core/`, `adapter/` or `portfolio/`.

Checked: `node --test test/*.test.js` passes. New tests cover the record builder: it is
deterministic, its studies are valid, and each series runs from day 0 through analysis with counts
that never fall and no flags before the first review. A small hand-made study checks the review
cut-offs exactly. Other new tests start the portfolio page on a stand-in page and check its clock,
its layer picker, that a planned town opens nothing, and that Back leaves no city and returns focus
to the town. The home page's seventh card is checked for its link, gif, still, size and alt text.
The site was assembled as the Pages workflow does and opened in headless Chromium at 1280 x 800
and 390 x 844: seven cards, the portfolio page, play, every layer, entering a city and Back, with
no console errors and no request to another host. Entering a city by wheel zoom and coming back
leaves the map unscrolled, and the next wheel zoom enters the town under the pointer.

Not checked: the published GitHub Pages site, and browsers other than Chromium.

# study.machine 0.3.0

- Add an optional portfolio entry point for a shared calendar, hex map, heat layers and study cities. Hosts supply daily measures and keep their own clocks.

# study.machine 0.2.1

- Flow chart: each raw table's bar now fills against that table's own total at the close of the
  study, not against the largest table. Before, one big table (labs) filled a little and the rest
  stayed slivers; now every bar ends full on the last day. The counts under the bars still give
  the real sizes. The followed participant's part of a bar and the dashed snapshot tick use the
  same per-table scale, so they sit inside the bar where they belong.
- The other views (under the city, subway, factory, tree) are unchanged: their tanks and platforms
  still fill against the largest table.
- `barHeight(count, total)` now takes the table's own total as its second argument.

Checked: `node --test test/*.test.js` passes, with new tests that every non-empty table's bar is full
on the last day, that mid-study heights are rows so far over the table's own total, that the followed
participant's part never exceeds its bar, that the snapshot tick sits at its rows over the table's
total, and that a table with no rows draws empty without an error. The flow chart was also opened in
a real browser on the sim.data study (early, middle and last day) with no console errors.

Not checked: the front page's flow.gif and flow.png previews were not regenerated and still show the
old scale.

# study.machine 0.2.0

- A study.builder adapter, `adapter/studybuilder.js`: `fromStudyBuilder(opened, options)` turns a
  study that study.builder built (gsm.datasim-style raw tables, a snapshot date and a monthly
  history, no event log) into a study object. It makes the events from the dated rows, typed and
  named as the datasim adapter's, so all six views draw such a study with no code of their own.
  Days follow the clock a page playing the built study keeps: day 0 is the first site activation,
  the last day is the snapshot.
- A host can now tell a view what it has selected: `handle.select({ kind: 'site' | 'department', id })`,
  or `null`. Classic outlines the site or department; under the city, subway and factory pin its
  card; flow and tree draw no sites, so nothing changes. It never sends `select` back. `select` is
  now one of the contract's handle methods, and `mountView` adds one that does nothing to a handle
  that has none (`completeHandle`).
- The adapter is a named entry point of the package (`./adapter/studybuilder`).
- The palette gives study.builder's `EG` (ECG) and `QS` (questionnaire) tables colors of their own.

Checked: `node --test test/*.test.js` passes, including new tests for the adapter on a small
made-up study, all six views mounted on it and stepped across every day, and `handle.select` in each
view. The adapter was also run, outside the repository, on a full-size synthetic study that study.builder built: it validated,
ran in well under a second, and every view mounted and stepped through it.

Not checked: there is still no real-browser test in this repository.

# study.machine 0.1.0

First tagged release.

- Six views (classic, under the city, subway, flow chart, factory, Christmas tree) sit behind one contract.
- A host page can now list the views, find one by id, and mount it with one call. `listViews()` also gives
  the stylesheet addresses the page must link.
- The sim.data adapter is a named entry point of the package.
- No view, core or adapter code changed in this release.

Checked: `node --test test/*.test.js` passes, including new tests for the host calls.

Not checked: there is no real-browser test in this repository (Sim Study's browser test covers that
downstream). The views are dark in both page color schemes.
