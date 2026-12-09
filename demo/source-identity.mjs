import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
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
  try { commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { /* Archives have no .git. */ }
  return { commit, files: hashes, sha256: createHash("sha256").update(JSON.stringify(hashes)).digest("hex") };
}
