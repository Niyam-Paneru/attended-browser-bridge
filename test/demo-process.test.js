import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));

function launch(dataDir, processes) {
  const child = spawn(process.execPath, ["demo/server.mjs", "--port", "0", "--data-dir", dataDir], {
    cwd: repository,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const entry = { child, output: "", errors: "", origin: null, exit: null };
  processes.push(entry);
  entry.closed = new Promise(resolve => {
    child.once("close", (code, signal) => { entry.exit = { code, signal }; resolve(entry.exit); });
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server did not start: ${entry.output}\n${entry.errors}`)), 5000);
    child.stdout.setEncoding("utf8").on("data", chunk => {
      entry.output += chunk;
      const match = /Open (http:\/\/127\.0\.0\.1:\d+)/.exec(entry.output);
      if (match && !entry.origin) {
        entry.origin = match[1];
        clearTimeout(timer);
        resolve(entry);
      }
    });
    child.stderr.setEncoding("utf8").on("data", chunk => { entry.errors += chunk; });
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("close", () => {
      clearTimeout(timer);
      if (!entry.origin) reject(new Error(`Server exited before listening: ${entry.output}\n${entry.errors}`));
    });
  });
  return ready;
}

async function stop(entry) {
  if (entry.exit) return;
  entry.child.kill("SIGTERM");
  const force = setTimeout(() => entry.child.kill("SIGKILL"), 1000);
  try { await entry.closed; }
  finally { clearTimeout(force); }
}

async function jsonRequest(origin, path, body) {
  const response = await fetch(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  return { status: response.status, ok: response.ok, data: await response.json() };
}

test("an actual process killed after saving recovers by readback and never sends a second target POST", { timeout: 15000 }, async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "bridge-process-crash-"));
  const processes = [];
  t.after(async () => {
    try { await Promise.all(processes.map(stop)); }
    finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  const operationId = "process-crash-ticket-01";
  const summary = "Synthetic ticket survives abrupt process termination";
  const first = await launch(dataDir, processes);
  let requestSettled = false;
  const interruptedRequest = jsonRequest(first.origin, "/api/attempt", {
    operationId, summary, mode: "timeout-after-save",
  }).then(
    response => { requestSettled = true; return { kind: "response", ...response }; },
    error => { requestSettled = true; return { kind: "transport_error", name: error.name }; },
  );

  let saved;
  const deadline = performance.now() + 3000;
  while (performance.now() < deadline) {
    const observed = await jsonRequest(first.origin, `/api/operations/${operationId}`);
    if (observed.ok && observed.data.record?.status === "saved" &&
        observed.data.events.some(event => event.type === "ticket_saved")) {
      saved = observed.data;
      break;
    }
    assert.equal(requestSettled, false, "the write request must still be awaiting its response before interruption");
    await delay(10);
  }
  assert.ok(saved, "the read-only observation must find the persisted ticket before the process is killed");
  assert.equal(saved.counts.targetPosts, 1);
  assert.equal(saved.counts.savedTickets, 1);
  assert.equal(saved.state, "ambiguous");
  assert.equal(requestSettled, false, "kill the server before the write caller gets an API receipt");
  assert.equal(first.child.kill("SIGKILL"), true);
  const [exit, interrupted] = await Promise.all([first.closed, interruptedRequest]);
  assert.ok(exit.signal === "SIGKILL" || exit.code !== 0, "the first process must have terminated abruptly");
  if (interrupted.kind === "response") {
    assert.equal(interrupted.data.state, "ambiguous", "an interrupted caller cannot receive verified success");
  } else assert.equal(interrupted.kind, "transport_error");

  const restarted = await launch(dataDir, processes);
  assert.notEqual(restarted.child.pid, first.child.pid, "recovery must run in another OS process");
  const repeated = await jsonRequest(restarted.origin, "/api/attempt", { operationId, summary, mode: "normal" });
  assert.equal(repeated.ok, true, JSON.stringify(repeated.data));
  assert.equal(repeated.data.decision, "retry_blocked");
  assert.equal(repeated.data.state, "ambiguous");
  assert.equal(repeated.data.counts.targetPosts, 1);
  assert.equal(repeated.data.counts.savedTickets, 1);
  assert.equal(repeated.data.record.receiptId, saved.record.receiptId);
  const verified = await jsonRequest(restarted.origin, "/api/verify", { operationId, fault: "none" });
  assert.equal(verified.ok, true, JSON.stringify(verified.data));
  assert.equal(verified.data.state, "committed");
  assert.equal(verified.data.record.operationId, operationId);
  assert.equal(verified.data.record.summary, summary);
  assert.equal(verified.data.record.receiptId, saved.record.receiptId);
  assert.equal(verified.data.counts.targetPosts, 1);
  assert.equal(verified.data.counts.savedTickets, 1);
  const terminalRepeat = await jsonRequest(restarted.origin, "/api/attempt", { operationId, summary, mode: "normal" });
  assert.equal(terminalRepeat.ok, true, JSON.stringify(terminalRepeat.data));
  assert.equal(terminalRepeat.data.decision, "already_committed");
  assert.equal(terminalRepeat.data.counts.targetPosts, 1);
  assert.equal(terminalRepeat.data.counts.savedTickets, 1);
  t.diagnostic(JSON.stringify({
    platform: process.platform,
    interruptedPid: first.child.pid,
    restartedPid: restarted.child.pid,
    interruptionSignal: exit.signal,
    callerOutcome: interrupted.kind,
    initialOrigin: first.origin,
    restartedOrigin: restarted.origin,
    targetPosts: terminalRepeat.data.counts.targetPosts,
    savedTickets: terminalRepeat.data.counts.savedTickets,
  }));
});
