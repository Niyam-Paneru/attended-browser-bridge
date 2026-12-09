# Why the browser write is relayed, not continued

The earlier [public review branch / PR #5](https://github.com/Niyam-Paneru/attended-browser-bridge/pull/5) reported a native Chromium retry after the server destroyed a connection. Its adapter recorded one dispatch boundary, while its service reported two received POSTs and one saved ticket. That historical report motivated the controlled relay below. It is not a new reproduction of uncontrolled Chromium networking in this portfolio release.

Historical example recorded by that branch on Linux, Chromium 151.0.7922.34, source revision `6ef1e4b9f7902fc450c5d509437e20e7b2dd886a`:

```json
{
  "browser_response": 409,
  "executor_final": "ambiguous",
  "server_events": [
    "post_received", "saved", "response_dropped_after_save",
    "post_received", "duplicate_post"
  ]
}
```

The fix changes the fixture adapter's dispatch boundary: a native Chromium form click still creates the actual browser request; Playwright's route intercept relays that exact request through `route.fetch` with `maxRetries: 0` and `maxRedirects: 0`, then fulfills the browser response or aborts the route on actual upstream failure. The browser never gets authority to independently send the write. A repeated browser request is blocked at the interceptor. The server-side duplicate guard remains defense in depth, not the proof of one dispatch.

The acceptance runner requires both a real relay failure and a failed browser request for the lost-response cases, and counts the server's actual received POSTs. A simulated click or just a logged intent cannot satisfy those assertions. This proves the controlled fixture adapter, not arbitrary browser networking or a real customer integration.

The current [native-form evidence](evidence/native-browser.json) names the browser version actually run and includes its service counts. [Playwright documents the retry and redirect controls](https://playwright.dev/docs/api/class-route#route-fetch). The interactive demo instead uses a fresh Node HTTP request with no retry/redirect code and an explicit deadline abort; its real timeout is recorded in [the HTTP proof](evidence/demo.json).
