const $ = id => document.getElementById(id);
const storageKey = "attended-bridge-demo:current:v1";
const modes = new Set(["normal", "timeout-after-save", "reject", "disconnect-before-save"]);
const defaultSummary = "Reset notification preferences";
const descriptions = {
  "timeout-after-save": "The write completes before the client’s deadline expires.",
  normal: "The server saves the ticket and returns a response. Verification is still a separate step.",
  reject: "The server records an explicit rejection. A matching readback establishes that outcome.",
  "disconnect-before-save": "The connection closes without a saved ticket. An absent lookup does not authorize a replay.",
};
let operation;
let latest = null;
let busy = false;
let guided = false;
let initializing = true;
let pollingGeneration = 0;
let config = null;
let storageAvailable = true;
let storageBlocked = false;
let storageRead = false;
let observedStorage = null;

function validOperation(saved) {
  return saved && typeof saved.operationId === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(saved.operationId)
    && typeof saved.summary === "string" && saved.summary.length <= 160
    && modes.has(saved.mode) && typeof saved.started === "boolean"
    && (!saved.started || Boolean(saved.summary.trim()));
}

function blockStorage() {
  storageAvailable = false;
  storageBlocked = true;
  message("The saved operation could not be safely retained. Its stored bytes have been left unchanged. Restore a known operation ID below. Reload first if storage access was denied or the record changed elsewhere. No new write will be sent while recovery is needed.", true);
}

function message(text, error = false) {
  const element = $(error ? "error" : "notice");
  element.textContent = text;
  element.hidden = !text;
}

function saveOperation({ recovery = false } = {}) {
  try {
    // A comparison detects intervening changes; it is not an atomic multi-tab lock.
    if (!storageRead || (storageBlocked && !recovery) || localStorage.getItem(storageKey) !== observedStorage) {
      blockStorage();
      return false;
    }
    const next = JSON.stringify(operation);
    localStorage.setItem(storageKey, next);
    observedStorage = next;
    storageAvailable = true;
    storageBlocked = false;
    return true;
  } catch {
    blockStorage();
    return false;
  }
}

function recoverOperation() {
  try {
    observedStorage = localStorage.getItem(storageKey);
    storageRead = true;
    if (observedStorage !== null) {
      const saved = JSON.parse(observedStorage);
      if (!validOperation(saved)) throw new Error("invalid_saved_operation");
      return { operationId: saved.operationId, summary: saved.summary, mode: saved.mode, started: saved.started };
    }
    return { operationId: crypto.randomUUID(), summary: defaultSummary, mode: "timeout-after-save", started: false };
  } catch {
    blockStorage();
    return { operationId: "", summary: "", mode: "timeout-after-save", started: false };
  }
}

async function request(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.message || data.error || `HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function operationPath() { return `/api/operations/${encodeURIComponent(operation.operationId)}`; }

function updateControls() {
  $("summary").disabled = initializing || storageBlocked || operation.started || busy;
  $("mode").disabled = initializing || storageBlocked || operation.started || busy;
  $("submit-ticket").disabled = initializing || operation.started || busy || !storageAvailable;
  $("verify-result").disabled = initializing || !operation.started || busy;
  $("retry-write").disabled = initializing || storageBlocked || !operation.started || busy;
  $("readback-fault").disabled = initializing || storageBlocked || busy;
  $("new-example").disabled = initializing || storageBlocked || busy;
  $("run-demo").disabled = initializing || busy || operation.started || !storageAvailable;
  $("run-demo").textContent = guided ? "Running local demo…" : "› Run short demo";
  $("operation-id").textContent = operation.operationId || "Recovery required";
  $("storage-recovery").hidden = !storageBlocked;
  $("recover-operation").disabled = initializing || busy;
  $("recovery-id").disabled = initializing || busy;
  $("mode-description").textContent = descriptions[operation.mode];
  $("submit-ticket").textContent = busy && !latest ? "Processing…" : operation.started ? "Submission locked" : "Submit one ticket →";
}

function phase(id, state, detail) {
  const element = $(id);
  element.className = `phase ${state}`;
  element.querySelector("small").textContent = detail;
}

function renderTimeline(events) {
  const list = $("timeline");
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 65;
  const fragment = document.createDocumentFragment();
  const start = events.length ? Date.parse(events[0].at) : 0;
  for (const event of events) {
    const item = document.createElement("li");
    const type = String(event.type || "");
    item.className = /timeout|blocked|unresolved|unavailable|mismatch|disconnect|absent/.test(type) ? "warning" : /saved|committed|verified|confirmed/.test(type) ? "success" : "";
    item.dataset.eventType = type;
    const sequence = document.createElement("span");
    sequence.className = "timeline-sequence";
    sequence.textContent = String(event.seq).padStart(2, "0");
    const content = document.createElement("div");
    const title = document.createElement("p");
    title.className = "event-title";
    title.textContent = event.title || type;
    const detail = document.createElement("p");
    detail.className = "event-detail";
    detail.textContent = typeof event.detail === "string" ? event.detail : event.detail ? JSON.stringify(event.detail) : "";
    const source = document.createElement("p");
    source.className = "event-source";
    source.textContent = event.source || "recorded event";
    content.append(title, detail, source);
    const time = document.createElement("time");
    time.className = "event-time";
    const elapsed = Date.parse(event.at) - start;
    time.textContent = Number.isFinite(elapsed) ? `+${(elapsed / 1000).toFixed(3)}s` : "—";
    time.dateTime = event.at || "";
    time.title = event.at || "";
    item.append(sequence, content, time);
    fragment.append(item);
  }
  list.replaceChildren(fragment);
  if (nearBottom) list.scrollTop = list.scrollHeight;
  $("timeline-empty").hidden = events.length > 0;
  $("event-count").textContent = events.length ? `${events.length} recorded events` : "No events yet";
}

function render(data = latest) {
  if (data?.operation?.operationId && data.operation.operationId !== operation.operationId) return;
  if (data) latest = data;
  const counts = data?.counts || {};
  $("count-posts").textContent = counts.targetPosts ?? 0;
  $("count-saved").textContent = counts.savedTickets ?? 0;
  $("count-rejected").textContent = counts.rejectedTickets ?? 0;
  $("count-duplicates").textContent = counts.duplicateRequests ?? 0;
  const state = data?.state || (storageBlocked && !operation.operationId ? "recovery" : operation.started ? "ambiguous" : "new");
  const badge = $("state-badge");
  badge.className = `state-badge ${state === "new" ? "ready" : state}`;
  if (state === "recovery") {
    badge.textContent = "Recovery required";
    $("evidence-title").textContent = "The previous operation is unknown.";
    $("state-explanation").textContent = "The browser record could not be read. A fresh ID would hide the earlier attempt. Restore its ID to look up the server record without submitting a ticket.";
    for (const id of ["posts", "saved", "rejected", "duplicates"]) $("count-" + id).textContent = "—";
  } else if (state === "committed") {
    badge.textContent = "Verified saved";
    $("evidence-title").textContent = "One ticket. Verified.";
    $("state-explanation").textContent = "A separate readback matched this operation and its exact payload. Repeating the same write stays blocked.";
  } else if (state === "rejected") {
    badge.textContent = "Verified rejected";
    $("evidence-title").textContent = "Rejection verified.";
    $("state-explanation").textContent = "The readback matched the server’s rejection. This is a known outcome; repeating this operation does not send it again.";
  } else if (state === "ambiguous") {
    const waitingForResponse = busy && !data?.events?.some(event => ["response_timeout", "transport_failed", "response_observed"].includes(event.type));
    badge.textContent = waitingForResponse ? "In progress" : "Unresolved";
    $("evidence-title").textContent = waitingForResponse ? "Following the evidence…" : "The outcome needs verification.";
    $("state-explanation").textContent = counts.savedTickets
      ? "The service has a saved ticket. The bridge still needs a matching readback before it can confirm the outcome. A repeated write is blocked."
      : "The operation has started, but a verified result is not established. A missing response or an empty lookup is not permission to submit it again.";
  } else {
    badge.textContent = "Ready";
    $("evidence-title").textContent = "No request sent.";
    $("state-explanation").textContent = "Start with the form or run the guided demo. The timeline and counters come from this server’s recorded events.";
  }
  const journal = data?.journal || [];
  const dispatched = journal.some(entry => entry.kind === "dispatch_boundary");
  const acknowledged = journal.find(entry => entry.kind === "response_observed");
  phase("phase-attempt", dispatched ? "done" : operation.started ? "unresolved" : "", dispatched ? "Dispatch recorded" : operation.started ? "Intent / recovering" : "Not recorded");
  phase("phase-response", acknowledged ? "done" : dispatched ? "unresolved" : "", acknowledged ? `HTTP ${acknowledged.httpStatus}` : dispatched ? "No response observed" : "Not observed");
  phase("phase-verified", state === "committed" || state === "rejected" ? "done" : operation.started ? "unresolved" : "", state === "committed" ? "Saved record matched" : state === "rejected" ? "Rejection matched" : operation.started ? "Unresolved" : "Not performed");
  renderTimeline(data?.events || []);
  $("record-json").textContent = data?.record ? JSON.stringify(data.record, null, 2) : "No server record is available for this operation.";
  $("record-label").textContent = data?.record ? "Record available" : "None available";
  const download = $("download-evidence");
  const downloadable = Boolean(data?.operation);
  download.href = downloadable ? `${operationPath()}/evidence` : "#";
  download.setAttribute("aria-disabled", String(!downloadable));
  download.tabIndex = downloadable ? 0 : -1;
  updateControls();
}

function startPolling() {
  const generation = ++pollingGeneration;
  const id = operation.operationId;
  async function poll() {
    if (generation !== pollingGeneration) return;
    try {
      const data = await request(`/api/operations/${encodeURIComponent(id)}`);
      if (generation === pollingGeneration && operation.operationId === id) render(data);
    } catch {
      // The POST may not have reserved an operation yet. This read never resubmits it.
    }
    if (generation === pollingGeneration) setTimeout(poll, 200);
  }
  void poll();
}

async function attempt() {
  if (storageBlocked) throw new Error("Restore the saved operation before attempting a write.");
  if (!operation.started) {
    if (!$("ticket-form").reportValidity()) throw new Error("Enter a ticket summary before submitting.");
    operation.summary = $("summary").value.trim();
    operation.mode = $("mode").value;
    if (!operation.summary) throw new Error("Enter a ticket summary containing text.");
    operation.started = true;
  }
  if (!saveOperation()) throw new Error("The operation ID could not be retained. Nothing was submitted by this action.");
  updateControls();
  startPolling();
  try {
    const data = await request("/api/attempt", { operationId: operation.operationId, summary: operation.summary, mode: operation.mode });
    render(data);
    return data;
  } finally {
    pollingGeneration++;
  }
}

async function verify(fault = $("readback-fault").value) {
  const data = await request("/api/verify", { operationId: operation.operationId, fault });
  render(data);
  return data;
}

async function act(action) {
  if (busy) return;
  busy = true;
  message("");
  message("", true);
  updateControls();
  try {
    await action();
  } catch (error) {
    const detail = error.name === "AbortError" ? "The local bridge did not reply before the page’s deadline." : error.message;
    message(`${detail} No automatic retry was made. Verify the existing operation or use recovery before another write.`, true);
    try {
      const data = await request(operationPath());
      render(data);
    } catch {
      // Preserve the last observed state and the stable ID when readback also fails.
    }
  } finally {
    busy = false;
    guided = false;
    pollingGeneration++;
    render();
  }
}

$("ticket-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!operation.started) void act(async () => {
    const data = await attempt();
    message(data.state === "ambiguous" ? "The attempt is unresolved. Use “Verify saved result” to read what the service recorded." : "The operation result is available below.");
  });
});

$("retry-write").addEventListener("click", () => void act(async () => {
  const data = await attempt();
  message(["retry_blocked", "already_committed", "already_rejected"].includes(data.decision)
    ? "Same operation, no new target write. The bridge retained its earlier intent and suppressed the repeat."
    : "The service returned the recorded state for this operation. Inspect the timeline and target POST count.");
}));

$("verify-result").addEventListener("click", () => void act(async () => {
  const data = await verify();
  message(data.state === "committed" ? "Verified: the saved ticket matches the operation and its payload."
    : data.state === "rejected" ? "Verified: the service rejected this operation."
      : "Verification did not establish the outcome. The write remains unresolved and repeats stay blocked.");
}));

$("run-demo").addEventListener("click", () => {
  if (operation.started || busy) return;
  guided = true;
  operation.mode = "timeout-after-save";
  $("mode").value = operation.mode;
  void act(async () => {
    const first = await attempt();
    if (first.state !== "ambiguous" || first.counts.targetPosts !== 1 || first.counts.savedTickets !== 1
      || !first.events.some(event => event.type === "response_timeout")) {
      throw new Error("The guided run did not observe one saved ticket followed by a response timeout. Inspect the recorded evidence.");
    }
    message("The response timed out. Next, try the same operation ID and inspect whether another target write occurs.");
    await new Promise(resolve => setTimeout(resolve, 900));
    const repeat = await attempt();
    if (repeat.decision !== "retry_blocked" || repeat.counts.targetPosts !== first.counts.targetPosts
      || repeat.counts.savedTickets !== first.counts.savedTickets) {
      throw new Error("The repeated operation did not produce the expected blocked-write evidence. Inspect the recorded events.");
    }
    message("The repeated write was blocked. Now read the service’s existing record.");
    await new Promise(resolve => setTimeout(resolve, 900));
    const data = await verify("none");
    if (data.state !== "committed" || data.counts.targetPosts !== 1 || data.counts.savedTickets !== 1) {
      throw new Error("The guided run did not establish a single matching saved result. Inspect the recorded evidence.");
    }
    message("Demo complete: response timed out, repeat suppressed, saved result verified. Download the JSON to inspect this run.");
  });
});

$("new-example").addEventListener("click", () => {
  if (busy || storageBlocked) return;
  if (operation.started && latest?.state !== "committed" && latest?.state !== "rejected"
    && !window.confirm("This operation is still unresolved. A new example creates a different ticket with a new ID; it does not retry or resolve this one. Continue?")) return;
  pollingGeneration++;
  const previousOperation = operation;
  operation = { operationId: crypto.randomUUID(), summary: defaultSummary, mode: "timeout-after-save", started: false };
  if (!saveOperation()) { operation = previousOperation; render(); return; }
  latest = null;
  $("summary").value = operation.summary;
  $("mode").value = operation.mode;
  $("readback-fault").value = "none";
  $("record-details").open = false;
  message("New operation ID created. Earlier server records remain in the local data directory.");
  message("", true);
  render();
});

$("mode").addEventListener("change", () => {
  operation.mode = $("mode").value;
  saveOperation();
  updateControls();
});
$("summary").addEventListener("input", () => {
  if (operation.started) return;
  operation.summary = $("summary").value;
  saveOperation();
  render();
});
$("download-evidence").addEventListener("click", event => {
  if (event.currentTarget.getAttribute("aria-disabled") === "true") event.preventDefault();
});

$("recovery-form").addEventListener("submit", event => {
  event.preventDefault();
  if (busy || initializing || !$("recovery-form").reportValidity()) return;
  const id = $("recovery-id").value.trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id)) return;
  busy = true;
  updateControls();
  void (async () => {
    const previous = operation;
    try {
      // This is a lookup only. A 404 never authorizes a new submission.
      const data = await request(`/api/operations/${encodeURIComponent(id)}`);
      const recovered = { operationId: data.operation?.operationId, summary: data.operation?.summary,
        mode: data.operation?.mode, started: true };
      if (recovered.operationId !== id || !validOperation(recovered)) throw new Error("The server returned a mismatched operation.");
      operation = recovered;
      if (!saveOperation({ recovery: true })) {
        operation = previous;
        throw new Error("The recovered ID could not be saved. Reload after restoring storage access; the previous record is unchanged.");
      }
      latest = null;
      $("summary").value = operation.summary;
      $("mode").value = operation.mode;
      message("", true);
      render(data);
      message("Restored the existing operation from a read-only lookup. No ticket was submitted. Use Verify saved result if its outcome is unresolved.");
    } catch (error) {
      message(`${error.message} Recovery remains blocked; no ticket was submitted.`, true);
    } finally {
      busy = false;
      render();
    }
  })();
});

async function initialize() {
  operation = recoverOperation();
  $("summary").value = operation.summary;
  $("mode").value = operation.mode;
  if (!storageBlocked) saveOperation();
  render();
  try {
    config = await request("/api/config");
    if (Number.isFinite(config.timeoutMs)) {
      descriptions["timeout-after-save"] = `The server saves first, then withholds its response beyond the bridge’s ${config.timeoutMs} ms deadline.`;
      updateControls();
    }
    if (operation.started) {
      const data = await request(operationPath());
      render(data);
      message("Restored the same operation ID and read its server state. No write was sent during page recovery.");
    }
  } catch (error) {
    let detail = "The local service could not be read. Check that npm start is running, then reload this page. The operation ID is retained.";
    if (storageBlocked) {
      detail = "The local service could not be read, and browser storage still needs recovery. Restore access and reload. No ticket was submitted during recovery.";
    } else if (error.status === 404) {
      detail = "The local lookup was unavailable. Its operation ID is retained; no write was sent during recovery.";
    }
    message(detail, true);
  } finally {
    initializing = false;
    updateControls();
  }
}

void initialize();
