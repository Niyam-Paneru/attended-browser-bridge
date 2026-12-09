import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { startDemo } from "./server.mjs";
import { sourceIdentity } from "./source-identity.mjs";

const work = await mkdtemp(join(tmpdir(), "bridge-ui-"));
const app = await startDemo({ dataDir: work, timeoutMs: 300, holdMs: 1500 });
let browser;
const checks = [], errors = [], externalRequests = [];
function pass(name) { checks.push({ name, result: "PASS" }); console.log(`PASS ${name}`); }
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (new URL(request.url()).origin !== app.origin) externalRequests.push(request.url()); });
  page.on("dialog", dialog => dialog.accept());
  await page.goto(app.origin);
  const idle = () => page.waitForFunction(() => !document.querySelector("#new-example").disabled);
  const count = async id => Number(await page.locator(`#count-${id}`).textContent());
  const opId = () => page.locator("#operation-id").textContent();
  const evidence = async () => (await context.request.get(`${app.origin}/api/operations/${await opId()}`)).json();
  const newExample = async () => { await page.locator("#new-example").click(); await idle(); };
  const submit = async () => { await page.locator("#submit-ticket").click(); await idle(); };
  const verify = async fault => {
    await page.locator(".fault-controls").evaluate(element => { element.open = true; });
    await page.locator("#readback-fault").selectOption(fault);
    await page.locator("#verify-result").click(); await idle();
  };
  await idle();
  assert.equal(await count("posts"), 0);
  await page.locator("#run-demo").click();
  await page.waitForFunction(() => document.querySelector("#notice").textContent.startsWith("Demo complete:"));
  await idle();
  assert.equal(await page.locator("#state-badge").textContent(), "Verified saved");
  assert.deepEqual([await count("posts"), await count("saved"), await count("duplicates")], [1, 1, 0]);
  const guided = await evidence();
  assert.equal(guided.state, "committed");
  for (const event of ["ticket_saved", "response_timeout", "retry_blocked", "readback_verified"]) {
    assert.ok(guided.events.some(row => row.type === event), event);
    assert.equal(await page.locator(`[data-event-type="${event}"]`).count(), 1);
  }
  pass("guided browser demo shows timeout, blocked repeat, and verified saved record");

  await page.locator("#retry-write").click(); await idle();
  const retained = await opId();
  await page.reload(); await idle();
  assert.equal(await opId(), retained);
  assert.deepEqual([await count("posts"), await count("saved")], [1, 1]);
  assert.equal((await evidence()).state, "committed");
  pass("repeat button and page reload retain the operation without a second target POST");

  const downloadEvent = page.waitForEvent("download");
  await page.locator("#download-evidence").click();
  const download = await downloadEvent;
  assert.equal(await download.failure(), null);
  assert.equal(download.suggestedFilename(), `${retained}-evidence.json`);
  pass("evidence JSON downloads from the visible page");

  await newExample();
  await page.locator("#mode").selectOption("normal");
  const literal = '<img src=x onerror="alert(1)">';
  await page.locator("#summary").fill(literal);
  await submit();
  assert.equal(await page.locator("#state-badge").textContent(), "Unresolved");
  for (const fault of ["unavailable", "mismatch", "absent"]) {
    await verify(fault);
    assert.equal(await page.locator("#state-badge").textContent(), "Unresolved");
    assert.deepEqual([await count("posts"), await count("saved")], [1, 1]);
  }
  await verify("none");
  assert.equal((await evidence()).record.summary, literal);
  await page.locator("#record-details").evaluate(element => { element.open = true; });
  assert.ok((await page.locator("#record-json").textContent()).includes("<img src=x"));
  assert.equal(await page.locator("#record-json img").count(), 0);
  pass("201 acknowledgement and failed readbacks stay unresolved; payload renders as text");

  await newExample(); await page.locator("#mode").selectOption("reject"); await submit(); await verify("none");
  assert.equal(await page.locator("#state-badge").textContent(), "Verified rejected");
  assert.deepEqual([await count("posts"), await count("saved"), await count("rejected")], [1, 0, 1]);
  pass("explicit rejection is visibly distinct from an unknown write");

  await newExample(); await page.locator("#mode").selectOption("disconnect-before-save"); await submit(); await verify("none");
  await page.locator("#retry-write").click(); await idle();
  assert.equal(await page.locator("#state-badge").textContent(), "Unresolved");
  assert.deepEqual([await count("posts"), await count("saved")], [1, 0]);
  pass("missing record after disconnect remains unresolved and cannot replay");

  await newExample(); await page.locator("#mode").selectOption("normal");
  await page.locator("#submit-ticket").dblclick(); await idle();
  assert.deepEqual([await count("posts"), await count("saved")], [1, 1]);
  pass("double-clicking the submit control does not create a second target POST");

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${width}px overflow`);
    await page.locator("#retry-write").scrollIntoViewIfNeeded();
    assert.equal(await page.locator("#retry-write").isVisible(), true);
  }
  pass("mobile and desktop layouts fit their viewport and keep actions reachable");
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  pass("no browser JavaScript exceptions or external resource requests");
  const report = { result: "PASS", completedAt: new Date().toISOString(), command: "npm run test:ui",
    node: process.version, chromium: browser.version(), platform: `${process.platform}/${process.arch}`,
    source: sourceIdentity(), checks, browserErrors: errors, externalRequests, guidedRun: guided };
  if (process.argv[2]) { await mkdir(dirname(process.argv[2]), { recursive: true }); await writeFile(process.argv[2], JSON.stringify(report, null, 2) + "\n"); }
  console.log(`PASS ${checks.length} browser UI checks (Chromium ${browser.version()})`);
} finally {
  if (browser) await browser.close();
  await app.close();
  await rm(work, { recursive: true, force: true });
}
