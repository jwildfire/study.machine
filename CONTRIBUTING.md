# Contributing

## Contribute a view

A view is one folder, `views/<id>/`, that draws a simulated study as of any day the host page
picks. This section says what a view must do, the rules its source keeps, and exactly what a
pull request that adds one must include. The tests check most of it.

All data must be simulated. Never put real patient, site or study data in a view, its tests, its
previews or the pull request text. The study in `vendor/` and the one in
`test/fixtures/tiny-portfolio-study/` are simulated by sim.data, and the other two test fixtures are
made up; use those.

### The view contract, in brief

The full contract is `core/contract.js`; the README section "The view contract, in short" shows
its shape. In brief:

- `views/<id>/index.js` exports `meta = { id, name, pixel, version }` and
  `mount(el, study, options)`.
  - `id` is the folder's name: lower-case letters in words joined by single dashes
    (`ae-heat-map`), with no digits, since `views/index.js` imports `./<id>/index.js` and the
    import rule below allows only letters and dashes. It must not be taken, and its camel-case
    form (the import name in `views/index.js`) must not be a reserved word or a name
    `views/index.js` already declares.
  - `pixel` is `false` for a vector view laid out at 960 x 600, `true` for pixel art drawn at
    480 x 300 and shown at 2x.
  - `version` is `CONTRACT_VERSION` from `core/contract.js`.
- `mount` draws into `el` only (usually on a stage from `core/stage.js`) and returns a handle:
  - `setDay(day)`: draw the study as of the end of that day. Days may come in any order, so the
    picture for a day depends on that day alone.
  - `follow(participantId)`: highlight one participant, or `null` for no one.
  - `select(target)`: the host says which site or department is selected, as
    `{ kind: 'site' | 'department', id }`, or `null` for none. Mark it if the view draws it;
    otherwise, and for any other kind or an unknown id, do nothing. `checkHandle` asks every
    handle for it. (`mountView` gives a handle without one a `select` that does nothing, but the
    per-view tests mount the view directly, so a new view writes its own.)
  - `on('select', fn)`: tell the host what a person clicked, as `{ kind, id }`; returns `off()`.
    `setDay`, `follow` and `select` never send `select`.
  - `destroy()`: remove everything the view added and stop every timer and listener.
- The view reads only the study object (`core/study.js`) and the replay (`core/replay.js`). It
  must work on three studies, whose tables have other names and columns: the vendored sim.data
  study, the made-up fixture (`test/fixtures/tiny-study.js`), and the made-up study.builder
  fixture (`test/fixtures/tiny-built-study.js`) through `adapter/studybuilder.js`, which is the
  shape a host gives a study that study.builder built (Sim Study's CDISC pilot study, say): raw
  tables named `Raw_<id>`, each with `event_id` and `row_dt`, and events the adapter made from the
  dated rows. Look tables and columns up by name and skip what is missing.
- The view must also keep to what the tests' stand-in document has (`test/helpers/fake-dom.js`):
  `appendChild`, `insertBefore`, `removeChild`, `textContent`, attributes, `style.setProperty`
  and listeners, not `remove()`, `append()`, `classList`, `closest()` or `contains()`. Remove a
  node with `if (node.parentNode) node.parentNode.removeChild(node)`.

### The rules a view's source keeps

`test/hygiene.test.js` holds every file in `views/` to these rules:

- No network or storage: no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`,
  `sendBeacon`, `localStorage`, `sessionStorage`, `indexedDB` or cookies.
- No code from strings: no `eval`, `new Function`, string timers or dynamic `import()`.
- No HTML strings: no `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write`. Make
  elements with `createDom` from `core/dom.js`, and put text from data in as text.
- Touch only `el` and what the view made: no global `document`, `window` or `globalThis`, no
  document-level queries, and nothing set on the window.
- No element ids and no `style` attributes: a view may be mounted twice on one page. Use classes,
  and `style.setProperty` for computed values.
- Imports are fixed relative paths: `./<file>.js` or `./<folder>/<file>.js` inside the view's
  folder, or `../../core/<module>.js`. Nothing else.
- A `/** ... */` comment directly above every `export const`, `export function` and
  `export class` in every module of the view other than `index.js`.
- No local home-directory paths in any file.

Beyond the tests, by convention: the same comment above the exports of `index.js`, file names in
lower-case letters and dashes, every CSS selector scoped with a `.sm-<id>-` class, no `@import`
or `url(...)` in the stylesheet (except `data:` images), and colors named in a legend or label.

These rules are a lint, not a sandbox. They catch honest mistakes; code written to get around them
can get past them. And `node --test` runs every view in Node, with the full rights of whoever runs
it. So read every file of a view before you run the tests on it, and a maintainer reads every file of a
proposed view before running the tests or merging. In the browser, the pages' content security
policy stops network calls to other sites, but it does not stop a page from navigating away or
opening a WebRTC connection.

### What a pull request adding a view includes

1. `views/<id>/`: `index.js`, any other modules, and the stylesheet `<id>.css` if the view has one.
2. `views/index.js`: an `import * as <name> from './<id>/index.js';` line after the others, and
   `Object.freeze({ view: <name>, css: '<id>/<id>.css' })` (or `css: null`) at the end of `VIEWS`.
   `<name>` is the id in camel case.
3. `index.html`: a card for the view at the end of the preview list, in the same order as
   `VIEWS`, in the same form as the others: a link to `demo/?view=<id>`, a `<picture>` whose
   `<source media="(prefers-reduced-motion: reduce)">` names the still, and an `<img>` of the
   GIF with `width="480" height="300"` and one sentence of alt text.
4. `demo/previews/<id>.gif`: an animated GIF, 480 x 300, a few seconds of the view playing in the
   demo, and `demo/previews/<id>.png`: a still PNG, 480 x 300. Record them from the demo with any
   recorder. `test/front-page.test.js` checks that both are there and are a GIF and a PNG.
5. `README.md`: a row for `views/<id>/` in the table under "What is here", after the last view's
   row (`views/tree/` today) and before the `views/index.js` row.
6. `PROVENANCE.md`: a section for the view, after the other views' sections: original to this
   repository, or ported or copied from where, under which license, and what was changed.
7. `test/<id>.test.js`: tests in the style of the other per-view tests: at least that `meta`
   passes `checkView`, that `VIEWS` lists the view with its stylesheet, and that on both fixtures
   and on the vendored study the handle passes `checkHandle`, a day looks the same however it was
   reached, `setDay`, `follow` and `select` send no `select`, and `destroy` empties the element.
   Use `test/helpers/fake-dom.js` for the document.
8. `test/hygiene.test.js`: add `'<id>'` to the list of view folders in the test "views keep the
   same rules as core".
9. `test/embed.test.js` counts the views: raise `assert.equal(list.length, 6)` by one, and the
   word "six" in that test's name ("listViews gives six frozen entries that match the views").

Optional but welcome: a short README section on the view, like the other views have, and the
view's name added where the README and the demo text list the views.

### Run the tests

A recent Node; nothing to install. From the repository's top folder:

```sh
node --test test/*.test.js
```

Every test must pass. Besides the view's own tests, three run every view in `views/index.js`:
`test/embed.test.js` mounts it through `mountView` and checks its handle;
`test/select.test.js` passes every kind of target to `select`, including ones the view does not
know, and checks that it sends nothing back and that `destroy` empties the element; and
`test/studybuilder.test.js` mounts it on the study.builder fixture, moves it across every day,
selects a site and destroys it.

Then open the demo on the view (`demo/?view=<id>`, served as the README's
"Running the demo" says) and look: it draws, the day slider changes it, going back to a day gives
the same picture, and clicking a mark follows that participant.

### Made with Sim Study's /sim.study.viz (experimental)

Sim Study (https://github.com/jwildfire/sim.study) has an experimental Claude Code skill,
`/sim.study.viz`: it is new, and how it works may change. It makes a view from a plain-language
prompt in a local playground and serves it on your own computer, where its host page tries the
view on sim.data's example study and on Sim Study's CDISC pilot study (through
`adapter/studybuilder.js`). Its `contribute <id>` command prepares the files above in a new folder of the
playground each time: the view's files, `test/<id>.test.js`, the lines for `views/index.js`,
`index.html`, `README.md` and `PROVENANCE.md`, and a `CHECKLIST.md` that follows this section and
lists every file. It writes files only. You read the view's code, make the previews, copy the
files into your own fork, run the tests and open the pull request yourself. Its source check
follows `test/hygiene.test.js` and is stricter, but it too is a lint: read the view all the same.
