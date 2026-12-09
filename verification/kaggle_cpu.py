"""Bounded, CPU-only Linux verification with recorded source and dependency hashes.

Run with Python 3.12+; see docs/kaggle.md. No Kaggle credentials are read by this
program. The same program can run on an ordinary Linux x64 machine.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
import traceback
import urllib.request
from datetime import datetime, timezone


REPOSITORY = "https://github.com/Niyam-Paneru/attended-browser-bridge.git"
NODE_RELEASES = {
    "24.22.3": "4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb",
    "20.20.2": "df770b2a6f130ed8627c9782c988fda9669fa23898329a61a871e32f965e007d",
}
BROWSER_PACKAGE = {
    "name": "bridge-verification-browser", "version": "1.0.0", "private": True,
    "dependencies": {"@sparticuz/chromium": "158.0.1"},
}
BROWSER_LOCK = {
    "name": "bridge-verification-browser", "version": "1.0.0", "lockfileVersion": 3,
    "requires": True, "packages": {
        "": {"name": "bridge-verification-browser", "version": "1.0.0",
               "dependencies": {"@sparticuz/chromium": "158.0.1"}},
        "node_modules/@sparticuz/chromium": {
            "version": "158.0.1",
            "resolved": "https://registry.npmjs.org/@sparticuz/chromium/-/chromium-158.0.1.tgz",
            "integrity": "sha512-Dke+49EVhHZTFiaNV65V7+U0WCQMvQp1cDSs14zy5lSPu5hQgkv0Z13L9JOCfTKMGImHEhN9R/BlOugLE+G5Vw==",
            "license": "MIT", "dependencies": {"modern-tar": "^0.8.7"},
            "engines": {"node": "^22.17.0 || ^24.0.0 || >=26.0.0"},
        },
        "node_modules/modern-tar": {
            "version": "0.8.7",
            "resolved": "https://registry.npmjs.org/modern-tar/-/modern-tar-0.8.7.tgz",
            "integrity": "sha512-q17gyzLiCw2wf/Rcl5c3EA5ynB2hOHb5+qMpbaILOQBaTiBx9bumfXC5sMk0wQrVoLtlBhW77dJTnLArlczsGg==",
            "license": "MIT", "engines": {"node": ">=18.0.0"},
        },
    },
}


def stamp():
    return datetime.now(timezone.utc).isoformat()


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path, value):
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def process_identity(pid):
    """Read only PID ancestry/start time; never process arguments or environment."""
    try:
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
        return int(fields[1]), fields[19]
    except (OSError, ValueError, IndexError):
        return None


def kill_process_tree(process):
    # Chromium starts a detached process group. Killing only npm's group would
    # leave that descendant alive. Bind each PID to its observed start time.
    identities = {int(path.name): process_identity(int(path.name))
                  for path in Path("/proc").iterdir() if path.name.isdecimal()}
    pending, descendants = [process.pid], []
    while pending:
        parent = pending.pop()
        for pid, identity in identities.items():
            if identity is not None and identity[0] == parent:
                descendants.append((pid, identity))
                pending.append(pid)
    for pid, identity in reversed(descendants):
        if process_identity(pid) == identity:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    # Reaping is bounded too; a child inheriting stdout cannot extend this wait.
    process.wait(timeout=5)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True, help="Full public Git commit SHA")
    parser.add_argument("--source-sha256", required=True, help="Expected sourceIdentity() SHA256")
    parser.add_argument("--output", required=True, type=Path, help="New evidence directory; never overwritten")
    args = parser.parse_args(argv)
    if not re.fullmatch(r"[0-9a-f]{40}", args.commit):
        parser.error("--commit must be a full lowercase Git SHA")
    if not re.fullmatch(r"[0-9a-f]{64}", args.source_sha256):
        parser.error("--source-sha256 must be a lowercase SHA256")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    began = time.monotonic()
    deadline = began + 780
    report = {
        "schemaVersion": 1, "result": "FAIL", "startedAt": stamp(),
        "repository": REPOSITORY, "expectedCommit": args.commit,
        "expectedSourceSha256": args.source_sha256,
        "runnerSha256": sha256(__file__),
        "environment": {"python": platform.python_version(), "system": platform.system(),
                        "machine": platform.machine(), "release": platform.release()},
        "compute": {"acceleratorRequested": "cpu", "internalDeadlineSeconds": 780,
                    "providerRuntimeBoundSeconds": 900, "gpuUsedByProgram": False},
        "steps": [], "checks": {}, "artifacts": {},
    }

    def run(name, command, cwd, env=None, timeout=180):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Verification exceeded its internal deadline")
        started = time.monotonic()
        print(f"START {name}: {json.dumps(command)}", flush=True)
        timed_out = False
        log = output / f"{name}.log"
        with log.open("wb") as destination:
            # A regular file avoids an unbounded pipe drain if Chromium inherits
            # stdout and outlives the direct npm child after a timeout.
            process = subprocess.Popen(command, cwd=cwd, env=env, stdout=destination,
                                       stderr=subprocess.STDOUT, start_new_session=True)
            try:
                process.wait(timeout=min(timeout, remaining))
            except subprocess.TimeoutExpired:
                timed_out = True
                kill_process_tree(process)
        data = log.read_bytes()
        report["steps"].append({"name": name, "command": command,
                                "exitCode": process.returncode, "timedOut": timed_out,
                                "seconds": round(time.monotonic() - started, 3)})
        print(f"END {name}: exit={process.returncode} timeout={timed_out}", flush=True)
        if timed_out or process.returncode != 0:
            raise RuntimeError(f"{name} failed; see {name}.log: {data.decode('utf-8', 'replace')[-1600:]}")
        return data.decode("utf-8", "replace").strip()

    try:
        if platform.system() != "Linux" or platform.machine() not in ("x86_64", "AMD64"):
            raise RuntimeError("This optional verifier requires Linux x64; the local app has no such restriction")
        with tempfile.TemporaryDirectory(prefix="attended-bridge-verify-") as temp:
            work = Path(temp)
            repo = work / "repository"
            repo.mkdir()
            env = dict(os.environ, GIT_TERMINAL_PROMPT="0", npm_config_audit="false", npm_config_fund="false")
            run("git-init", ["git", "init", "--quiet"], repo, env)
            run("git-fetch", ["git", "fetch", "--depth=1", REPOSITORY, args.commit], repo, env)
            run("git-checkout", ["git", "checkout", "--detach", "FETCH_HEAD"], repo, env)
            actual_commit = run("git-identity", ["git", "rev-parse", "HEAD"], repo, env)
            if actual_commit != args.commit:
                raise RuntimeError("Fetched Git revision differs from the requested revision")
            report["sourceCommit"] = actual_commit
            report["nodeReleases"] = {}
            node_envs = {}
            for version, expected_hash in NODE_RELEASES.items():
                archive = work / f"node-v{version}-linux-x64.tar.xz"
                url = f"https://nodejs.org/dist/v{version}/{archive.name}"
                request = urllib.request.Request(url, headers={"User-Agent": "attended-bridge-verifier/1"})
                print(f"DOWNLOAD Node {version}", flush=True)
                with urllib.request.urlopen(request, timeout=60) as response, archive.open("wb") as target:
                    while chunk := response.read(1024 * 1024):
                        target.write(chunk)
                        if time.monotonic() >= deadline:
                            raise TimeoutError("Download exceeded the verification deadline")
                observed_hash = sha256(archive)
                if observed_hash != expected_hash:
                    raise RuntimeError(f"Node {version} archive checksum mismatch")
                # Only a checksum-verified official Node release is extracted.
                with tarfile.open(archive) as bundle:
                    bundle.extractall(work, filter="data")
                node_bin = work / f"node-v{version}-linux-x64" / "bin"
                node_envs[version] = dict(env, PATH=str(node_bin) + os.pathsep + env.get("PATH", ""))
                observed_version = run(f"node-{version}", [str(node_bin / "node"), "--version"], repo, node_envs[version])
                if observed_version != f"v{version}":
                    raise RuntimeError("Extracted Node reports a different version")
                report["nodeReleases"][version] = {"url": url, "archiveSha256": observed_hash,
                                                    "binarySha256": sha256(node_bin / "node")}
            node24 = node_envs["24.22.3"]
            identity_js = "import {sourceIdentity} from './demo/source-identity.mjs'; console.log(JSON.stringify(sourceIdentity()))"
            identity = json.loads(run("source-identity", ["node", "--input-type=module", "-e", identity_js], repo, node24))
            if identity["sha256"] != args.source_sha256 or identity["commit"] != args.commit:
                raise RuntimeError("Executable source or commit identity does not match the reviewed candidate")
            report["source"] = identity
            for version, node_env in node_envs.items():
                tap = run(f"tests-node-{version}", ["npm", "test", "--", "--test-reporter=tap"], repo, node_env)
                totals = {name: int(value) for name, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", tap, re.M)}
                if not totals.get("tests") or totals.get("pass") != totals["tests"] or any(totals.get(k, -1) != 0 for k in ("fail", "cancelled", "skipped", "todo")):
                    raise RuntimeError(f"Incomplete or unsuccessful Node {version} TAP totals: {totals}")
                report["checks"][f"node-{version}"] = totals
                run(f"http-node-{version}", ["npm", "run", "demo", "--", str(output / f"http-node-{version}.json")], repo, node_env)
                proof = json.loads((output / f"http-node-{version}.json").read_text())
                if proof["result"] != "PASS" or proof["source"] != identity:
                    raise RuntimeError("HTTP proof failed or reported different source bytes")
            run("install-playwright", ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], repo, node24)
            browser = work / "browser"
            browser.mkdir()
            write_json(browser / "package.json", BROWSER_PACKAGE)
            write_json(browser / "package-lock.json", BROWSER_LOCK)
            write_json(output / "browser-package-lock.json", BROWSER_LOCK)
            run("install-chromium", ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], browser, node24)
            cache = work / "browser-cache"
            cache.mkdir()
            browser_env = dict(node24, TMPDIR=str(cache))
            extraction = "import c from '@sparticuz/chromium'; console.log(await c.executablePath())"
            executable = run("extract-chromium", ["node", "--input-type=module", "-e", extraction], browser, browser_env)
            browser_env["CHROMIUM_PATH"] = executable
            report["chromium"] = {"package": "@sparticuz/chromium@158.0.1", "binarySha256": sha256(executable)}
            run("browser-ui", ["npm", "run", "test:ui", "--", str(output / "ui.json")], repo, browser_env)
            ui = json.loads((output / "ui.json").read_text())
            if ui["result"] != "PASS" or ui["source"] != identity:
                raise RuntimeError("UI evidence failed or source identity changed")
            report["checks"]["browserUi"] = len(ui["checks"])
            report["chromium"]["version"] = ui["chromium"]
            run("native-browser", ["npm", "run", "demo:browser", "--", str(output / "native-browser.json")], repo, browser_env, timeout=240)
            native = json.loads((output / "native-browser.json").read_text())
            if native["totals"]["result"] != "PASS":
                raise RuntimeError("Native browser proof failed")
            report["checks"]["nativeBrowser"] = native["totals"]
            final_identity = json.loads(run("source-identity-after", ["node", "--input-type=module", "-e", identity_js], repo, node24))
            if final_identity != identity:
                raise RuntimeError("Executable source changed during verification")
        report["result"] = "PASS"
    except Exception as error:
        report["result"] = "FAIL"
        report["error"] = f"{type(error).__name__}: {error}"
        (output / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
    finally:
        report["completedAt"] = stamp()
        report["elapsedSeconds"] = round(time.monotonic() - began, 3)
        report["artifacts"] = {path.name: {"sha256": sha256(path), "bytes": path.stat().st_size}
                               for path in sorted(output.iterdir()) if path.is_file() and path.name != "report.json"}
        write_json(output / "report.json", report)
        print(json.dumps({"result": report["result"], "reportSha256": sha256(output / "report.json"),
                          "checks": report["checks"], "error": report.get("error")}), flush=True)
    if report["result"] != "PASS":
        raise SystemExit(1)
    return report


if __name__ == "__main__":
    main()
