import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDemo } from "../demo/server.mjs";
import { DurableEffectLedger } from "../src/durable-ledger.js";

// These exercise the HTTP contract and durable business result, not a mocked
// fetch or an assertion that the UI happened to print a reassuring message.
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "bridge-http-test-"));
  const options = { dataDir, port: 0, timeoutMs: 80, holdMs: 1000 };
  let site = await startDemo(options);
  t.after(async () => {
    try { await site?.close(); }
    finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  return {
    dataDir,
    get origin() { return site.origin; },
    async restart() {
      await site.close();
      site = null;
      site = await startDemo(options);
    },
    async request(path, { method = "GET", body, headers = {} } = {}) {
      const response = await fetch(`${site.origin}${path}`, {
        method,
        headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
        redirect: "error",
      });
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); }
      catch { assert.fail(`Expected JSON from ${method} ${path}; got ${response.status}: ${text}`); }
      return { status: response.status, ok: response.ok, headers: response.headers, data };
    },
    async attempt(operationId, summary = "Synthetic support request", mode = "normal") {
      return this.request("/api/attempt", { method: "POST", body: { operationId, summary, mode } });
    },
    async verify(operationId, fault = "none") {
      return this.request("/api/verify", { method: "POST", body: { operationId, fault } });
    },
    async operation(operationId) {
      return this.request(`/api/operations/${operationId}`);
    },
  };
}

function succeeded(result) {
  assert.equal(result.ok, true, JSON.stringify(result.data));
  return result.data;
}

function assertCounts(result, { posts, saved, rejected = 0 }) {
  const { counts } = result;
  assert.equal(counts.targetPosts, posts, "actual target POST count");
  assert.equal(counts.savedTickets, saved, "durably saved business records");
  assert.equal(counts.rejectedTickets, rejected, "explicitly rejected business records");
  assert.ok(Number.isInteger(counts.duplicateRequests) && counts.duplicateRequests >= 0);
}

function assertTimeline(events) {
  assert.ok(Array.isArray(events) && events.length > 0);
  let previous = 0;
  for (const event of events) {
    assert.ok(Number.isInteger(event.seq) && event.seq > previous, "event sequence must be strictly increasing");
    assert.ok(Number.isFinite(Date.parse(event.at)), "event must carry a real timestamp");
    for (const field of ["source", "type", "title"]) {
      assert.equal(typeof event[field], "string", `${field} must be readable`);
      assert.ok(event[field].length > 0);
    }
    assert.notEqual(event.detail, undefined);
    previous = event.seq;
  }
}

async function findFile(directory, filename) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isFile() && item.name === filename) return path;
    if (item.isDirectory()) {
      const match = await findFile(path, filename);
      if (match) return match;
    }
  }
  return null;
}

test("a successful HTTP write is unresolved until matching business readback", async t => {
  const f = await fixture(t);
  const config = await f.request("/api/config");
  assert.equal(config.ok, true);
  const sent = succeeded(await f.attempt("normal-ticket-01", "  Reset demo notifications  "));
  assert.equal(sent.state, "ambiguous", "201 is an acknowledgement, not independent verification");
  assert.equal(sent.operation.summary, "Reset demo notifications");
  assertCounts(sent, { posts: 1, saved: 1 });
  assertTimeline(sent.events);
  const verified = succeeded(await f.verify("normal-ticket-01"));
  assert.equal(verified.state, "committed");
  assert.equal(verified.record.operationId, "normal-ticket-01");
  assert.equal(verified.record.summary, "Reset demo notifications");
  assertCounts(verified, { posts: 1, saved: 1 });
  assert.deepEqual(verified.events.slice(0, sent.events.length), sent.events, "existing timeline evidence is retained");
  assertTimeline(verified.events);
});

test("a real response timeout happens after one save; verification never resubmits", { timeout: 8000 }, async t => {
  const f = await fixture(t);
  const started = performance.now();
  const timedOut = succeeded(await f.attempt("timeout-ticket-01", "Timeout demonstration", "timeout-after-save"));
  const elapsed = performance.now() - started;
  assert.ok(elapsed >= 50, `expected an actual deadline, not an immediate simulated failure (${elapsed} ms)`);
  assert.equal(timedOut.state, "ambiguous");
  assert.ok(timedOut.events.some(event => event.type === "response_timeout"));
  assertCounts(timedOut, { posts: 1, saved: 1 });
  const blocked = succeeded(await f.attempt("timeout-ticket-01", "Timeout demonstration", "normal"));
  assert.equal(blocked.state, "ambiguous");
  assert.equal(blocked.decision, "retry_blocked");
  assertCounts(blocked, { posts: 1, saved: 1 });
  const verified = succeeded(await f.verify("timeout-ticket-01"));
  assert.equal(verified.state, "committed");
  assert.equal(verified.record.summary, "Timeout demonstration");
  assertCounts(verified, { posts: 1, saved: 1 });
  const repeated = succeeded(await f.attempt("timeout-ticket-01", "Timeout demonstration"));
  assert.equal(repeated.decision, "already_committed");
  assertCounts(repeated, { posts: 1, saved: 1 });
});

test("unavailable, mismatched, and absent readbacks cannot turn a saved write into confirmed success", async t => {
  const f = await fixture(t);
  succeeded(await f.attempt("readback-ticket-01", "Compare the exact business record"));
  for (const fault of ["unavailable", "mismatch", "absent"]) {
    const unresolved = succeeded(await f.verify("readback-ticket-01", fault));
    assert.equal(unresolved.state, "ambiguous", fault);
    assertCounts(unresolved, { posts: 1, saved: 1 });
    const blocked = succeeded(await f.attempt("readback-ticket-01", "Compare the exact business record"));
    assert.equal(blocked.decision, "retry_blocked", fault);
    assertCounts(blocked, { posts: 1, saved: 1 });
  }
  const recovered = succeeded(await f.verify("readback-ticket-01"));
  assert.equal(recovered.state, "committed");
  assert.equal(recovered.record.summary, "Compare the exact business record");
  assertCounts(recovered, { posts: 1, saved: 1 });
});

test("an explicit persisted rejection is distinct from a transport failure and cannot be replayed", async t => {
  const f = await fixture(t);
  const sent = succeeded(await f.attempt("rejected-ticket-01", "Synthetic rejection", "reject"));
  assert.equal(sent.state, "ambiguous");
  assertCounts(sent, { posts: 1, saved: 0, rejected: 1 });
  const verified = succeeded(await f.verify("rejected-ticket-01"));
  assert.equal(verified.state, "rejected");
  const repeated = succeeded(await f.attempt("rejected-ticket-01", "Synthetic rejection", "normal"));
  assert.equal(repeated.decision, "already_rejected");
  assertCounts(repeated, { posts: 1, saved: 0, rejected: 1 });
});

test("injected mismatches differ from every valid summary, including the former fixed fault text", async t => {
  const f = await fixture(t);
  for (const [index, summary] of ["Intentionally mismatched readback", "x".repeat(160), "Already ends with [injected mismatch]"].entries()) {
    const id = `mismatch-collision-${index}`;
    succeeded(await f.attempt(id, summary));
    const unresolved = succeeded(await f.verify(id, "mismatch"));
    assert.equal(unresolved.state, "ambiguous", summary);
    assert.equal(unresolved.decision, "unresolved");
    assert.ok(unresolved.events.some(event => event.type === "readback_unresolved" && event.detail.includes("readback_mismatch")));
    assertCounts(unresolved, { posts: 1, saved: 1 });
    const actual = succeeded(await f.verify(id, "none"));
    assert.equal(actual.state, "committed");
    assert.equal(actual.record.summary, summary);
  }
});

test("journal write failures after dispatch or readback report storage errors without replay", async t => {
  const f = await fixture(t);
  const failStorage = () => { throw Object.assign(new Error("Injected local disk write failure"), { code: "EIO" }); };
  t.mock.method(DurableEffectLedger.prototype, "recordAcknowledgement", failStorage);
  const failedAck = await f.attempt("failed-ack-ticket", "The server still saved this ticket");
  assert.equal(failedAck.status, 503);
  assert.equal(failedAck.data.error, "storage_unavailable");
  const afterAck = succeeded(await f.operation("failed-ack-ticket"));
  assertCounts(afterAck, { posts: 1, saved: 1 });
  assert.equal(afterAck.state, "ambiguous");
  assert.equal(afterAck.events.some(event => event.type === "transport_failed"), false, "a disk error is not a failed connection");
  assert.equal(succeeded(await f.attempt("failed-ack-ticket", "The server still saved this ticket")).decision, "retry_blocked");
  t.mock.restoreAll();
  assert.equal(succeeded(await f.verify("failed-ack-ticket")).state, "committed");

  succeeded(await f.attempt("failed-resolution-ticket", "Readback succeeds but journal cannot be written"));
  t.mock.method(DurableEffectLedger.prototype, "recordCommit", failStorage);
  const failedResolution = await f.verify("failed-resolution-ticket");
  assert.equal(failedResolution.status, 503);
  assert.equal(failedResolution.data.error, "storage_unavailable");
  const afterResolution = succeeded(await f.operation("failed-resolution-ticket"));
  assertCounts(afterResolution, { posts: 1, saved: 1 });
  assert.equal(afterResolution.state, "ambiguous");
  assert.equal(afterResolution.events.some(event => event.type === "readback_verified"), false);
  t.mock.restoreAll();
  const recovered = succeeded(await f.verify("failed-resolution-ticket"));
  assert.equal(recovered.state, "committed");
  assertCounts(recovered, { posts: 1, saved: 1 });
});

test("disconnect before save and an empty readback remain unresolved without a retry", async t => {
  const f = await fixture(t);
  const sent = succeeded(await f.attempt("absent-ticket-01", "No record was saved", "disconnect-before-save"));
  assert.equal(sent.state, "ambiguous");
  assertCounts(sent, { posts: 1, saved: 0 });
  const verified = succeeded(await f.verify("absent-ticket-01"));
  assert.equal(verified.state, "ambiguous", "a negative lookup is not evidence that retrying is safe");
  const repeated = succeeded(await f.attempt("absent-ticket-01", "No record was saved", "normal"));
  assert.equal(repeated.decision, "retry_blocked");
  assertCounts(repeated, { posts: 1, saved: 0 });
});

test("reusing an operation ID with changed content conflicts without modifying the saved record", async t => {
  const f = await fixture(t);
  succeeded(await f.attempt("conflict-ticket-01", "Original payload"));
  const conflict = await f.attempt("conflict-ticket-01", "Different payload");
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.error, "operation_conflict");
  const verified = succeeded(await f.verify("conflict-ticket-01"));
  assert.equal(verified.record.summary, "Original payload");
  assertCounts(verified, { posts: 1, saved: 1 });
});

test("competing identical commands dispatch once and concurrent readbacks resolve idempotently", { timeout: 10000 }, async t => {
  const f = await fixture(t);
  const attempts = await Promise.all(Array.from({ length: 12 }, () =>
    f.attempt("concurrent-ticket-01", "One business operation", "timeout-after-save")));
  for (const result of attempts) succeeded(result);
  assertCounts(succeeded(await f.operation("concurrent-ticket-01")), { posts: 1, saved: 1 });
  const verifications = await Promise.all(Array.from({ length: 10 }, () => f.verify("concurrent-ticket-01")));
  for (const result of verifications) {
    assert.equal(succeeded(result).state, "committed");
    assertCounts(result.data, { posts: 1, saved: 1 });
  }
  assertTimeline(succeeded(await f.operation("concurrent-ticket-01")).events);
});

test("the ticket service returns the original receipt for concurrent duplicate POSTs without another saved ticket", async t => {
  const f = await fixture(t);
  const operationId = "service-duplicate-01", summary = "The service also deduplicates";
  const initial = succeeded(await f.attempt(operationId, summary));
  const originalReceipt = initial.record.receiptId;
  const duplicateCount = 8;
  const replays = await Promise.all(Array.from({ length: duplicateCount }, () =>
    f.request("/service/tickets", { method: "POST", body: { operationId, summary, mode: "normal" } })));
  for (const result of replays) {
    assert.equal(result.status, 200);
    const replay = succeeded(result);
    assert.equal(replay.duplicate, true);
    assert.equal(replay.record.receiptId, originalReceipt);
    assert.equal(replay.record.summary, summary);
  }
  const observed = succeeded(await f.operation(operationId));
  assertCounts(observed, { posts: duplicateCount + 1, saved: 1 });
  assert.equal(observed.counts.duplicateRequests, duplicateCount);
  assert.equal(observed.events.filter(event => event.type === "ticket_saved").length, 1);
  const verified = succeeded(await f.verify(operationId));
  assert.equal(verified.state, "committed");
  assert.equal(verified.record.receiptId, originalReceipt);
});

test("a direct service POST cannot overwrite an existing operation with a different summary", async t => {
  const f = await fixture(t);
  const operationId = "service-conflict-01";
  const initial = succeeded(await f.attempt(operationId, "The original business payload"));
  const conflict = await f.request("/service/tickets", {
    method: "POST", body: { operationId, summary: "A conflicting business payload", mode: "normal" },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.error, "operation_conflict");
  const observed = succeeded(await f.operation(operationId));
  assert.deepEqual(observed.record, initial.record, "the original durable receipt must be preserved exactly");
  assertCounts(observed, { posts: 2, saved: 1 });
  assert.equal(observed.counts.duplicateRequests, 0, "a payload conflict is distinct from an identical replay");
  assert.ok(observed.events.some(event => event.type === "server_payload_conflict"));
});

test("server restart preserves confirmed and unresolved operations without redispatch", { timeout: 10000 }, async t => {
  const f = await fixture(t);
  succeeded(await f.attempt("restart-confirmed-01", "Keep the confirmed record"));
  succeeded(await f.verify("restart-confirmed-01"));
  const original = succeeded(await f.attempt("restart-pending-01", "Recover after server restart", "timeout-after-save"));
  await f.restart();
  const confirmed = succeeded(await f.attempt("restart-confirmed-01", "Keep the confirmed record"));
  assert.equal(confirmed.decision, "already_committed");
  assertCounts(confirmed, { posts: 1, saved: 1 });
  const pending = succeeded(await f.attempt("restart-pending-01", "Recover after server restart"));
  assert.equal(pending.decision, "retry_blocked");
  assert.equal(pending.state, "ambiguous");
  assert.deepEqual(pending.events.slice(0, original.events.length), original.events);
  assertCounts(pending, { posts: 1, saved: 1 });
  const recovered = succeeded(await f.verify("restart-pending-01"));
  assert.equal(recovered.state, "committed");
  assert.equal(recovered.record.summary, "Recover after server restart");
  assertCounts(recovered, { posts: 1, saved: 1 });
});

test("downloaded evidence contains the actual operation, ordered events, journal, and target counts", async t => {
  const f = await fixture(t);
  succeeded(await f.attempt("evidence-ticket-01", "Evidence can be inspected", "timeout-after-save"));
  succeeded(await f.verify("evidence-ticket-01"));
  const current = succeeded(await f.operation("evidence-ticket-01"));
  const evidence = succeeded(await f.request("/api/operations/evidence-ticket-01/evidence"));
  assert.equal(evidence.operation.operationId, "evidence-ticket-01");
  assert.equal(evidence.state, "committed");
  assert.deepEqual(evidence.counts, current.counts);
  assert.deepEqual(evidence.record, current.record);
  assert.deepEqual(evidence.events, current.events);
  assert.ok(Array.isArray(evidence.journal) && evidence.journal.length > 0);
  assertTimeline(evidence.events);
  assert.ok(evidence.events.some(event => event.type === "response_timeout"));
});

test("unknown operations and verification never create a write", async t => {
  const f = await fixture(t);
  for (const result of [
    await f.operation("missing-ticket-01"),
    await f.request("/api/operations/missing-ticket-01/evidence"),
    await f.verify("missing-ticket-01"),
  ]) assert.equal(result.status, 404);
  const later = succeeded(await f.attempt("missing-ticket-01", "Only this action writes"));
  assertCounts(later, { posts: 1, saved: 1 });
});

test("invalid IDs, summaries, modes, and verification faults fail before dispatch", async t => {
  const f = await fixture(t);
  const valid = { operationId: "validation-ticket-01", summary: "Valid synthetic input", mode: "normal" };
  const invalid = [
    { ...valid, operationId: "short" },
    { ...valid, operationId: "a".repeat(81) },
    { ...valid, operationId: "../escape-file" },
    { ...valid, operationId: "space in key" },
    { ...valid, operationId: 123456789 },
    { ...valid, summary: "   " },
    { ...valid, summary: "x".repeat(161) },
    { ...valid, summary: { text: "not a string" } },
    { ...valid, mode: "unknown-fault" },
  ];
  for (const body of invalid) {
    const result = await f.request("/api/attempt", { method: "POST", body });
    assert.equal(result.status, 400, JSON.stringify(body));
  }
  assert.equal((await f.operation(valid.operationId)).status, 404);
  succeeded(await f.attempt(valid.operationId, valid.summary));
  assert.equal((await f.verify(valid.operationId, "invented-fault")).status, 400);
  assertCounts(succeeded(await f.operation(valid.operationId)), { posts: 1, saved: 1 });
});

test("non-JSON, malformed JSON, and oversized bodies are rejected without reserving an operation", async t => {
  const f = await fixture(t);
  const cases = [
    { type: "text/plain", body: "operationId=malformed-ticket-01", status: 415 },
    { type: "application/json", body: '{"operationId":"malformed-ticket-01",', status: 400 },
    { type: "application/json", body: JSON.stringify({ operationId: "malformed-ticket-01", summary: "x".repeat(1024 * 1024), mode: "normal" }), status: 413 },
  ];
  for (const item of cases) {
    const response = await fetch(`${f.origin}/api/attempt`, {
      method: "POST", headers: { "content-type": item.type }, body: item.body,
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, item.status);
    await response.arrayBuffer();
  }
  assert.equal((await f.operation("malformed-ticket-01")).status, 404);
});

test("foreign origins and an unexpected Host cannot issue local writes", async t => {
  const f = await fixture(t);
  const body = { operationId: "foreign-ticket-01", summary: "Untrusted cross-origin command", mode: "normal" };
  for (const origin of ["https://untrusted.example", "null"]) {
    const result = await f.request("/api/attempt", { method: "POST", body, headers: { origin } });
    assert.equal(result.status, 403);
  }
  const wrongHost = await new Promise((resolve, reject) => {
    const request = http.request(`${f.origin}/api/attempt`, {
      method: "POST", headers: { host: "untrusted.example", "content-type": "application/json" },
    }, response => {
      response.resume();
      response.once("end", () => resolve(response.statusCode));
    });
    request.setTimeout(5000, () => request.destroy(new Error("Host check request timed out")));
    request.once("error", reject);
    request.end(JSON.stringify(body));
  });
  assert.equal(wrongHost, 403);
  assert.equal((await f.operation(body.operationId)).status, 404);
  const allowed = await f.request("/api/attempt", { method: "POST", body, headers: { origin: f.origin } });
  assertCounts(succeeded(allowed), { posts: 1, saved: 1 });
});

test("a corrupt operation request fails closed without deleting evidence or replaying", async t => {
  const f = await fixture(t);
  succeeded(await f.attempt("corrupt-request-01", "Retain the original operation"));
  const path = join(f.dataDir, "ops", "corrupt-request-01", "request.json");
  const original = await readFile(path);
  await writeFile(path, "{broken");
  for (const result of [
    await f.attempt("corrupt-request-01", "Retain the original operation"),
    await f.verify("corrupt-request-01"),
    await f.operation("corrupt-request-01"),
  ]) {
    assert.equal(result.status, 503);
    assert.equal(result.data.error, "storage_unavailable");
  }
  assert.equal(await readFile(path, "utf8"), "{broken", "the service must not reset a damaged reservation");
  // Restore only the test-corrupted bytes so the independent target counts are
  // readable again. The service itself must never perform this reset.
  await writeFile(path, original);
  assertCounts(succeeded(await f.operation("corrupt-request-01")), { posts: 1, saved: 1 });
});

test("a corrupt terminal resolution cannot authorize another write or report verified success", async t => {
  const f = await fixture(t);
  succeeded(await f.attempt("corrupt-resolution-01", "Preserve a completed write"));
  succeeded(await f.verify("corrupt-resolution-01"));
  const path = await findFile(f.dataDir, "resolution.json");
  assert.ok(path, "the terminal resolution must be persisted");
  const original = await readFile(path);
  await writeFile(path, "{");
  for (const result of [
    await f.attempt("corrupt-resolution-01", "Preserve a completed write"),
    await f.verify("corrupt-resolution-01"),
    await f.operation("corrupt-resolution-01"),
  ]) {
    assert.equal(result.status, 503);
    assert.equal(result.data.error, "storage_unavailable");
  }
  assert.equal(await readFile(path, "utf8"), "{");
  await writeFile(path, original);
  const restored = succeeded(await f.operation("corrupt-resolution-01"));
  assert.equal(restored.state, "committed");
  assertCounts(restored, { posts: 1, saved: 1 });
});
