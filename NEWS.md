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
