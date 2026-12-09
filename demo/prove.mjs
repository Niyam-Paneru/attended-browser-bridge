import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { startDemo } from "./server.mjs";
import { sourceIdentity } from "./source-identity.mjs";

const dataDir = await mkdtemp(join(tmpdir(), "bridge-demo-"));
let app;
const steps = [];
const startedAt = new Date().toISOString();
const operationId = "demo-timeout-001";
const input = { operationId, summary: "Reset notification preferences", mode: "timeout-after-save" };
async function post(route, body) {
  const response = await fetch(`${app.origin}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal(response.status, 200);
  return response.json();
}
function step(name, state) {
  steps.push({ name, state: state.state, decision: state.decision, counts: state.counts });
  console.log(`${steps.length}. ${name}: ${state.state}; target POSTs=${state.counts.targetPosts}, saved tickets=${state.counts.savedTickets}`);
}
try {
  app = await startDemo({ dataDir, timeoutMs: 150, holdMs: 1000 });
  const timedOut = await post("/api/attempt", input);
  assert.equal(timedOut.state, "ambiguous");
  assert.equal(timedOut.counts.targetPosts, 1);
  assert.equal(timedOut.counts.savedTickets, 1);
  const saved = timedOut.events.find(event => event.type === "ticket_saved");
  const timeout = timedOut.events.find(event => event.type === "response_timeout");
  assert.ok(saved && timeout && saved.seq < timeout.seq, "the durable save must precede a real response timeout");
  step("Saved, then the response deadline expired", timedOut);

  const repeated = await post("/api/attempt", input);
  assert.equal(repeated.decision, "retry_blocked");
  assert.equal(repeated.counts.targetPosts, 1);
  step("Same write attempted again; dispatch blocked", repeated);

  const outage = await post("/api/verify", { operationId, fault: "unavailable" });
  assert.equal(outage.state, "ambiguous");
  step("Verification service unavailable; still unresolved", outage);

  await app.close();
  app = await startDemo({ dataDir, timeoutMs: 150, holdMs: 1000 });
  const restart = await post("/api/attempt", input);
  assert.equal(restart.decision, "retry_blocked");
  assert.equal(restart.counts.targetPosts, 1);
  step("Service reopened; duplicate still blocked", restart);

  const verified = await post("/api/verify", { operationId, fault: "none" });
  assert.equal(verified.state, "committed");
  assert.equal(verified.record.operationId, operationId);
  assert.equal(verified.record.summary, input.summary);
  step("Read-only lookup matched the stored receipt", verified);

  const final = await post("/api/attempt", input);
  assert.equal(final.decision, "already_committed");
  assert.deepEqual(final.counts, { targetPosts: 1, savedTickets: 1, rejectedTickets: 0, duplicateRequests: 0 });
  step("Confirmed operation replay suppressed", final);
  const evidence = { schemaVersion: 1, startedAt, completedAt: new Date().toISOString(), result: "PASS",
    command: "npm run demo", runtime: { node: process.version, platform: process.platform, arch: process.arch },
    source: sourceIdentity(), scope: "Real local HTTP and disk persistence. This command does not launch a browser.", steps, final };
  if (process.argv[2]) {
    await mkdir(dirname(process.argv[2]), { recursive: true });
    await writeFile(process.argv[2], JSON.stringify(evidence, null, 2) + "\n");
    console.log(`Evidence written to ${process.argv[2]}`);
  }
  console.log("PASS: one target POST, one saved ticket, a real timeout, verified readback, no duplicate write.");
} finally {
  if (app) await app.close();
  await rm(dataDir, { recursive: true, force: true });
}
