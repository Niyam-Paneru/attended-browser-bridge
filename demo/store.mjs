import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const operationIdPattern = /^[A-Za-z0-9_-]{8,80}$/;
export const modes = new Set(["normal", "timeout-after-save", "reject", "disconnect-before-save"]);

function syncDirectory(directory) {
  // File contents are flushed on all platforms. Directory fsync is unavailable on Windows.
  if (process.platform === "win32") return;
  const fd = openSync(directory, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function readRecord(path) {
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

function writeExclusive(path, record, directory) {
  const fd = openSync(path, "wx", 0o600);
  try { writeFileSync(fd, JSON.stringify(record) + "\n"); fsyncSync(fd); }
  finally { closeSync(fd); }
  syncDirectory(directory);
}

export class DemoStore {
  constructor(directory) {
    this.directory = resolve(directory);
    this.operations = join(this.directory, "ops");
    this.tickets = join(this.directory, "tickets");
    mkdirSync(this.operations, { recursive: true, mode: 0o700 });
    mkdirSync(this.tickets, { recursive: true, mode: 0o700 });
    this.eventPath = join(this.directory, "events.jsonl");
    this.events = existsSync(this.eventPath)
      ? readFileSync(this.eventPath, "utf8").split("\n").filter(Boolean).map(JSON.parse) : [];
    for (const [index, event] of this.events.entries()) {
      if (event.seq !== index + 1 || !Number.isFinite(Date.parse(event.at)) ||
          !operationIdPattern.test(event.operationId) || typeof event.type !== "string") {
        throw new Error("invalid_event_journal");
      }
    }
  }

  operation(id) {
    const row = readRecord(join(this.operations, id, "request.json"));
    if (row && (row.operationId !== id || typeof row.summary !== "string" || !row.summary.trim() ||
        row.summary.length > 160 || !modes.has(row.mode) || typeof row.effect !== "string" ||
        !Number.isFinite(Date.parse(row.createdAt)))) throw new Error("invalid_operation_record");
    return row;
  }

  reserve(row) {
    const directory = join(this.operations, row.operationId);
    // Directory creation is the reservation. A partial reservation never becomes a fresh write.
    mkdirSync(directory, { mode: 0o700 });
    syncDirectory(this.operations);
    writeExclusive(join(directory, "request.json"), row, directory);
  }

  isReserved(id) { return existsSync(join(this.operations, id)); }

  record(id) {
    const row = readRecord(join(this.tickets, `${id}.json`));
    if (row && (row.operationId !== id || typeof row.summary !== "string" ||
        !["saved", "rejected"].includes(row.status) || typeof row.receiptId !== "string" ||
        !Number.isFinite(Date.parse(row.savedAt)))) throw new Error("invalid_ticket_record");
    return row;
  }

  save(row) { writeExclusive(join(this.tickets, `${row.operationId}.json`), row, this.tickets); }

  event(operationId, source, type, title, detail = "") {
    const row = { seq: this.events.length + 1, at: new Date().toISOString(), operationId, source, type, title, detail };
    const fd = openSync(this.eventPath, "a", 0o600);
    try { appendFileSync(fd, JSON.stringify(row) + "\n"); fsyncSync(fd); }
    finally { closeSync(fd); }
    this.events.push(row);
    return row;
  }

  timeline(id) { return this.events.filter(event => event.operationId === id); }
}
