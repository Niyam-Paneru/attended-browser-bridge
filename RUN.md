# Attended Browser Bridge — local guide

[Back to the project](README.md)

## Run it locally

With Git and **Node.js 20+**, run these three commands. The demo uses Node’s built-in modules.

```sh
git clone https://github.com/Niyam-Paneru/attended-browser-bridge.git
cd attended-browser-bridge
npm start
```

Open **http://127.0.0.1:4173** and click **Run short demo**. Watch the ticket counter when the reply times out and again when the bridge tries to repeat the write. It should stay at **one**. Press **Ctrl+C** to stop.

[![The local demo after verification. One target POST, one stored ticket, zero duplicate requests.](docs/media/ticket-receipt.png)](docs/media/demo.gif)

### What the short demo actually does

1. **Save.** The ticket service stores the ticket. It holds the response for four seconds, longer than the bridge’s 900 ms timeout.
2. **Try again.** The bridge finds the original operation ID in its journal and blocks another POST. It still needs to learn whether that ticket was saved.
3. **Look it up.** A separate GET matches the operation ID and ticket summary against the stored receipt. The bridge can now show **verified saved**.

Try **Challenge the readback** with a mismatched result. The operation stays unresolved. **New example** starts a different operation. The guarantee covers one server, the same operation ID and retained local storage.

### Recover a damaged browser record

If the saved browser record cannot be read, the page now shows **Recovery required**, preserves those bytes, and disables new submissions. Paste the existing operation ID from an earlier evidence download or server record into **Restore from server**. This performs only a GET. If the operation is still unresolved, use **Verify saved result** next; recovery does not resend the ticket.

A missing or mismatched lookup leaves recovery blocked. If storage access was denied or another tab changed the record, restore access and reload before recovery. A failed save preserves the earlier stored bytes. The pre-write comparison is best effort; simultaneous tabs and malicious local-storage edits are not a supported transaction model. Losing both the browser record and its original ID still requires manual inspection of `.demo-data/ops/`; the page does not guess an ID or fabricate a fresh retry.

Run `npm run test:recovery -- recovery-evidence.json` after the optional browser setup below. It covers damaged records, denied reads, failed persistence, absent/mismatched lookup, intervening changes, recovered IDs, and narrow-screen recovery controls. See [the current recovery evidence](docs/verification.md#browser-operation-recovery--10-december-2026).

### Reproduce the proof

```sh
npm test
npm run demo -- demo-evidence.json
```

The second command runs a real HTTP timeout and writes the result to JSON. For the recorded browser run, open the [video](docs/media/demo.webm) or its [event log](docs/media/recording.json). For setup options, use `npm start -- --help`. The default data directory is `.demo-data/`. To use a different port, run `npm start -- --port 4175`.

[Architecture](docs/architecture.md) · [Failure modes](docs/failure-modes.md) · [Verification and limits](docs/verification.md)

<details>
<summary>Recorded verification, browser tests and implementation notes</summary>

### Recorded Kaggle CPU verification

On **9 December 2026**, a Kaggle CPU notebook ran the exact public source at [commit `25352ba2f552`](https://github.com/Niyam-Paneru/attended-browser-bridge/commit/25352ba2f552e77bda3a6047bcc7a4121860c6b4). The downloaded [report](docs/evidence/kaggle/report.json) records **PASS**:

| Check | Observed result | Evidence |
| --- | --- | --- |
| Complete Node test suite, Node 20.20.2 | 64 passed; 0 failed, skipped or cancelled | [Test log](docs/evidence/kaggle/tests-node-20.20.2.log) |
| Complete Node test suite, Node 24.22.3 | 64 passed; 0 failed, skipped or cancelled | [Test log](docs/evidence/kaggle/tests-node-24.22.3.log) |
| Real HTTP timeout/recovery proof | Passed on both Node versions | [Node 20 receipt](docs/evidence/kaggle/http-node-20.20.2.json) · [Node 24 receipt](docs/evidence/kaggle/http-node-24.22.3.json) |
| Interactive browser checks | 9 passed, including reload recovery, double-click and layout checks | [UI receipt](docs/evidence/kaggle/ui.json) |
| Native-form browser scenarios | 14 passed across 22 worker processes; 0 duplicate target POSTs | [Native-form receipt](docs/evidence/kaggle/native-browser.json) |

The browser run used Chromium **158.0.8127.0** on Linux x64. The report contains the exact source and dependency hashes, per-command results, and a manifest of 22 artifacts; all downloaded artifact sizes and hashes matched it. This is a recorded run, not a live CI badge or proof of every Node/browser release.

**[Repeat the exact CPU run](docs/kaggle.md)** by pasting the pinned launcher into a fresh Kaggle CPU Python notebook with internet enabled. No credentials, dataset, GPU or paid API are needed by the launcher. The [provider receipt export](docs/evidence/kaggle/provider-receipt.json) records completion and confirmed compute stop, with zero GPU reservation. Actual per-run CPU usage was not supplied by the provider; the report’s elapsed time is not a billing measurement. The private-notebook receipt export is not a provider-signed public attestation.

The original [63-test log](docs/evidence/tests.txt), [HTTP receipt](docs/evidence/demo.json), [UI receipt](docs/evidence/ui.json), [native-form receipt](docs/evidence/native-browser.json), and recording remain historical evidence for their original source. The new run includes the source-identity regression test and native evidence-directory fix. [The verification record](docs/verification.md) maps claims to exact source identities and executable checks.

### Challenge it

| Scenario | Expected bridge outcome | What to inspect |
| --- | --- | --- |
| Save, then response timeout | Unresolved until matching readback | `ticket_saved` precedes `response_timeout`; 1 target POST, 1 ticket |
| HTTP 201, verification unavailable | Unresolved | Acknowledgement alone does not confirm the business outcome |
| Missing or mismatched readback | Unresolved; same write stays blocked | No additional target POST |
| Explicit rejection | Verified rejected after readback | 1 target POST, 0 saved tickets, 1 recorded rejection |
| Connection closes before save | Unresolved | An absent lookup does not establish that a retry is safe |
| Same operation ID, different summary | HTTP 409 conflict | Original receipt remains unchanged |
| Simultaneous attempts / double-click | One target dispatch | Server POST count, not just the number of tickets |
| Kill server after save, restart from disk | Existing intent still blocks replay | Test restarts a different OS process and verifies the original receipt |
| Corrupt operation or terminal journal | HTTP 503; preserve evidence | No reset, hidden replay, or invented success |

Use **Challenge the readback** to inject an unavailable service, a wrong payload, or an empty result. **New example** intentionally creates a different operation ID; it does not retry or resolve the previous one.

### Two layers of duplicate protection

The bridge suppresses repeats **before dispatch**. The ticket service also enforces a stable business key: an identical direct POST returns the original receipt, while a different payload with the same key conflicts.

These are measured separately. The normal timeout demonstration has **1 received target POST and 1 stored ticket**. The server-defense test deliberately sends eight additional direct POSTs and checks **9 received target POSTs, 1 stored ticket, and the same receipt**. One stored record alone would not prove that the bridge sent only once.

### Browser checks and recording

The browser suites are optional development tools. They use pinned Playwright with a locally installed Chromium:

```sh
npm ci
npx playwright install chromium
npm run test:ui -- ui-evidence.json
```

`npm run demo:browser -- native-browser-evidence.json` exercises the original native-form adapter: Playwright fills and clicks a real form, intercepts the request, and relays it once with retries and redirects disabled. Its socket-drop scenarios are separate from the interactive app’s actual deadline timeout. [Why the native request is relayed](docs/native-retry.md).

On Linux, missing browser libraries can be installed with `npx playwright install --with-deps chromium`. If you already have a compatible Chromium executable, set `CHROMIUM_PATH` to its full path. For example in PowerShell:

```powershell
$env:CHROMIUM_PATH = 'C:\Path\To\chrome.exe'
npm run test:ui
```

With FFmpeg installed, `npm run demo:record -- docs/media` regenerates the short GIF, WebM, screenshot, and recording evidence from actual browser actions. Neither FFmpeg nor Playwright is needed to run the local app or HTTP tests.

### Where to read the implementation

| Area | Files | Responsibility |
| --- | --- | --- |
| Policy and write decision | [bridge](src/bridge.js), [policy](src/policy.js), [snapshot](src/snapshot.js) | Grant scope/expiry, page freshness, unresolved versus confirmed effect |
| Durable intent | [durable ledger](src/durable-ledger.js) | Exclusive reservations, dispatch, acknowledgement, terminal resolution |
| Interactive application | [server](demo/server.mjs), [store](demo/store.mjs), [one-shot HTTP](demo/http.mjs) | Stable operation IDs, actual faults, persisted business records, read-only reconciliation |
| Visible proof | [form](demo/public/index.html), [UI](demo/public/app.js) | Stable-ID recovery, actual timeline, independent counters, downloadable evidence |
| Failure checks | [HTTP tests](test/demo-server.test.js), [process crash test](test/demo-process.test.js), [browser UI checks](demo/verify-ui.mjs) | Execute the behavior described above |
| Native browser integration | [adapter](examples/browser-worker.mjs), [runner](examples/verify-browser.mjs) | Actual form click, final page/grant checks, controlled transport |

[Architecture](docs/architecture.md) · [Walkthrough](docs/walkthrough.md) · [Failure behavior](docs/failure-modes.md)

### Scope and costs

This is a **complete local portfolio demonstration**, with a synthetic ticket service and a narrow native-browser adapter. It is not a generic production browser agent. The interactive coordinator and ticket service run in the same Node process; the separate readback is an HTTP lookup against persisted business data, not an independently operated third-party system.

The guarantees apply to **the same operation ID, one running demo server, and retained trusted local storage**. A new ID is a new operation. Deleting or editing evidence defeats that boundary. The tests establish Linux process-restart behavior, not power-loss durability, network-filesystem safety, hostile-local-user protection, or distributed transactions. Windows/macOS behavior is not claimed as tested. The UI’s grant is synthetic; the native adapter and core tests cover permission and freshness checks.

The app uses local CPU, disk, and HTTP only and does not create cloud resources. Browser/dependency downloads need internet during optional setup; the app calls no paid API. The optional Kaggle verification uses a bounded CPU notebook: no GPU or TPU was requested, and zero GPU seconds were reserved. Unreported provider CPU usage is not treated as measured zero. CircleCI jobs are **disabled by default** and require an explicit pipeline parameter, so normal pushes do not consume its credits. There is no hosted deployment in this deliverable.

[Security boundary](SECURITY.md) · [Provenance and licences](PROVENANCE.md) · [MIT licence](LICENSE)

</details>
