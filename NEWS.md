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
