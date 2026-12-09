# Failure modes

The checks below inspect actual HTTP outcomes and stored evidence. A success label in the browser is not sufficient. Tests are located in [demo-server.test.js](../test/demo-server.test.js), [demo-process.test.js](../test/demo-process.test.js), the [core tests](../test), and the [native browser fixture](../examples/verify-browser.mjs).

## Interactive service and storage

| Failure or competing action | Required behavior | Evidence to inspect |
| --- | --- | --- |
| Server saves, then the request deadline expires | Remain unresolved; allow a readback, not a replay. | Saved receipt precedes `response_timeout`; target POST count does not grow during verification. |
| HTTP 201 arrives but verification has not occurred | Treat the response as acknowledgement only. | A response ledger entry exists without a terminal resolution. |
| Readback is unavailable, absent or has different content | Preserve uncertainty and block repeated writes. | `readback_unresolved`, unchanged receipt/counters, ambiguous ledger state. |
| Service explicitly rejects a ticket | Resolve rejection only after matching readback; suppress repeats. | Persisted rejection, rejected terminal state, no saved ticket. |
| Connection closes before saving | Do not interpret an empty lookup as permission to retry. | No saved record; repeated command is blocked. |
| Same ID is submitted concurrently | Reserve once and dispatch once within the supported single-process service. | Service POST count and saved-ticket count; competing command decisions. |
| Same ID carries a different normalized summary | Return HTTP 409 and preserve the original record. | Original payload and receipt remain unchanged. |
| An identical POST reaches the ticket service again | Return the original receipt without another saved ticket. | Target POST count rises; `duplicateRequests` rises; saved-ticket count does not. |
| Service process stops after saving but before returning the result | Reopen the same directory and reconcile the existing operation. | A different process ID, retained receipt and no second target write. |
| A record is corrupt or a reservation is incomplete | Surface a storage error; do not silently replace evidence or authorize a new attempt. | Error response or startup failure and retained data directory. |
| Host/Origin is wrong or the request is malformed | Reject before recording a legitimate operation. | HTTP error and no target effect. |

`duplicateRequests` counts identical repeats that **reach the target service**. A coordinator-blocked repeat is instead recorded as `retry_blocked` and does not increment that counter. Neither counter is inferred from the number of button clicks.

## Permission and browser freshness

The public core denies an expired grant, an unapproved origin/action, an invalid clock or a stale/invalid snapshot. The native-form fixture additionally challenges navigation, revision changes and expiry after intent is recorded. A later boundary failure leaves the reserved effect unresolved; it does not erase intent to permit another click.

The interactive demo constructs its grant and snapshot for a controlled local workflow. It is not evidence that arbitrary page changes or real account permissions are safely handled.

## Limits of these checks

The data directory and readback service are trusted. The design supports one running service process per directory. Process restart tests do not establish safety after disk loss, filesystem tampering, journal deletion, power loss or concurrent deployments. Windows/macOS execution is not claimed without a recorded run.

A new operation ID intentionally creates a new business operation, even if the summary is identical. Keep the original ID and evidence when investigating uncertainty; automated replay is not a recovery path in this demo.
