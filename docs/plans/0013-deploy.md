# Implementation plan — issue #13 "Deploy to GitHub Pages"

## What the ticket asks for

- [x] Every push to `main` builds the site and deploys it to GitHub Pages with
      the official Pages actions, the permissions they need, a concurrency group
      and the `github-pages` environment. It can also be dispatched by hand, and
      the checks still run on every push and pull request.
- [x] The site is served from the repository name,
      `https://iphsiibl.github.io/CodeTint/`, and every URL the page, the worker
      and the service worker ask for resolves from `/CodeTint/`: each grammar
      wasm, each query file, the Prettier modules, the binding's own wasm, the
      JS and CSS bundles, `sw.js` and its precache list.
- [x] The local test path drives the built site at the same sub-path, so the
      browser suite does not pass against a layout the deployment will not
      serve. A unit test inspects the built `dist/` and the workflow.
- [x] The plan and README say what the first real deployment still has to
      prove, and that none of it can be proved before the integration branch is
      pushed to `main` and the workflow runs.
- [ ] https://iphsiibl.github.io/CodeTint/ opens, completes one
      paste-to-analysis cycle and resolves every asset. This needs the first
      push to `main` with Pages enabled; it is deliberately not attempted here.
      See _What only the first push can prove_ below.

## Measured facts that shape the work

- GitHub Pages serves a project site from `/<repository>/`, not from the origin
  root. A relative base (`base: './'`, what the build used before this ticket)
  would resolve assets against whatever path the page was opened from; with
  share links that is still `/CodeTint/`, but it is not a guarantee, and the
  page's own scripts would not be pinned to the deployed path either. The base
  has to be an absolute `/CodeTint/`.
- `vite preview` loads `vite.config.ts` with `command: 'serve'`, so a base that
  is only set for `command === 'build'` would leave the e2e server serving a
  `dist/` that asks for `/CodeTint/…` from `/`. The base is therefore the same
  for dev, build and preview. Vite prints the dev URL as
  `http://localhost:5173/CodeTint/` and the preview URL as
  `http://127.0.0.1:4173/CodeTint/`.
- The dev asset middleware was mounted at `/codetint/`; with the base in front
  of every request the browser asks for `/CodeTint/codetint/…`. The mount moved
  to `${SITE_BASE}codetint/`, verified by serving a TypeScript grammar and an
  authored query from the dev server.
- Every asset is emitted at `dist/<served path>` (for example
  `dist/codetint/wasm/typescript.wasm`), and Pages serves `dist/` at
  `/CodeTint/`, so `/CodeTint/codetint/wasm/typescript.wasm` is the same file.
  This is why the build's asset layout needs no change: only the base does.
- The service worker already resolves its precache list against
  `self.registration.scope`, and `src/main.tsx` registers it with
  `new URL('sw.js', document.baseURI)`, and the worker derives the asset base
  from `location.href`. All three become `/CodeTint/`-relative for free; there
  is no absolute `/` in the app to rewrite.
- `dist/sw.js` precaches six URLs (`./`, `./index.html`, the JS and CSS
  bundles, the Vite browser-external stub and the worker chunk). All six are
  relative and resolve under `https://iphsiibl.github.io/CodeTint/`; the
  runtime-asset cache is told apart by `absolute('codetint/')`.
- The bundler still emits its own copy of the binding's wasm; the build plugin
  deletes it and ships `codetint/wasm/web-tree-sitter.wasm` instead, handed to
  the binding as bytes. The test checks the duplicate is absent and the mapped
  file is byte-identical.
- `npm run build` takes about 1.6 s here. A production page bundle is 260.8 kB
  (81.5 kB gzip), the worker 97.1 kB, the CSS 8.9 kB, the binding wasm 210.7 kB,
  the grammar wasm files 5.6–1,445.6 kB, and the four Prettier parts total
  1.53 MB.
- A build run from inside Vitest inherits `NODE_ENV=test`, which produces an
  unminified bundle (484 kB rather than 260.8 kB). The deployment test forces
  `NODE_ENV=production` so it inspects the artefact CI actually uploads.

## The work

1. `config/site.ts` — new. `REPOSITORY = 'CodeTint'` and `SITE_BASE =
   '/CodeTint/'`, the one place the deployed path is written down. The build,
   the Playwright config and the tests import it, so they cannot disagree.
2. `vite.config.ts` — `base: SITE_BASE` for dev, build and preview; the dev
   asset middleware moves to `${SITE_BASE}codetint/`. The emitted files and the
   generated `sw.js` are unchanged: they were already path-relative.
3. `.github/workflows/ci.yml` — extended rather than duplicated. The `check` job
   keeps every existing step and gains `npm run build` before `npm test`, so the
   deployment test inspects a real build and "the build passes in CI" is a step
   of its own. A `deploy` job runs only from `main` when the event is not a pull
   request, needs `check`, and uses `actions/configure-pages@v5`,
   `actions/upload-pages-artifact@v3` with `path: dist`, and
   `actions/deploy-pages@v4`. It carries `pages: write` and `id-token: write`,
   the `github-pages` environment (URL from the deployment step's `page_url`), a
   job-level `concurrency: pages` group that does not cancel an in-flight
   deployment, and `workflow_dispatch` was added to the triggers. A top-level
   `ci-${{ github.ref }}` group cancels superseded runs of the same branch.
4. `tests/deploy.test.ts` — new. Builds `dist/` in `beforeAll` and asserts the
   page's every `src`/`href` is absolute under `/CodeTint/`; every entry of
   `config/assets.ts` is emitted byte-identical; the worker chunk is emitted and
   the duplicate binding wasm is not; `sw.js` precaches only relative URLs that
   resolve to files under the deployed base. It parses the workflow with `yaml`
   (new devDependency, so the file is read as YAML rather than grepped) and
   asserts the triggers, the checks, and the deployment's needs, guard,
   permissions, environment, concurrency, action versions, artefact path and
   step id.
5. `playwright.config.ts` — `baseURL` and the preview readiness URL are the
   deployed base on the local port. `e2e/helpers.ts` opens `./`, and the
   malformed-share-link test opens `./#s=…`, so the whole suite runs at
   `/CodeTint/`.
6. `e2e/deploy.spec.ts` — new. Over HTTP against the built preview: the page
   opens at the base; `document.baseURI` and every script/stylesheet URL are
   under it; every `ASSETS` path returns 200 with the source file's bytes; the
   service worker's scope is the base and every precache URL returns 200.
7. `README.md` — the #13 bullet, the deployment section with the URL, the
   one-time Pages setting and the first-push caveat, the dev URL (now
   `/CodeTint/`), and #13 removed from "Still to come".
8. `docs/plans/0013-deploy.md` — this file.

## What it measured

`tests/deploy.test.ts` (nine tests) builds the site and checks the artefact:
`dist/index.html` references only `/CodeTint/…`; all 26 `ASSETS` entries exist
and match their source bytes; `assets/codetint.worker-*.js` exists and no
`assets/web-tree-sitter-*.wasm` does; the six precache URLs resolve to files
under `https://iphsiibl.github.io/CodeTint/`. The same file asserts the workflow
structure as parsed YAML.

`e2e/deploy.spec.ts` makes the same claims over HTTP on the built preview at
`http://127.0.0.1:4173/CodeTint/`: the page path is `/CodeTint/`, the loaded
scripts and styles are under it, every runtime asset returns 200 with the
source bytes and content type, the service-worker scope is `/CodeTint/`, and
every precache URL returns 200.

The dev server was checked by hand at `http://127.0.0.1:5193/CodeTint/`: the
page, `/CodeTint/src/main.tsx`, `/CodeTint/codetint/wasm/typescript.wasm` and an
authored query all returned 200 with the expected content types. The preview
server was checked at `http://127.0.0.1:4193/CodeTint/`: the page, `sw.js`,
a grammar, a Prettier part and a query all returned 200.

## What only the first push can prove

The live site itself. Opening `https://iphsiibl.github.io/CodeTint/`,
completing one paste-to-analysis cycle there and seeing every asset resolve
needs the integration branch (`spec/0001-codetint-v1`, including the degradation
policy #11) merged to `main` and pushed, the Pages workflow to run, and the
repository's **Settings → Pages → Build and deployment → Source** to be set to
**GitHub Actions**. None of that is done by this ticket: it does not push, does
not dispatch the workflow and does not deploy. Everything below that line — the
base path, the artefact layout, the worker and precache URLs, and the workflow's
shape — is proven locally against the production build; the first push is the
only step left, and it is a maintainer's.
