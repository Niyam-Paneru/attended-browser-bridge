# Release checks — 9 December 2026

This preserves the **original local portfolio release** review. The subsequent [Kaggle CPU verification](../kaggle.md) tested the evidence-attribution/export fixes and added one regression case, bringing the current suite to 64 tests on each of two Node versions. The original receipts and archive below retain their original bytes and source identities.

## Artifact identity

- Reviewed local source/evidence commit: `4852eedd7ffdbd7bd526c019cce125a1a2159ee8`.
- Exact reviewed Git archive SHA-256: `0704ac6896233830d3e0d814cfa0e799ad5018fa6a555bb80e3740aeb8f8fb2b`.
- Executable source identity: `6ad1bb96a76501710f8c3ac061255d935b869e4017f393c8bd00364691c6a8ab`.
- Final additions after that review are this record, reviewer receipts, and a byte-identical copy of the reviewed source archive only. They do not change the 28 executable files, manifests, or their hashes.

The published commit differs because the connected GitHub app creates fresh commit metadata and the publication adds these records and a merge. The source commit IDs inside earlier receipts identify the local verification history; the executable file hashes identify the actual tested content. The exact [reviewed archive](reviewed-source.zip) is included so its SHA-256 and full contents can be checked directly. Compare executable hashes using the command in [verification.md](../verification.md). Generated evidence identifies the code it actually exercised, rather than pretending to know the future merge hash.

## Clean-package execution

A fresh-context reviewer extracted the exact archive, confirmed its hash and embedded commit, and used its included files without `node_modules`:

| Check | Result | Receipt |
| --- | --- | --- |
| `npm start` serves the local form and default deadline/hold configuration | PASS; HTTP 200, 900 ms deadline / 4,000 ms hold | [Start receipt](review-start.json) |
| `npm test` | PASS; 63 tests, zero failures | [Clean test output](review-tests.txt) |
| `npm run demo` | PASS; actual timeout after save, matching readback, blocked repeat, 1 POST / 1 ticket | [Clean HTTP proof](review-demo.json) |
| Recorded browser UI checks | PASS; 9 checks | [UI evidence](ui.json) |
| Native form adapter | PASS; 14 scenarios / 22 worker processes, 5 target POSTs / 3 tickets / 1 rejection / 0 duplicate POSTs | [Native browser evidence](native-browser.json) |
| Source and media consistency | PASS; all 28 source hashes match the regenerated HTTP/UI/recording evidence; media bytes match recording hashes | [Recording receipt](../media/recording.json) |

The native adapter, core, manifests and native evidence did not change in the final correction. Its separate connection-drop suite is not represented as the interactive app's deadline-timeout proof.

## Fresh review and correction

The reviewer started without inherited builder conclusions and checked the original user requirements against the frozen package. A separately delegated review inspected documentation and media. Both used the same model family; fresh context does not establish independent model errors or substitute for a human audit.

The first candidate failed a real counterexample: summary `Intentionally mismatched readback` collided with the fixed wrong-payload injection and was incorrectly confirmed during that fault mode. Commit `c23b312` changed the injection to append a nonempty suffix to the actual payload, and added collision/maximum-length regression cases. The corrected source keeps those lookups unresolved until matching readback. It also reports acknowledgement/resolution journal failures as storage errors instead of transport failures.

The fresh reviewer reported **no remaining blocking finding** in the corrected local demo. [Counterexample rechecks](review-counterexamples.json) record the former collision text, maximum-length input, a Nepali/emoji/suffix variation, a post-write acknowledgement failure, and a rejection-resolution failure.

Additional [review probes](review-probes.json) passed:

- Different payloads racing for the same operation ID produce one successful command and one conflict, retaining the winning receipt.
- Matching verification during a pending response remains committed when the original request later times out.
- Losing the browser-to-bridge reply retains the same ID; reload reads existing state and a repeat does not dispatch again.
- Browser storage failure prevents dispatch and reports the missing dependency.

These JSON files are recorded review receipts. The named automated tests remain the repeatable baseline; the additional probes are supplemental observations, not extra cases counted in the 63-test total.

## Costs and boundaries

No hosted app, paid API, GPU job, hosted database or remote CI job was started for this delivery. The CircleCI workflow requires `run_remote_checks: true`; ordinary pushes use its false default. The demo and its required tests use Node built-ins, local files and local HTTP. Optional browser tooling is described in the [setup](../../README.md#browser-checks-and-recording).

Recorded execution: Node 24.22.3, Linux x64, Playwright 1.62.1, Chromium 158.0.8127.0. Windows/macOS and Node 20 execution were not tested. The ordinary Playwright browser-download path was unavailable in the verification environment; the compatible local executable override and exact fallback version are disclosed in [verification.md](../verification.md). Power-loss durability, hostile local storage, distributed deployment, and arbitrary external websites are outside this proof.

Public publication is a separate action from these tests. Its actual merge/commit receipt is available in the repository history; this file does not invent a CI pass or a hosted deployment.
