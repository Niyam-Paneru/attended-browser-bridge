# Security boundary

This is a local, synthetic portfolio demo. It binds only to `127.0.0.1` and rejects unexpected Host/Origin headers and cross-site requests. JSON mutations have an 8 KiB limit. Assets use a restrictive Content Security Policy; payloads are rendered with `textContent`. These checks reduce accidental browser-origin access; they do not authenticate a malicious local process.

## Trusted inputs

The public policy core requires a trusted caller for grants, page observations, and verified business outcomes. Calling `commit()` is not verification by itself. The interactive demo resolves only after a read-only HTTP lookup matches the operation ID and exact submitted summary. The optional Playwright adapter is deliberately restricted to its synthetic loopback form, an explicit grant, and one expected POST.

The coordinator and synthetic business service share a local process and filesystem. They are separate HTTP paths, not independent administrative security domains. No real customer account, browser profile, login state, or external target is used.

## Data and recovery

Use synthetic inputs. The default `.demo-data/` directory contains summaries, operation IDs, receipts, intent/dispatch/resolution records, and the event timeline. It is ignored by Git. Run one server per data directory.

A malformed operation or journal returns `storage_unavailable` and blocks execution. Preserve the files for diagnosis; do not delete an unresolved reservation to retry. An absent readback does not prove that no effect happened. Browser local storage retains the current ID, but the server’s persisted state is authoritative. Clearing browser storage or choosing New example creates a different operation identity and is not deduplication.

File contents are flushed; directories are also flushed where supported. Windows directory fsync is explicitly unavailable. Tests cover Linux process termination/restart, not power failure, disk/controller guarantees, network filesystems, distributed servers, or intentional modification/deletion of evidence.

## Reporting

Report a reproducible public-core or demo issue through the repository’s issue tracker with synthetic input, observed result, and the relevant commit. Do not include account credentials, real customer data, or browser session material. Do not expose this unauthenticated fixture on a public interface.
