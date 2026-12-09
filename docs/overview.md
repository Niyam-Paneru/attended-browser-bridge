# Design overview

A request can fail to return a response after the server has already saved its result. This repository makes that gap visible: an **attempt**, an **HTTP acknowledgement**, and a **verified business outcome** are different records.

## What is included

| Part | Responsibility | Start here |
| --- | --- | --- |
| Public control core | Check origin/action permission and snapshot freshness; reserve an effect; block unresolved or completed repeats. | [bridge.js](../src/bridge.js) |
| Durable effect ledger | Retain intent, dispatch, acknowledgement and resolution across process restarts. | [durable-ledger.js](../src/durable-ledger.js) |
| Interactive local demo | Submit a synthetic ticket, withhold the response until a real timeout, inspect events, and verify the stored result. | [server.mjs](../demo/server.mjs) |
| Optional native-form fixture | Use Playwright to observe and submit an actual Chromium form through a controlled request relay. | [browser-worker.mjs](../examples/browser-worker.mjs) |

The interactive demo uses a browser form calling a local coordinator. The coordinator constructs a synthetic grant and snapshot, then sends one Node HTTP request to the local ticket service. It does **not** demonstrate a generic agent observing arbitrary websites. The optional fixture exercises actual browser observation, page changes and an intercepted native form POST. [Architecture](architecture.md) explains the distinction.

## The duplicate boundary

The demo reserves a stable `operationId` before dispatch. Repeating that ID does not send another target write, including after the service restarts on a different port. Reusing it with a different normalized summary returns HTTP 409. The ticket service also rejects conflicting payloads and returns the original receipt for an identical repeated POST.

A new ID is a new operation. Matching text under two different IDs is not automatically deduplicated. The core's canonical fingerprint includes the value; the demo adds the stable business-key rule around it.

## Run and inspect

Node.js 20+ is enough for `npm start`, `npm test`, and `npm run demo`; those commands need no package installation. The running demo uses local HTTP and local files, with no hosted API, account or key. Optional Chromium checks require the development dependencies and browser installation described in the [walkthrough](walkthrough.md).

This demonstration assumes one service process and trusted local storage. Its tests cover process interruption and restart; they do not establish power-loss durability, multi-process deployment safety, or Windows/macOS acceptance. See [failure modes](failure-modes.md) and [verification](verification.md) for the evidence and limits.
