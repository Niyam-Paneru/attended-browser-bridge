import http from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BrowserBridge } from "../src/bridge.js";
import { DurableEffectLedger } from "../src/durable-ledger.js";
import { fingerprint } from "../src/canonical.js";
import { authorize } from "../src/policy.js";
import { snapshotTicket, assertFreshSnapshot } from "../src/snapshot.js";
import { DemoStore, modes, operationIdPattern } from "./store.mjs";
import { json, problem, readJson, requestOnce } from "./http.mjs";

const publicDirectory = fileURLToPath(new URL("./public/", import.meta.url));
const faults = new Set(["none", "unavailable", "mismatch", "absent"]);

function checkId(id) {
  if (typeof id !== "string" || !operationIdPattern.test(id)) {
    throw problem(400, "invalid_operation_id", "Use 8–80 letters, numbers, underscores or hyphens for the operation ID.");
  }
  return id;
}

function checkPayload(body) {
  checkId(body.operationId);
  if (typeof body.summary !== "string" || !body.summary.trim() || body.summary.trim().length > 160 || !modes.has(body.mode)) {
    throw problem(400, "invalid_request", "Choose a scenario and enter a summary of 1–160 characters.");
  }
  return { operationId: body.operationId, summary: body.summary.trim(), mode: body.mode };
}

export async function startDemo({ dataDir = resolve(".demo-data"), port = 0, timeoutMs = 900, holdMs = 4000 } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535 || !Number.isFinite(timeoutMs) || timeoutMs < 20 ||
      !Number.isFinite(holdMs) || holdMs <= timeoutMs + 10) throw new Error("invalid_server_options");
  const store = new DemoStore(dataDir);
  const ledger = new DurableEffectLedger(join(dataDir, "ledger"));
  const bridge = new BrowserBridge({ ledger });
  const timers = new Set();
  let origin;

  function knownOperation(id) {
    const row = store.operation(checkId(id));
    if (!row) {
      if (store.isReserved(id)) throw new Error("incomplete_operation_reservation");
      throw problem(404, "operation_not_found", "No operation has been recorded with this ID.");
    }
    return row;
  }

  function view(id, decision = "observed") {
    const operation = knownOperation(id);
    const current = ledger.status(operation.effect);
    const events = store.timeline(id);
    const record = store.record(id);
    return {
      operation, state: current === "new" ? "ambiguous" : current, decision,
      counts: {
        targetPosts: events.filter(event => event.type === "target_post_received").length,
        savedTickets: record?.status === "saved" ? 1 : 0,
        rejectedTickets: record?.status === "rejected" ? 1 : 0,
        duplicateRequests: events.filter(event => event.type === "server_duplicate_suppressed").length,
      },
      record, events, journal: ledger.entries(operation.effect),
    };
  }

  async function attempt(body) {
    const input = checkPayload(body);
    const id = input.operationId;
    const previous = store.operation(id);
    if (previous) {
      if (previous.summary !== input.summary) throw problem(409, "operation_conflict", "This operation ID belongs to a different payload. The existing ticket was not changed.");
      const status = ledger.status(previous.effect);
      const decision = status === "committed" ? "already_committed" : status === "rejected" ? "already_rejected" : "retry_blocked";
      store.event(id, "bridge", "retry_blocked", "Repeat blocked before dispatch", "The same operation ID already has an intent. No target POST was sent.");
      return view(id, decision);
    }
    if (store.isReserved(id)) throw new Error("incomplete_operation_reservation");
    const effect = fingerprint({ origin, action: "submit", target: `support-ticket:${id}`, value: input.summary });
    store.reserve({ ...input, effect, createdAt: new Date().toISOString() });
    const now = Date.now();
    const request = { origin, action: "submit", target: `support-ticket:${id}`, value: input.summary,
      grant: { origins: [origin], actions: ["submit"], expiresAt: now + 5000 },
      snapshot: snapshotTicket({ origin, revision: 1, observedAt: now }), minRevision: 1, now };
    const prepared = bridge.prepare(request);
    if (prepared.stage !== "ready_for_single_write") throw new Error("intent_not_ready");
    store.event(id, "bridge", "intent_recorded", "Intent saved before the write", "The bridge reserves this operation ID in its durable ledger.");
    const checkBoundary = () => {
      const decision = authorize({ ...request, now: Date.now() });
      if (!decision.allowed) throw problem(403, decision.reason, "The synthetic grant expired before dispatch. The intent remains reserved.");
      assertFreshSnapshot(request.snapshot, { origin, minRevision: 1, now: Date.now(), maxAgeMs: 30_000 });
    };
    checkBoundary();
    ledger.recordDispatch(effect);
    store.event(id, "bridge", "dispatch_started", "One-shot dispatch boundary recorded", "At most one target POST is permitted; the service counts actual receipts separately.");
    checkBoundary(); // Disk flushing must not extend the grant's lifetime.
    let response;
    try {
      response = await requestOnce(`${origin}/service/tickets`, { method: "POST", body: input, timeoutMs });
    } catch (error) {
      const timeout = error.code === "RESPONSE_TIMEOUT";
      store.event(id, "bridge", timeout ? "response_timeout" : "transport_failed",
        timeout ? "Response deadline expired" : "Connection ended without a receipt",
        timeout ? `The request was aborted after ${timeoutMs} ms. This does not establish whether it saved.` : "The outcome remains unresolved. The bridge will not resend it.");
    }
    if (response) {
      // A concurrent verifier may already have resolved this effect. Failures to
      // persist this acknowledgement are storage errors, not transport failures.
      if (ledger.status(effect) === "ambiguous") ledger.recordAcknowledgement(effect, response.status);
      store.event(id, "bridge", "response_observed", `HTTP ${response.status} received`, "An HTTP response is an acknowledgement. A matching readback is still required.");
    }
    return view(id, "submitted");
  }

  async function verify(body) {
    const id = checkId(body.operationId), fault = body.fault ?? "none";
    if (!faults.has(fault)) throw problem(400, "invalid_fault", "Choose a supported readback fault.");
    const operation = knownOperation(id);
    const status = ledger.status(operation.effect);
    if (status === "committed" || status === "rejected") return view(id, `already_${status}`);
    if (!ledger.wasDispatched(operation.effect)) {
      store.event(id, "verification", "readback_unresolved", "Manual verification required", "There is an incomplete intent and no dispatch evidence. No write was sent by this verification.");
      return view(id, "unresolved");
    }
    store.event(id, "verification", "readback_started", "Read-only verification started", "A separate HTTP GET looks up the stable operation ID in the persisted ticket store.");
    let record;
    try {
      const result = await requestOnce(`${origin}/service/tickets/${id}?fault=${fault}`, { timeoutMs: 2000 });
      if (result.status !== 200) throw new Error(`readback_http_${result.status}`);
      record = result.body.record;
      if (!record) throw new Error("record_not_found");
      if (record.operationId !== id || record.summary !== operation.summary ||
          !["saved", "rejected"].includes(record.status) || typeof record.receiptId !== "string") throw new Error("readback_mismatch");
    } catch (error) {
      // Storage failures must surface as errors; do not disguise a broken ledger as an outage.
      ledger.status(operation.effect);
      store.event(id, "verification", "readback_unresolved", "Verification is inconclusive", `${error.message}. Keep the same ID; no write was retried.`);
      return view(id, "unresolved");
    }
    // Persisting a resolution is a local storage operation, not part of the GET.
    // Let its failure surface as storage_unavailable instead of calling it an outage.
    const resolution = record.status === "saved" ? "committed" : "rejected";
    const current = ledger.status(operation.effect);
    if (current === "ambiguous") {
      if (resolution === "committed") bridge.commit(operation.effect); else bridge.reject(operation.effect);
      store.event(id, "verification", "readback_verified", resolution === "committed" ? "Saved result verified" : "Rejection verified",
        `The operation ID and exact summary match receipt ${record.receiptId}. No POST was needed.`);
    } else if (current !== resolution) throw new Error("resolution_conflict");
    return view(id, "verified");
  }

  async function target(req, res) {
    const input = checkPayload(await readJson(req));
    const id = input.operationId;
    store.event(id, "server", "target_post_received", "Ticket service received the POST", "Counted at the service boundary, separately from the number of saved tickets.");
    const existing = store.record(id);
    if (existing) {
      if (existing.summary !== input.summary) {
        store.event(id, "server", "server_payload_conflict", "Conflicting payload rejected", "An existing operation ID cannot be reused for different content.");
        throw problem(409, "operation_conflict", "The existing operation has a different summary.");
      }
      store.event(id, "server", "server_duplicate_suppressed", "Service suppressed a duplicate", "The same key returns the original receipt without creating another ticket.");
      json(res, existing.status === "saved" ? 200 : 422, { record: existing, duplicate: true });
      return;
    }
    if (input.mode === "disconnect-before-save") {
      store.event(id, "server", "disconnected_before_save", "Connection closed before saving", "This injected failure creates no ticket. An absent readback still cannot authorize a retry.");
      res.destroy();
      return;
    }
    const record = { operationId: id, summary: input.summary, status: input.mode === "reject" ? "rejected" : "saved", receiptId: randomUUID(), savedAt: new Date().toISOString() };
    store.save(record);
    store.event(id, "server", record.status === "saved" ? "ticket_saved" : "ticket_rejected",
      record.status === "saved" ? "Ticket saved and flushed to disk" : "Rejection saved to disk", `Receipt ${record.receiptId}`);
    if (input.mode === "timeout-after-save") {
      store.event(id, "server", "response_withheld", "Response deliberately withheld", `The ticket is saved. The service waits ${holdMs} ms; the bridge deadline is ${timeoutMs} ms.`);
      const timer = setTimeout(() => { timers.delete(timer); if (!res.destroyed) json(res, 201, { record }); }, holdMs);
      timers.add(timer);
      res.once("close", () => { clearTimeout(timer); timers.delete(timer); });
      return;
    }
    json(res, record.status === "saved" ? 201 : 422, { record });
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.host !== new URL(origin).host ||
          (req.headers.origin && req.headers.origin !== origin) || req.headers["sec-fetch-site"] === "cross-site") {
        throw problem(403, "origin_not_allowed", "Use the exact local URL printed by this demo.");
      }
      const url = new URL(req.url, origin);
      if (req.method === "GET" && url.pathname === "/api/config") {
        json(res, 200, { origin, timeoutMs, holdMs, revision: 1 }); return;
      }
      if (req.method === "POST" && url.pathname === "/api/attempt") { json(res, 200, await attempt(await readJson(req))); return; }
      if (req.method === "POST" && url.pathname === "/api/verify") { json(res, 200, await verify(await readJson(req))); return; }
      const operationMatch = /^\/api\/operations\/([A-Za-z0-9_-]{8,80})(\/evidence)?$/.exec(url.pathname);
      if (req.method === "GET" && operationMatch) {
        if (operationMatch[2]) res.setHeader("content-disposition", `attachment; filename="${operationMatch[1]}-evidence.json"`);
        json(res, 200, view(operationMatch[1])); return;
      }
      if (req.method === "POST" && url.pathname === "/service/tickets") { await target(req, res); return; }
      const recordMatch = /^\/service\/tickets\/([A-Za-z0-9_-]{8,80})$/.exec(url.pathname);
      if (req.method === "GET" && recordMatch) {
        const id = recordMatch[1], fault = url.searchParams.get("fault") ?? "none";
        if (!faults.has(fault)) throw problem(400, "invalid_fault", "Unknown readback fault.");
        if (fault === "unavailable") { json(res, 503, { error: "injected_readback_outage" }); return; }
        const actual = store.record(id);
        const record = fault === "absent" ? null : fault === "mismatch" && actual ? { ...actual, summary: `${actual.summary} [injected mismatch]` } : actual;
        store.event(id, "server", "readback_served", "Ticket store read without writing", record ? "The lookup returned a record." : "The lookup returned no record.");
        json(res, 200, { record }); return;
      }
      const asset = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/style.css": ["style.css", "text/css"] }[url.pathname];
      if (req.method === "GET" && asset) {
        const content = readFileSync(join(publicDirectory, asset[0]));
        res.writeHead(200, { "content-type": `${asset[1]}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
        res.end(content); return;
      }
      throw problem(404, "not_found", "This route does not exist.");
    } catch (error) {
      if (!res.headersSent && !res.destroyed) json(res, error.status ?? 503, {
        error: error.code && error.status ? error.code : "storage_unavailable",
        message: error.status ? error.message : "Local evidence could not be read or saved. No automatic retry was made. Preserve the data directory and inspect it before continuing.",
      });
      else if (!res.destroyed) res.destroy();
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, dataDir: resolve(dataDir), async close() {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    const closed = once(server, "close");
    server.closeAllConnections(); server.close(); await closed;
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.includes("--help")) {
      console.log("Usage: npm start -- [--port 4173] [--data-dir .demo-data]\nOpen the exact 127.0.0.1 URL. Data persists locally; Ctrl+C stops the server.");
    } else {
      const options = { port: 4173 };
      for (let i = 0; i < args.length; i += 2) {
        if (args[i] === "--port" && args[i + 1]) options.port = Number(args[i + 1]);
        else if (args[i] === "--data-dir" && args[i + 1]) options.dataDir = resolve(args[i + 1]);
        else throw new Error("Unknown argument. Run npm start -- --help.");
      }
      const app = await startDemo(options);
      console.log(`Attended Browser Bridge\nOpen ${app.origin}\nSynthetic local data: ${app.dataDir}\nNo accounts, remote APIs or hosted services. Ctrl+C to stop.`);
      let stopping = false;
      const stop = async () => { if (stopping) return; stopping = true; await app.close(); };
      process.once("SIGINT", stop); process.once("SIGTERM", stop);
    }
  } catch (error) { console.error(`Cannot start demo: ${error.message}`); process.exitCode = 1; }
}
