# Decisions

## “Maybe it clicked” means stop

Automatic retry after an uncertain write is how duplicate posts, duplicate purchases, and duplicate form submissions happen.

## Grants expire

A permission that was reasonable once is not permission forever. Time is part of the authorization input.

## Snapshots have identity

A target observation carries an origin, revision, and observation time. A write should not pretend an old screen is current.

## Make the transport observable

The public core remains independent of browser transport. The local interactive demo and the narrow Playwright adapter make the boundary executable: record an intent, dispatch once, observe the service, and verify the exact business result. Count target POSTs separately from saved records, because a deduplicating server can conceal a repeated request.

> Browsers are nondeterministic enough. The policy layer does not need to help.
