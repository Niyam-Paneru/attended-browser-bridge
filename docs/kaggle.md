# Reproduce the proof on a Kaggle CPU notebook

The recorded run completed on **9 December 2026** and its downloaded [report](evidence/kaggle/report.json) is **PASS**. The optional [CPU verifier](../verification/kaggle_cpu.py) checks this project on another Linux machine. It does not train a model or deploy the app; the normal [local quickstart](../README.md#run-it-locally) still needs only Node and Git.

## Recorded result

| Check | Result | Raw evidence |
| --- | --- | --- |
| Node 20.20.2 test suite | 64 passed; 0 failed, skipped or cancelled | [TAP log](evidence/kaggle/tests-node-20.20.2.log) |
| Node 24.22.3 test suite | 64 passed; 0 failed, skipped or cancelled | [TAP log](evidence/kaggle/tests-node-24.22.3.log) |
| HTTP timeout and recovery | PASS on both Node versions | [Node 20 JSON](evidence/kaggle/http-node-20.20.2.json) · [Node 24 JSON](evidence/kaggle/http-node-24.22.3.json) |
| Interactive Chromium UI | 9 checks passed | [UI JSON](evidence/kaggle/ui.json) |
| Native Chromium form | 14 scenarios passed across 22 executor processes | [Native-form JSON](evidence/kaggle/native-browser.json) |

The environment was Linux x64, Python 3.13.18 and Chromium 158.0.8127.0. The runner recorded **69.036 seconds of elapsed wall time inside the notebook**. This is not CPU time, total provider runtime, quota consumption or a billing measurement.

The [provider receipt export](evidence/kaggle/provider-receipt.json) identifies notebook version **2**, terminal status `COMPLETE`, confirmed compute stop, and release of this run's compute claim. It contains selected fields from authenticated connector readbacks. The notebook is private; the export is not a provider-signed public attestation. The independently inspectable public package consists of the source, launcher, test logs, result files and hashes. [Provider log](evidence/kaggle/provider.log).

## Rerun the exact source

1. Create a fresh Kaggle **Python** notebook. Select **no accelerator / CPU** and enable **internet**. Kaggle controls account access, capacity and session availability; do not enable a paid resource to reproduce this CPU run.
2. Open the [pinned launcher](https://github.com/Niyam-Paneru/attended-browser-bridge/blob/76832abaacab804bfc8dc3d65efcb7520b37bcbf/verification/kaggle_run.py), select **Raw**, and copy the **whole file** into one Python cell. [Direct raw file](https://raw.githubusercontent.com/Niyam-Paneru/attended-browser-bridge/76832abaacab804bfc8dc3d65efcb7520b37bcbf/verification/kaggle_run.py).
3. Run the cell. The launcher checks the downloaded verifier's SHA-256, then checks out the exact commit below and checks its executable source hash. No API token, secret or dataset is required.
4. Read `/kaggle/working/attended-bridge-evidence/report.json` and the associated logs. A successful run requires `result: PASS`, successful command exits, and the expected test/browser results. Preserve the output files when saving the notebook version.

The launcher refuses to overwrite an existing evidence directory. Use a fresh session for a second run, or explicitly retain the first output and choose a different output directory in your copy. Do not interpret an old `report.json` as a fresh execution.

### Exact identities

| Item | Identity |
| --- | --- |
| Tested Git commit | `25352ba2f552e77bda3a6047bcc7a4121860c6b4` |
| Executable source SHA-256 | `342822ff1cefcbe51823350f7df1b0b8ef9b5201a3fa5125926674d6d587f593` |
| Verification runner SHA-256 | `d1eea1aeeac749d3af873f4494a5a7a05ea115a8e853648f827d8134ebb50368` |
| Launcher Git commit | `76832abaacab804bfc8dc3d65efcb7520b37bcbf` |
| Downloaded report SHA-256 | `e4f3cd39f3e78400f1194a600640c2a2c03030e8825f27ef21a3ec16b3063ea7` |

The report's `artifacts` manifest lists 22 files with byte lengths and SHA-256 hashes. Every downloaded artifact matched those recorded values. The separately exported provider receipt and provider log are not entries in that runner-generated manifest. The report's own hash is retained in the provider receipt.

## What the runner checks

- Checks out a full, explicitly supplied Git commit and checks its executable source SHA-256 before and after testing.
- Downloads Node **24.22.3** and **20.20.2** from nodejs.org, checks each archive against its pinned release SHA-256, and records each executable's hash.
- Runs the complete test suite and HTTP timeout/recovery proof on both versions. Zero skipped, cancelled, or failing tests are required for a pass.
- Installs the repository's locked Playwright dependencies. Browser tests use Node 24 and a separate locked `@sparticuz/chromium@158.0.1` / `modern-tar@0.8.7` installation.
- Runs the real UI and native form suites, records the actual Chromium version, and rejects source changes during the run.
- Saves `report.json`, command logs, actual HTTP/browser JSON, and a SHA-256 manifest. A failed step produces `result: FAIL` and a nonzero process exit, with available failure evidence retained.

The runner has a 780-second internal deadline and bounded subprocesses. The managed run requested a 900-second CPU bound. The source manifest covers `src`, `demo`, `examples`, `test`, and both package manifests. The harness has its own hash, separate from the executable source hash.

## Resources and limits

The recorded provider request had `enableGpu: false`, `enableTpu: false`, and `gpuReservationSeconds: 0`. No paid API is called by the verifier. **Actual and charged provider seconds are unreported (`null`)**, with accounting state `PROVIDER_USAGE_UNATTRIBUTABLE`. Zero GPU reservation does not establish zero CPU use or a measured zero charge. Confirmed stop is a separate provider-state result, not an inference from the test process exiting.

The runner targets Linux x64 with Python 3.12+ and Git. The recorded execution above used Python 3.13.18. Node 20.20.2 and 24.22.3 are specific test targets; they do not prove every Node release, operating system or browser works. The optional Chromium extraction package is run only on Node 24. Windows and macOS execution remains unverified.

Dependencies and the repository need internet during setup. The app and browser fixtures then use synthetic tickets and loopback HTTP. This CPU verification does not create a hosted application or a recurring CI job.

## Earlier recording and receipts

The GIF, WebM and original receipts under `docs/media` and `docs/evidence` preserve the initial **63-test** run with executable source SHA-256 `6ad1bb96a76501710f8c3ac061255d935b869e4017f393c8bd00364691c6a8ab`. They were not regenerated or relabelled as Kaggle evidence. The newer source adds a regression test for source attribution inside an unrelated enclosing Git repository, and creates missing parent directories for native evidence exports. The current Kaggle files are all under `docs/evidence/kaggle` and identify source `342822ff…` explicitly.

Dependency checksum sources: [Node 24.22.3 release checksums](https://nodejs.org/dist/v24.22.3/SHASUMS256.txt), [Node 20.20.2 release checksums](https://nodejs.org/dist/v20.20.2/SHASUMS256.txt), and the pinned npm integrity fields embedded in the verifier. See the [verification record](verification.md) for the complete requirements-to-evidence mapping.
