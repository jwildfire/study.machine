# study.machine

Views that replay a simulated clinical study day by day, behind one small contract.

A study (sites, participants, events and the raw tables those events wrote) goes in.
A view draws it on a fixed 960 x 600 stage as of any day you pick, forwards or backwards.
The host page owns the clock, the play controls and a side panel; a view owns only its stage.

All study data in this repository is made up.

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
| `core/follow-panel.js`, `core/follow-panel.css` | A panel that follows one participant: facts, timeline, selected event with its rows, and a row tally. |
| `core/index.js` | The public API in one import. |
| `views/classic/` | The classic city view: Sim Study's isometric city, ported to the contract (see `PROVENANCE.md`). |
| `views/index.js` | The list of views a host offers. |
| `demo/` | A host page: view picker, clock, stage and follow panel, playing the test fixture. |
| `index.html` | The landing page, linking to the demo. |
| `test/` | Tests, and a tiny hand-written study used by them (`test/fixtures/tiny-study.js`). |
| `.github/workflows/` | CI (`check.yaml`, job `views-check`: the tests on Node 22) and the Pages deploy (`pages.yaml`). |
| `hosts.md` | Every outside host the repository or its CI touches, and why. |
| `PROVENANCE.md` | Where the classic city comes from, which lines, and what changed. |

## The view contract, in short

```js
// views/<name>/index.js
export const meta = { id: 'classic', name: 'Classic city', pixel: false, version: 0 };
export function mount(el, study, options) {
  // draw into el only
  return {
    setDay(day) {},          // draw the study as of that day, in any order
    follow(participantId) {},// highlight one participant, or null
    on(type, fn) {},         // 'select' with { kind, id }; returns off()
    destroy() {},            // remove everything, stop every timer and listener
  };
}
```

See `core/contract.js` for the full rules.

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

## Running the demo

The demo page lives in `demo/`. It plays the made-up test fixture with the classic view, a
clock (play, pause, 1, 7 or 30 days a second, a day slider and jump to a day) and the follow
panel. Clicking a site follows its first participant; picking a participant or an event in the
panel outlines their site in the city.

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
arithmetic, the DOM helper's refusals, the follow panel's logic and DOM, and the classic view's
layout, lit buildings, hit test and mount contract, using a tiny stand-in document and a
recording canvas instead of a browser. Source checks hold core, the views, the demo, the pages
and the workflow files to the rules below.

## Rules the code keeps

- Views and core modules touch only the element they are given.
- No network, storage, cookies, `eval`, `new Function`, string timers or dynamic imports.
- Text from data goes in as text, never as HTML.
- No ids, no globals, no document-level queries: a view can be mounted several times on one page.
- Every HTML page carries a strict content security policy and has no inline script or style.

## License

Apache-2.0. See `LICENSE` and `NOTICE`. The classic city is ported from Sim Study under the same
license; `PROVENANCE.md` records the source and the changes.
