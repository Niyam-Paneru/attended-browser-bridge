# Walkthrough: saved ticket, missing response

## Start locally

Install Node.js 20+ and open a terminal in the repository. No dependency installation is needed for this demonstration:

```sh
npm start
```

Open the exact `http://127.0.0.1:…` URL printed by the server. Use synthetic data. The default data directory is `.demo-data`; stopping the server does not delete it. If the default port is busy, choose another:

```sh
npm start -- --port 4175
```

## Follow the failure manually

1. Keep **Save, then withhold the response** selected. Submit one ticket.
2. Watch the service receive the target POST and save the ticket. The response is deliberately withheld past the bridge's deadline. The bridge reports **Unresolved**.
3. Click **Try same write again**. The operation ID stays unchanged. The coordinator records that the repeat was blocked; the target POST and saved-ticket counters stay unchanged.
4. Click **Verify saved result**. A separate GET matches the stored operation and its summary. The state becomes **Verified saved**.
5. Repeat the write or reload the page. The browser recovers the same ID; neither action should create another target write.

**Run short demo** performs the submit, repeat and verify sequence for you. Its completion message is conditional on the returned timeout event, blocked-repeat decision, matching result and unchanged counters. It does not play a preset timeline.

Open **Inspect the persisted record**, then **Download JSON**. Compare the receipt, operation ID, ledger phases and events. In this scenario, `ticket_saved` must precede `response_timeout`; `readback_verified` must follow verification. Sequence numbers establish order even when timestamps share a millisecond.

## Make verification fail

Start a **New example**, which explicitly creates a different operation ID. Submit it, then open **Challenge the readback** before confirming the outcome.

| Verification choice | Required result |
| --- | --- |
| Service unavailable | Remain unresolved; do not repeat the target POST. |
| Different payload | Reject the readback as evidence, even though the lookup responded. |
| No record returned | Remain unresolved; absence does not establish that replay is safe. |
| Matching server record | Resolve the saved or explicitly rejected outcome. |

A verified operation is terminal: changing the fault selector afterward does not undo its prior resolution. Use a new example to test another path. **Disconnect before saving** demonstrates an operation with no ticket and no verified outcome; its repeated write still stays blocked.

## Reproduce the checks

The following commands run using Node's built-in modules:

```sh
npm test
npm run demo
```

The [process interruption test](../test/demo-process.test.js) launches the service, observes a saved ticket while its caller is still awaiting a response, kills that process, then starts another process using the same directory. Recovery must verify the existing receipt without a second target POST. See [verification](verification.md) for recorded results and platform limits.

Optional real-browser checks require development dependencies and Chromium. Installation downloads packages and a browser; the demonstrations themselves use local HTTP:

```sh
npm ci
npx playwright install chromium
```

Then run the interactive UI checks or the native-form fixture:

```sh
npm run test:ui
npm run demo:browser
```

Linux may also need Chromium's operating-system libraries; the README covers that setup. A failed check exits nonzero. Preserve the data and inspect the evidence if a result is unresolved; deleting the journal or choosing a new ID is not recovery for the earlier operation.
