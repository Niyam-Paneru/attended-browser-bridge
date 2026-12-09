# Verification record

## What was checked

The brief: make this repository a complete public portfolio demo with a local form/server, a response timeout after a successful write, result verification, duplicate prevention, a clear timeline, meaningful failure tests, easy setup, a short demo, zero cost, and verifiable claims.

The recorded checks below use **Node 24.22.3, Linux x64, Playwright 1.62.1, and Chromium 158.0.8127.0**. The evidence is a dated snapshot; it is not a claim that remote CI or another operating system passed.

| Requirement | Executable check | Recorded evidence |
| --- | --- | --- |
| Local form and HTTP server | `npm start`; browser opens and submits the rendered form | [UI run](evidence/ui.json) |
| Successful save followed by actual timeout | Real service save/flush, delayed response, client deadline and abort; assert saved event precedes timeout | [HTTP run](evidence/demo.json), `test/demo-server.test.js` |
| Verify the exact result | Separate GET must match operation ID and normalized summary; 201 alone is unresolved | [HTTP tests](evidence/tests.txt), [UI run](evidence/ui.json) |
| Prevent blind replay | Same ID blocks a second target dispatch before and after verification | [HTTP run](evidence/demo.json) |
| Service duplicate defense | Eight additional identical direct POSTs retain the original receipt and one ticket; changed summary conflicts | `test/demo-server.test.js`, [test output](evidence/tests.txt) |
| Recover after a real process crash | Kill Node with SIGKILL after the observed save but before the caller gets its response, restart against the same data directory, reconcile | `test/demo-process.test.js`; PID/origin/count receipt in [test output](evidence/tests.txt) |
| Useful event timeline | Ordered sequence IDs, timestamps, event sources, target counts and raw evidence download | [UI run](evidence/ui.json), [recording evidence](media/recording.json) |
| Failure behavior | Readback outage/mismatch/absence, rejection, pre-save disconnect, payload conflict, concurrent attempts/readbacks, corrupt operation/resolution, injected ledger write failures, mismatch-injection collisions, wrong origin/Host, bad bodies | [63 behavior tests](evidence/tests.txt) |
| Actual native browser adapter | Real form interaction and one-shot intercepted relay; grant, freshness, navigation and restart scenarios | [14 scenarios / 22 workers](evidence/native-browser.json) |
| Easy setup | Clean source checkout runs `npm start`, `npm test`, and `npm run demo` without dependency installation | See clean-package check below |
| Short demonstration | Real browser frames encoded into GIF/WebM, with observed receipt and media hashes | [Recording](media/demo.webm), [recording evidence](media/recording.json) |
| Zero incremental service cost | Node built-ins for the app/tests; no remote runtime APIs; CircleCI pipeline parameter defaults false | `package.json`, `.circleci/config.yml`; browser run records zero external resource requests |

The UI run contains **9 browser checks**. The native-form run expects **5 received POSTs, 3 saved tickets, 1 rejection, and 0 duplicate target POSTs** across its separate scenarios. These are different fixtures, not counts to combine with the one-ticket interactive demonstration.

## Reproduce

No dependency installation is necessary for these checks:

```sh
npm test
npm run demo -- demo-evidence.json
```

Optional real-browser checks:

```sh
npm ci
npx playwright install chromium
npm run test:ui -- ui-evidence.json
```

Run `npm run demo:browser -- native-browser-evidence.json` for the native-form suite. `CHROMIUM_PATH` selects an existing compatible Chromium. The checked-in evidence was generated with that override: the usual Playwright browser download was blocked by the verification environment’s network policy, so Chromium 158.0.8127.0 was obtained from the pinned `@sparticuz/chromium@158.0.1` npm distribution in temporary tooling outside this repository. The app has no dependency on that package; no browser binary or temporary tooling is committed. The normal Playwright browser-download path was not verified in this environment.

## Source identity and exact package

`demo/source-identity.mjs` records SHA-256 hashes of every file in `src/`, `demo/`, `examples/`, and `test/`, plus the package manifest and lockfile. Generated media/evidence and Markdown are excluded to avoid hashing a file into itself. The evidence also records the Git commit, when available. A later commit containing only documentation or generated evidence can have the same executable source hashes.

To check the executable source identity of this checkout:

```sh
node --input-type=module -e "import { sourceIdentity } from './demo/source-identity.mjs'; console.log(sourceIdentity().sha256)"
```

Compare that value to `source.sha256` in the HTTP, UI, and recording JSON. Each also contains the full per-file mapping. The native harness records its runtime and scenario outputs; the clean-package check ties its run to the same frozen source.

The final clean-package and fresh-context review results are recorded in [release checks](evidence/release-checks.md). They supplement execution; they do not replace the assertions or business readback.

## Limits

- The separate HTTP readback is trustworthy within this synthetic local fixture; it is not a separately operated third-party service or human approval.
- One running service owns a retained, trusted local data directory. New IDs and new/deleted directories do not retain the same deduplication boundary.
- Linux process termination/restart was tested. Power loss, Windows/macOS execution, network filesystems, distributed concurrency, or malicious storage modification were not tested.
- The interactive form uses a synthetic grant. Core and native-browser tests challenge expiry, stale snapshots, origin/action mismatch, and changed page state; there is no real user login or production approval service.
- Local tests and a recorded demo do not establish the behavior of arbitrary websites or a private browser product.
- Remote CI and deployment are intentionally not required. CircleCI is opt-in and was not used for these results.

Primary API references: [Node HTTP request destruction and timeout semantics](https://nodejs.org/api/http.html#requestdestroyerror) and [Playwright route.fetch retry/redirect controls](https://playwright.dev/docs/api/class-route#route-fetch). Runtime behavior is checked by the included tests rather than inferred solely from those documents.
