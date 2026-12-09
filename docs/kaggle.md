# Reproduce the proof on a Kaggle CPU notebook

The optional [CPU verifier](../verification/kaggle_cpu.py) runs the same project tests on another Linux machine. It does not train a model, use an accelerator, or deploy the app. The normal local quickstart still needs only Node and Git.

## What the runner checks

- Checks out a full, explicitly supplied Git commit and checks its executable source SHA-256 before and after testing.
- Downloads Node **24.22.3** and **20.20.2** from nodejs.org, checks each archive against its pinned release SHA-256, and records each executable's hash.
- Runs the complete test suite and HTTP timeout/recovery proof on both versions. Zero skipped, cancelled, or failing tests are required for a pass.
- Installs the repository's locked Playwright dependencies. Browser tests use Node 24 and a separate locked `@sparticuz/chromium@158.0.1` / `modern-tar@0.8.7` installation.
- Runs the real UI and native form suites, records the actual Chromium version, and rejects source changes during the run.
- Saves `report.json`, command logs, actual HTTP/browser JSON, and a SHA-256 manifest. A failed step produces `result: FAIL` and a nonzero process exit, with available failure evidence retained.

The runner has a 780-second internal deadline and bounded subprocesses. The managed provider run requests a 900-second CPU bound. Its report describes the program's requested resources; exact provider status and confirmed termination must come from the provider receipt separately.

## Requirements and scope

Use a **CPU-only** Kaggle Python notebook with internet enabled for the public Git repository and checksum-checked dependencies. No dataset, secret, API token, paid API, or GPU is needed. Kaggle controls account access, capacity, and session availability. The same runner works on ordinary Linux x64 with Python 3.12+ and Git.

Invoke the runner with `--commit`, `--source-sha256`, and a new `--output` directory. It refuses to overwrite an existing evidence directory. The exact launch file and recorded provider result are added only after execution is verified; this document does not itself claim that a Kaggle run passed.

Node 20.20.2 and 24.22.3 are specific test targets, not proof that every Node release, operating system, or browser works. The optional Chromium extraction package is run only on Node 24. The app remains local and the browser fixtures use synthetic tickets on loopback addresses.

Dependency checksum sources: [Node 24.22.3 release checksums](https://nodejs.org/dist/v24.22.3/SHASUMS256.txt), [Node 20.20.2 release checksums](https://nodejs.org/dist/v20.20.2/SHASUMS256.txt), and the pinned npm integrity fields embedded in the runner. The source manifest covers `src`, `demo`, `examples`, `test`, and both package manifests. The verification harness has its own SHA-256 in `report.json`.
