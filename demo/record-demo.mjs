import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { startDemo } from "./server.mjs";
import { sourceIdentity } from "./source-identity.mjs";

// This captures real rendered browser frames. No timeline or counter is illustrated.
execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
const output = resolve(process.argv[2] || "docs/media");
await mkdir(output, { recursive: true });
const work = await mkdtemp(join(tmpdir(), "bridge-recording-"));
const app = await startDemo({ dataDir: join(work, "data") });
let browser, recording = true, capture;
let frameCount = 0;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1040 }, deviceScaleFactor: 1 });
  await page.goto(app.origin);
  const idle = () => page.waitForFunction(() => !document.querySelector("#new-example").disabled);
  await idle();
  const startedAt = new Date().toISOString();
  capture = (async () => {
    while (recording) {
      const frameStarted = Date.now();
      await page.screenshot({ path: join(work, `frame-${String(frameCount++).padStart(5, "0")}.png`) });
      await delay(Math.max(0, 200 - (Date.now() - frameStarted)));
    }
  })();
  await delay(1200);
  await page.locator(".workbench").evaluate(element => element.scrollIntoView({ block: "start" }));
  await page.locator("#submit-ticket").click(); await idle();
  await page.locator(".workbench").evaluate(element => element.scrollIntoView({ block: "start" }));
  assert.equal(await page.locator("#state-badge").textContent(), "Unresolved");
  await delay(1500);
  await page.locator("#retry-write").click(); await idle();
  assert.equal(await page.locator("#count-posts").textContent(), "1");
  await delay(1500);
  await page.locator("#verify-result").click(); await idle();
  await page.locator(".workbench").evaluate(element => element.scrollIntoView({ block: "start" }));
  assert.equal(await page.locator("#state-badge").textContent(), "Verified saved");
  await delay(2000);
  recording = false; await capture;
  await page.screenshot({ path: join(output, "demo-preview.png"), fullPage: true });
  const id = await page.locator("#operation-id").textContent();
  const state = await (await page.request.get(`${app.origin}/api/operations/${id}`)).json();
  assert.deepEqual(state.counts, { targetPosts: 1, savedTickets: 1, rejectedTickets: 0, duplicateRequests: 0 });
  assert.ok(state.events.some(event => event.type === "response_timeout"));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "5", "-i", join(work, "frame-%05d.png"),
    "-c:v", "libvpx-vp9", "-crf", "36", "-b:v", "0", "-pix_fmt", "yuv420p", join(output, "demo.webm")]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "5", "-i", join(work, "frame-%05d.png"),
    "-filter_complex", "scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3",
    "-loop", "0", join(output, "demo.gif")]);
  const mediaHashes = {};
  for (const name of ["demo.gif", "demo.webm", "demo-preview.png"]) mediaHashes[name] = createHash("sha256").update(await readFile(join(output, name))).digest("hex");
  await writeFile(join(output, "recording.json"), JSON.stringify({ result: "PASS", startedAt, completedAt: new Date().toISOString(),
    method: "Actual Chromium screenshots sampled at approximately 5 fps and encoded at 5 fps; no fabricated UI states.",
    node: process.version, chromium: browser.version(), frameCount, source: sourceIdentity(), mediaHashes, final: state }, null, 2) + "\n");
  console.log(`Recorded ${frameCount} real browser frames; one target POST, one saved ticket. Files: ${output}`);
} finally {
  recording = false;
  if (capture) await capture.catch(() => {});
  if (browser) await browser.close();
  await app.close();
  await rm(work, { recursive: true, force: true });
}
