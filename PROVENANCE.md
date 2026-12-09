# Source and licensing

The portfolio demo extends the existing public MIT-licensed core in this repository. It reuses the durable ledger and narrow Playwright fixture previously developed on `osmium/real-browser-recovery` at `eb8cadd8a2d793628f430db5efd440983e4b4b97`, then adds the interactive local server/form, stable business-key contract, real response timeout, event timeline, failure tests, and reproducible evidence tooling. `LICENSE` is retained unchanged.

The public demo uses `BrowserBridge.prepare()` and `DurableEffectLedger` for the write decision. It does not distribute or establish the behavior of a separate private browser product. All examples use synthetic local data.

The form, styling, and recording are made from this demo. The GIF/WebM consists of actual rendered Chromium frames captured by `demo/record-demo.mjs`. It contains no downloaded illustration, stock asset, or generated success state. The recording JSON supplies the observed events and hashes of the media files.

Playwright is an external Apache-2.0 development dependency installed by npm. `package-lock.json` records its exact version and integrity. Browser binaries are installed separately; none are included in Git. FFmpeg is an optional external tool for regenerating media; it is not required by the app or tests. The verification record identifies the browser actually used for the included evidence and any environment-specific fallback.

The included application, source, tests, and synthetic fixtures carry the repository’s MIT licence. Third-party tools retain their own licences.
