import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("an unchanged archive never inherits its enclosing repository's commit, while its own checkout reports HEAD", async t => {
  try { execFileSync("git", ["--version"], { stdio: "ignore" }); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    t.skip("Git is unavailable; the checkout-attribution fixture requires a local Git executable.");
    return;
  }
  const temporary = await mkdtemp(join(tmpdir(), "bridge-source-identity-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  // Isolate fixture repositories from a caller's Git directory, signing, hooks,
  // and identity configuration. Nothing is committed to the project under test.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = join(temporary, "absent-global-git-config");
  const git = (cwd, ...args) => execFileSync("git", args, {
    cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const commit = (cwd, message) => git(cwd,
    "-c", "user.name=Source identity fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "-m", message);
  const identify = cwd => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
    "import { sourceIdentity } from './demo/source-identity.mjs'; console.log(JSON.stringify(sourceIdentity()));",
  ], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));

  const archive = join(temporary, "standalone archive");
  for (const name of ["src", "demo", "examples", "test"]) await mkdir(join(archive, name), { recursive: true });
  await cp(fileURLToPath(new URL("../demo/source-identity.mjs", import.meta.url)), join(archive, "demo", "source-identity.mjs"));
  await writeFile(join(archive, "src", "fixture.js"), "export const message = 'same archive bytes';\n");
  await writeFile(join(archive, "package.json"), '{"name":"identity-fixture","type":"module"}\n');
  await writeFile(join(archive, "package-lock.json"), '{"name":"identity-fixture","lockfileVersion":3,"packages":{}}\n');
  const standalone = identify(archive);
  assert.equal(standalone.commit, null, "an archive has no source commit metadata");

  const outer = join(temporary, "unrelated repository");
  await mkdir(outer);
  git(outer, "init", "--quiet");
  commit(outer, "Unrelated surrounding repository");
  const outerCommit = git(outer, "rev-parse", "HEAD");
  const nested = join(outer, "unpacked archive");
  await cp(archive, nested, { recursive: true });
  const nestedArchive = identify(nested);
  assert.equal(nestedArchive.commit, null,
    `the archive must not claim unrelated parent commit ${outerCommit}`);
  assert.deepEqual(nestedArchive.files, standalone.files, "moving an unchanged archive preserves its file evidence");
  assert.equal(nestedArchive.sha256, standalone.sha256);

  git(nested, "init", "--quiet");
  git(nested, "add", ".");
  commit(nested, "The actual project checkout");
  const projectCommit = git(nested, "rev-parse", "HEAD");
  assert.notEqual(projectCommit, outerCommit);
  const checkout = identify(nested);
  assert.equal(checkout.commit, projectCommit, "a real project checkout reports its own HEAD");
  assert.equal(checkout.sha256, standalone.sha256, "adding Git metadata does not change executable source bytes");
});
