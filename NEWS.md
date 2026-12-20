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
