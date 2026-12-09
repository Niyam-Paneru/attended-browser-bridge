# Core and adapter invariants

These rules apply to bridge-mediated writes. The synthetic ticket service is a local test target, not an authenticated production API.

1. **Every write is covered by a live grant.**
2. **Every write is based on a fresh observation of the target state.**
3. **One canonical effect gets one intent.**
4. **Committed effects are not replayed.**
5. **Ambiguous effects are not replayed.**
6. **Origin is part of authorization, not just navigation context.**
7. **Readback determines whether the effect can be committed.**
8. **A verified rejection is terminal for that operation.**

`BrowserBridge.prepare()` checks permission and freshness before reservation. The adapters must recheck them at dispatch; the native-form adapter also checks the rendered form. A recorded dispatch boundary means permission to make at most one attempt, not proof that the service received it. Only the service's `target_post_received` event increments the target POST counter.

The second click is never a recovery plan.
