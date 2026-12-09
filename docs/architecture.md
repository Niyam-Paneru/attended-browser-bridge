# Architecture

## Interactive demonstration

The browser submits a command to a coordinator. The coordinator and ticket service run in **one local Node.js process**, but communicate through actual HTTP requests. Verification uses a separate GET against persisted ticket records; it does not infer success from the POST response.

```mermaid
flowchart TD
    Browser["Local browser form"] -->|"Attempt or verify"| Coordinator["Coordinator and public core"]
    Coordinator -->|"Reserve and resolve"| Ledger["Durable effect ledger"]
    Coordinator -->|"One target POST"| Service["Ticket service"]
    Coordinator -->|"Separate readback GET"| Service
    Service -->|"Save or read"| Tickets["Persisted tickets"]
    Coordinator -->|"Decision events"| Events["Event timeline"]
    Service -->|"Request and storage events"| Events
```

| Boundary | Implementation and behavior |
| --- | --- |
| Browser → coordinator | `POST /api/attempt` carries the operation ID, summary and failure mode. The browser retains the ID before sending; reload reads existing state without submitting. |
| Coordinator → ledger | [server.mjs](../demo/server.mjs) reserves the business key, calls the public core with a synthetic grant/snapshot, and records dispatch before the target request. |
| Coordinator → service | [requestOnce](../demo/http.mjs) makes one Node HTTP request to `POST /service/tickets`, with no retry or redirect following. Its deadline explicitly destroys an outstanding request. |
| Service → storage | [store.mjs](../demo/store.mjs) writes the ticket before deliberately withholding its response. An identical duplicate returns the original receipt; a different summary under that ID conflicts. |
| Coordinator → readback | `POST /api/verify` initiates `GET /service/tickets/:id`. The returned operation ID, exact stored summary, outcome and receipt shape must match before resolution. |
| Evidence → browser | Read-only operation endpoints expose the ledger, persisted record, ordered events and per-operation counters. The same JSON can be downloaded. |

The operation record retains the original effect identity. Recovery looks it up by stable ID, so changing the listening port does not produce a fresh effect. The event journal records separate service POST counts and saved-ticket counts. A repeat blocked by the coordinator creates a `retry_blocked` event; it is **not** counted as a duplicate POST received by the service.

## Optional native-form demonstration

The [examples](../examples/verify-browser.mjs) harness opens a real Chromium form, checks its inputs and revision, and rechecks permission at dispatch. It intercepts the browser's form POST and relays it once with Playwright's retries and redirects disabled. This boundary addresses the hidden native transport replay observed in the earlier fixture work; see [native-retry.md](native-retry.md).

That fixture's `drop-after` mode closes the connection after saving. The interactive demo's `timeout-after-save` mode instead withholds the response beyond a real request deadline. Both create an uncertain outcome, but they exercise different transport failures.

## Trust and scope

The readback is a separate request, not an independently administered system. Both implementations trust their local service and files. `commit()` and `reject()` trust the caller to establish the result. The public demo does not provide authentication, a generic website adapter, or a production multi-process datastore. [Security boundaries](../SECURITY.md) describe those limits.
