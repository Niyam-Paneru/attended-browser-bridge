import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

// Hash executable code, tests and dependency metadata; exclude generated evidence/docs.
export function sourceIdentity() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const hashes = {};
  function walk(path) {
    for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) hashes[relative(root, full).replaceAll("\\", "/")] = createHash("sha256").update(readFileSync(full)).digest("hex");
    }
  }
  for (const directory of ["src", "demo", "examples", "test"]) walk(join(root, directory));
  for (const name of ["package.json", "package-lock.json"]) hashes[name] = createHash("sha256").update(readFileSync(join(root, name))).digest("hex");
  let commit = null;
  try {
    const options = { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] };
    const topLevel = execFileSync("git", ["rev-parse", "--show-toplevel"], options).replace(/\r?\n$/, "");
    // Git searches parent directories. An archive unpacked inside another repo
    // must not attribute its source bytes to that unrelated repository's HEAD.
    if (realpathSync(topLevel) === realpathSync(root)) {
      commit = execFileSync("git", ["rev-parse", "HEAD"], options).trim();
    }
  } catch { /* Archives, missing Git, and unborn checkouts have no commit identity. */ }
  return { commit, files: hashes, sha256: createHash("sha256").update(JSON.stringify(hashes)).digest("hex") };
}
