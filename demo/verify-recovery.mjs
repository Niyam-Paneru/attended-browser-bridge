import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { startDemo } from './server.mjs';
import { sourceIdentity } from './source-identity.mjs';

const key = 'attended-bridge-demo:current:v1';
const work = await mkdtemp(join(tmpdir(), 'bridge-recovery-'));
const app = await startDemo({ dataDir: work, timeoutMs: 100, holdMs: 500 });
const checks = [], errors = [];
let browser;
const pass = name => { checks.push({ name, result: 'PASS' }); console.log(`PASS ${name}`); };
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await context.newPage();
  const requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (r.method() !== 'GET') requests.push(new URL(r.url()).pathname); });
  const ready = () => page.waitForFunction(() => !document.querySelector('#recover-operation').disabled);
  const raw = () => page.evaluate(k => localStorage.getItem(k), key);
  const recover = async id => {
    await page.locator('#recovery-id').fill(id);
    await page.locator('#recover-operation').click();
    await ready();
  };
  await page.goto(app.origin); await ready();
  await page.locator('#mode').selectOption('normal');
  await page.locator('#submit-ticket').click(); await ready();
  const id = await page.locator('#operation-id').textContent();
  const saved = await raw();
  const readback = async () => (await context.request.get(`${app.origin}/api/operations/${id}`)).json();
  assert.equal((await readback()).counts.targetPosts, 1);

  // Malformed JSON, valid JSON of the wrong shape, and unsupported fields fail closed.
  for (const damaged of ['{damaged-record', 'null', '[]', JSON.stringify({ ...JSON.parse(saved), summary: 'x'.repeat(161) }), JSON.stringify({ ...JSON.parse(saved), mode: 'unknown-mode' })]) {
    await page.evaluate(([k,v]) => localStorage.setItem(k,v), [key,damaged]);
    const before = requests.length;
    await page.reload(); await ready();
    assert.equal(await raw(), damaged);
    assert.equal(await page.locator('#state-badge').textContent(), 'Recovery required');
    assert.equal(await page.locator('#count-posts').textContent(), '—');
    for (const button of ['submit-ticket','run-demo','retry-write','new-example']) assert.equal(await page.locator('#'+button).isDisabled(), true, button);
    assert.equal(requests.length, before, 'reload must not POST');
  }
  pass('damaged and unsupported browser records are preserved; no new identity or write');
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({width, height:900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `recovery overflow at ${width}`);
    assert.equal(await page.locator('#recover-operation').isVisible(), true);
  }
  if (process.env.BRIDGE_UI_ARTIFACT_DIR) {
    await mkdir(process.env.BRIDGE_UI_ARTIFACT_DIR, {recursive:true});
    await page.screenshot({path:join(process.env.BRIDGE_UI_ARTIFACT_DIR,'recovery.png'),fullPage:true});
  }
  pass('recovery controls fit narrow and desktop viewports');

  const damaged = await raw();
  await recover('missing-operation-123');
  assert.equal(await raw(), damaged);
  assert.equal(await page.locator('#submit-ticket').isDisabled(), true);
  assert.match(await page.locator('#error').textContent(), /no ticket was submitted/);
  pass('absent server lookup leaves recovery blocked and preserves the damaged record');

  await page.route('**/api/operations/mismatched-operation', route => route.fulfill({json:{operation:{operationId:'different-operation',summary:'wrong',mode:'normal'}}}));
  await recover('mismatched-operation');
  assert.equal(await raw(), damaged);
  assert.match(await page.locator('#error').textContent(), /mismatched operation/);
  assert.equal(await page.locator('#submit-ticket').isDisabled(), true);
  await page.unroute('**/api/operations/mismatched-operation');
  pass('mismatched lookup cannot replace the damaged browser record');

  const beforeRecovery = requests.length;
  await recover(id);
  assert.equal(requests.length, beforeRecovery, 'recovery must be GET only');
  assert.equal(JSON.parse(await raw()).operationId, id);
  assert.equal(JSON.parse(await raw()).started, true);
  assert.equal(await page.locator('#state-badge').textContent(), 'Unresolved');
  await page.locator('#verify-result').click(); await ready();
  assert.equal(await page.locator('#state-badge').textContent(), 'Verified saved');
  assert.equal((await readback()).counts.targetPosts, 1);
  assert.equal((await readback()).counts.savedTickets, 1);
  pass('known ID is recovered through a GET; separate verification confirms the original ticket');

  // Storage changes after page load are not overwritten on the next action.
  await page.locator('#new-example').click(); await ready();
  const foreign = JSON.stringify({ ...JSON.parse(saved), operationId: 'another-operation-123' });
  await page.evaluate(([k,v]) => localStorage.setItem(k,v), [key,foreign]);
  const beforeConflict = requests.length;
  await page.locator('#submit-ticket').click(); await ready();
  assert.equal(await raw(), foreign);
  assert.equal(requests.length, beforeConflict);
  assert.equal(await page.locator('#new-example').isDisabled(), true);
  assert.equal(await page.locator('#retry-write').isDisabled(), true);
  pass('an intervening browser-storage change blocks dispatch without overwriting it');

  // A quota/security exception on write must preserve the prior bytes, even after a successful GET.
  await page.evaluate(k => localStorage.setItem(k,'{quota-test'), key);
  await page.reload(); await ready();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); }; });
  const beforeQuota = requests.length;
  await recover(id);
  assert.equal(await raw(), '{quota-test');
  assert.equal(requests.length, beforeQuota);
  assert.equal(await page.locator('#submit-ticket').isDisabled(), true);
  pass('failed recovery persistence keeps the original bytes and submits no ticket');
  await context.close();

  const denied = await browser.newContext();
  await denied.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  const deniedPage = await denied.newPage();
  await deniedPage.route('**/api/config', route => route.fulfill({status:404,json:{error:'unavailable'}}));
  deniedPage.on('pageerror', e => errors.push(e.message));
  const deniedWrites=[];
  deniedPage.on('request', r => {if(r.method()!=='GET') deniedWrites.push(r.url());});
  await deniedPage.goto(app.origin);
  await deniedPage.waitForFunction(() => !document.querySelector('#recover-operation').disabled);
  assert.equal(await deniedPage.locator('#state-badge').textContent(), 'Recovery required');
  assert.equal(await deniedPage.locator('#submit-ticket').isDisabled(), true);
  assert.match(await deniedPage.locator('#error').textContent(), /browser storage still needs recovery/);
  assert.doesNotMatch(await deniedPage.locator('#error').textContent(), /ID is retained/);
  assert.deepEqual(deniedWrites, []);
  pass('denied storage reads show recovery without minting an ID or submitting');
  await denied.close();

  // The server supports underscores; a valid retained ID must not be discarded.
  const underscore = await browser.newContext();
  await underscore.addInitScript(({key}) => localStorage.setItem(key, JSON.stringify({operationId:'retained_id_123',summary:'draft',mode:'normal',started:false})), {key});
  const underscorePage = await underscore.newPage();
  await underscorePage.goto(app.origin);
  await underscorePage.waitForFunction(() => !document.querySelector('#submit-ticket').disabled);
  assert.equal(await underscorePage.locator('#operation-id').textContent(), 'retained_id_123');
  pass('valid retained underscore IDs remain compatible with the server contract');
  await underscore.close();

  assert.deepEqual(errors, []);
  const report={result:'PASS',scope:'Linux Chromium browser storage recovery; not Windows or multi-tab atomicity',completedAt:new Date().toISOString(),node:process.version,chromium:browser.version(),source:sourceIdentity(),checks,browserErrors:errors};
  if(process.argv[2]) {await mkdir(dirname(process.argv[2]),{recursive:true});await writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');}
  console.log(`PASS ${checks.length} recovery browser checks`);
} finally {
  if(browser) await browser.close();
  await app.close();
  await rm(work,{recursive:true,force:true});
}
