# Verification record

Latest candidate: [10 December storage-recovery checks](#browser-operation-recovery--10-december-2026). Earlier receipts below remain tied to their original source; they do not attest the new recovery UI.

## What was checked

The brief: make this repository a complete public portfolio demo with a local form/server, a response timeout after a successful write, result verification, duplicate prevention, a clear timeline, meaningful failure tests, easy setup, a short demo, zero cost, and verifiable claims.

The latest verification ran on a **Kaggle CPU notebook on 9 December 2026**. It passed **64 tests on Node 20.20.2 and 64 on Node 24.22.3**, the real HTTP proof on both versions, **9 browser UI checks**, and **14 native-browser scenarios / 22 worker processes**. Browser checks used Node 24, Playwright 1.62.1, and Chromium 158.0.8127.0 on Linux x64. The runner recorded 69.036 seconds of elapsed wall time. [Downloaded report](evidence/kaggle/report.json) · [Provider termination/download receipt](evidence/kaggle/provider-receipt.json) · [Reproduction instructions](kaggle.md).

This is a recorded run, not a live CI badge. The original local 63-test release receipts and recording remain intact as historical evidence with their original source hashes. The Kaggle receipts below cover the subsequent source-attribution regression test and native evidence-export fix.

| Requirement | Executable check | Recorded evidence |
| --- | --- | --- |
| Local form and HTTP server | `npm start`; browser opens and submits the rendered form | [Kaggle UI run](evidence/kaggle/ui.json) |
| Successful save followed by actual timeout | Real service save/flush, delayed response, client deadline and abort; assert saved event precedes timeout | [Node 24 HTTP run](evidence/kaggle/http-node-24.22.3.json), [Node 20 HTTP run](evidence/kaggle/http-node-20.20.2.json) |
| Verify the exact result | Separate GET must match operation ID and normalized summary; 201 alone is unresolved | [HTTP tests](evidence/kaggle/tests-node-24.22.3.log), [UI run](evidence/kaggle/ui.json) |
| Prevent blind replay | Same ID blocks a second target dispatch before and after verification | [HTTP run](evidence/kaggle/http-node-24.22.3.json) |
| Service duplicate defense | Eight additional identical direct POSTs retain the original receipt and one ticket; changed summary conflicts | `test/demo-server.test.js`, [test output](evidence/kaggle/tests-node-24.22.3.log) |
| Recover after a real process crash | Kill Node with SIGKILL after the observed save but before the caller gets its response, restart against the same data directory, reconcile | `test/demo-process.test.js`; PID/origin/count receipts in both [Node 24](evidence/kaggle/tests-node-24.22.3.log) and [Node 20](evidence/kaggle/tests-node-20.20.2.log) output |
| Useful event timeline | Ordered sequence IDs, timestamps, event sources, target counts and raw evidence download | [UI run](evidence/kaggle/ui.json), [original recording evidence](media/recording.json) |
| Failure behavior | Readback outage/mismatch/absence, rejection, pre-save disconnect, payload conflict, concurrent attempts/readbacks, corrupt operation/resolution, injected ledger write failures, mismatch-injection collisions, wrong origin/Host, bad bodies | [64 tests on Node 24](evidence/kaggle/tests-node-24.22.3.log), [64 on Node 20](evidence/kaggle/tests-node-20.20.2.log); totals include the source-attribution regression |
| Actual native browser adapter | Real form interaction and one-shot intercepted relay; grant, freshness, navigation and restart scenarios | [14 scenarios / 22 workers](evidence/kaggle/native-browser.json) |
| Evidence attribution | An archive inside another Git repository must not claim that repository's HEAD; a real checkout reports its own HEAD | `test/source-identity.test.js`, [test output](evidence/kaggle/tests-node-24.22.3.log) |
| Easy setup | Clean source checkout runs `npm start`, `npm test`, and `npm run demo` without dependency installation | [Original clean-package start check](evidence/review-start.json); Kaggle runs core/HTTP commands before installing optional browser dependencies |
| Short demonstration | Real browser frames encoded into GIF/WebM, with observed receipt and media hashes | [Recording](media/demo.webm), [recording evidence](media/recording.json) |
| Zero incremental service cost | Node built-ins for the app/tests; optional free Kaggle CPU execution; no paid runtime APIs or hosted deployment | `package.json`, opt-in `.circleci/config.yml`, [CPU request / zero GPU reservation](evidence/kaggle/provider-receipt.json); UI run records zero external resource requests |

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

`demo/source-identity.mjs` records SHA-256 hashes of every file in `src/`, `demo/`, `examples/`, and `test/`, plus the package manifest and lockfile. Generated media/evidence, Markdown, and the separate verification harness are outside that manifest. The harness has its own SHA-256. The evidence records the Git commit only when the Git top-level directory is this project root. Archives retain `commit: null`, including archives nested inside unrelated repositories. A later commit containing only documentation or generated evidence can have the same executable source hashes.

To check the executable source identity of this checkout:

```sh
node --input-type=module -e "import { sourceIdentity } from './demo/source-identity.mjs'; console.log(sourceIdentity().sha256)"
```

Compare that value to `source.sha256` in the **latest Kaggle report, HTTP proof, or UI proof**. The tested executable identity is `342822ff1cefcbe51823350f7df1b0b8ef9b5201a3fa5125926674d6d587f593`, covering 29 files. The exact tested public Git commit is [`25352ba2f552e77bda3a6047bcc7a4121860c6b4`](https://github.com/Niyam-Paneru/attended-browser-bridge/commit/25352ba2f552e77bda3a6047bcc7a4121860c6b4). The downloaded report ties the native-browser output to that same before/after source identity and hashes every produced artifact.

The retained original recording and local release JSON identify an earlier executable manifest, `6ad1bb96a76501710f8c3ac061255d935b869e4017f393c8bd00364691c6a8ab`. They are not relabeled as new runs. Their media hashes still verify their original bytes; use the newer Kaggle receipts to assess current source. The local UI assets and ticket behavior did not change in the follow-up fixes.

The original clean-package and fresh-context review results are recorded in [release checks](evidence/release-checks.md). The follow-up [runner review](evidence/kaggle/runner-preflight.json) exercises detached-child timeout cleanup and cleanup-error reporting. The [final artifact audit](evidence/kaggle/final-audit.json) independently recalculates all 22 artifact hashes, matches all 29 executable files to Git, recounts the test/browser evidence, and checks the exported provider receipt's internal consistency. These reviews supplement execution; they do not replace assertions or business readback. A fresh-context review uses the same model family and is not an independent human or security certification.

## Provider evidence and resource limits

The private Kaggle notebook's exact version 2 is `COMPLETE`; the connector confirms compute stopped and this operation's compute claim was released. Its [exported receipt](evidence/kaggle/provider-receipt.json) records CPU, GPU/TPU disabled, a 900-second bound, zero GPU reservation, the exact launcher source, and independently downloaded artifact hashes. It is a selected connector readback, not a provider-signed public attestation. Public readers can inspect every script and run the same proof in their own notebook.

Actual per-run provider usage was unreported (`null`), so it is not claimed as measured zero. The 69.036-second figure is the runner's own wall time. No paid service, GPU workload, hosted deployment, or CircleCI job was started for this verification.

## Limits

- The separate HTTP readback is trustworthy within this synthetic local fixture; it is not a separately operated third-party service or human approval.
- One running service owns a retained, trusted local data directory. New IDs and new/deleted directories do not retain the same deduplication boundary.
- Linux process termination/restart was tested. Power loss, Windows/macOS execution, network filesystems, distributed concurrency, or malicious storage modification were not tested.
- The interactive form uses a synthetic grant. Core and native-browser tests challenge expiry, stale snapshots, origin/action mismatch, and changed page state; there is no real user login or production approval service.
- Local tests and a recorded demo do not establish the behavior of arbitrary websites or a private browser product.
- Remote CI and deployment are intentionally not required. CircleCI is opt-in and was not used for these results.

Primary API references: [Node HTTP request destruction and timeout semantics](https://nodejs.org/api/http.html#requestdestroyerror) and [Playwright route.fetch retry/redirect controls](https://playwright.dev/docs/api/class-route#route-fetch). Runtime behavior is checked by the included tests rather than inferred solely from those documents.


## Browser operation recovery — 10 December 2026

Base `f8446ed2c886dbdda68992aaabc40b768982100b` silently replaced `{damaged-record` with a new ID on reload, enabled Submit and displayed Ready. A real Chromium reproduction is retained in [before.json](evidence/browser-recovery-20261210/before.json). The candidate preserves damaged/unsupported records and blocks new writes until explicit recovery of a known ID through a read-only lookup. Server operations, durable ledgers and target transport are unchanged.

The checked candidate passes 64 Node tests, the real HTTP timeout/restart proof, 9 existing browser UI groups, 9 new browser recovery groups, and 14 native-form scenarios across 22 executor processes with zero duplicate target POSTs. These are distinct suites, not a combined test score. Receipts and source manifests live in [the evidence directory](evidence/browser-recovery-20261210/). Commands: `npm test`, `npm run demo`, `npm run test:ui`, `npm run test:recovery`, `npm run demo:browser`.

Local environment: Linux, Node 24.22.3, Playwright 1.62.1, Chromium 143.0.7499.0. The system Chromium wrapper lacked its binary and Playwright CDN returned HTTP 403; a temporary `@sparticuz/chromium@143.0.4` test installation supplied Chromium. This is test infrastructure only, not an application dependency. A real recovery-page screenshot was visually inspected; recovery controls were also checked at widths 320, 390 and 1280. Windows/macOS execution, power-loss durability, hostile local edits and atomic multi-tab coordination remain UNVERIFIED.

Review was performed by the implementing agent, not an independent reviewer. The candidate is a draft PR on `fix/browser-operation-recovery-20261210`; no merge or hosted release. No cloud compute job or paid service was started. Browser/server/worker test processes terminate in their finalizers. Next review the exact PR and run the documented checks on Windows before claiming that platform tested.

The [WHATWG Web Storage contract](https://html.spec.whatwg.org/multipage/webstorage.html) explicitly warns against assuming a cross-context lock and specifies storage read/write exceptions. No upstream implementation code or crawler retry library was copied.

### Focused follow-up review

A config lookup returning HTTP 404 during a denied browser-storage read incorrectly displayed a retained-ID message. Storage recovery now takes precedence. When another tab changes the saved operation, the page disables the retry control as well as blocking dispatch. The [recovery receipt](evidence/recovery-review-20261210/recovery.json) and [UI receipt](evidence/recovery-review-20261210/ui.json) cover the changed source on Linux Chromium. The earlier 64 core tests, native-form and timeout receipts above retain their original source identities. Windows acceptance requires a completed Windows job with its own logs.
