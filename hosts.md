# Outside hosts

Every host outside the browser or machine running it that this repository, its tests or its CI
touch, and why.

## At run time (the pages)

None. `index.html` and `demo/index.html` load only their own files from the same origin. Their
content security policy (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'
data:; ...`) makes the browser refuse anything else. No outside fonts, analytics, trackers or
network calls. The views, core and the adapter make no network calls and use no storage.

The homepage's look is rainbow-hex: its stylesheets (`vendor/rainbow-hex/`), its mark and its three
typefaces (`vendor/fonts/`) are copied into this repository and served from the site itself, not
from Google Fonts or any CDN. For the fonts, `index.html`'s policy adds `font-src 'self'` and
nothing else.

The one request a page makes for data: the demo (`demo/demo.js`) fetches
`vendor/datasim/0.1.0/prebuilt.json` from its own origin, without credentials, and hands it to the
adapter. For that, `demo/index.html`'s policy adds `connect-src 'self'` and nothing else; every
other directive is unchanged. No new host.

Where the pages are served from:

| Host | Why |
|---|---|
| `<owner>.github.io` | GitHub Pages serves the site once `pages.yaml` deploys it: the two pages, `core/`, `views/`, `demo/`, `adapter/`, `vendor/` (the vendored datasim study, the homepage's rainbow-hex stylesheets and its fonts), the made-up fixture, `LICENSE`, `NOTICE` and `PROVENANCE.md`. |

Each page's link-share tags (`og:image` and the rest) name `share.png` on that same Pages address.
The pages never load it themselves; a chat or social app that shows a preview of a shared link
fetches it from there. `tools/share-image.js`, which remakes it, talks only to a local server.

## At test time

None. `node --test test/*.test.js` reads files from the repository only (the datasim tests read
the vendored `prebuilt.json` from disk). There are no dependencies to
install.

## In CI (GitHub Actions)

Both workflows run on GitHub-hosted runners (`ubuntu-latest`) and use only actions published by
GitHub under `github.com/actions`. No other actions, no secrets, no `pull_request_target`, no
self-hosted runners, no package installs.

| Host | Used by | Why |
|---|---|---|
| `github.com`, `api.github.com`, `codeload.github.com` | every job | The runner fetches the workflow's actions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`) and `actions/checkout` fetches this repository. Action downloads go through `api.github.com`, which redirects to `codeload.github.com`. |
| GitHub's Actions service hosts (`*.actions.githubusercontent.com`, `pipelines.actions.githubusercontent.com` and the like) | every job | The runner talks to the Actions service: job logs, status, the job token. |
| GitHub's release downloads for Node (`github.com/actions/node-versions` releases, served from `objects.githubusercontent.com` or `release-assets.githubusercontent.com`; `nodejs.org` as `setup-node`'s fallback) | `check.yaml`, job `views-check` | `actions/setup-node` installs Node 22 when the runner's tool cache does not already have it. |
| GitHub's artifact storage (Actions results service, backed by `*.blob.core.windows.net`) | `pages.yaml`, job `deploy` | `actions/upload-pages-artifact` uploads the site as an artifact (through `actions/upload-artifact`), and `actions/deploy-pages` hands it to Pages. |
| GitHub Pages (`*.github.io`) | `pages.yaml`, job `deploy` | Publishes the site. The job's OpenID Connect token (`id-token: write`) proves the deployment came from this workflow. |

The exact service hostnames behind GitHub Actions are GitHub's to change; GitHub publishes them
in its documentation on communication between self-hosted runners and GitHub. Nothing in this
list is chosen by this repository except the five actions named above.

## On a developer's machine

`README.md` suggests `python3 -m http.server` to serve the demo locally. That serves on the
local machine only and fetches nothing.
