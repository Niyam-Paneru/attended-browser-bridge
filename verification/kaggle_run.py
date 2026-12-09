"""Paste this complete file into a Kaggle CPU Python notebook; enable internet.
It runs the exact reviewed revision below. No credentials, dataset or GPU required.
See docs/kaggle.md for scope, output files, and the recorded provider receipt.
"""
import hashlib
from pathlib import Path
import tempfile
import urllib.request

COMMIT = "25352ba2f552e77bda3a6047bcc7a4121860c6b4"
RUNNER_SHA256 = "d1eea1aeeac749d3af873f4494a5a7a05ea115a8e853648f827d8134ebb50368"
SOURCE_SHA256 = "342822ff1cefcbe51823350f7df1b0b8ef9b5201a3fa5125926674d6d587f593"
URL = f"https://raw.githubusercontent.com/Niyam-Paneru/attended-browser-bridge/{COMMIT}/verification/kaggle_cpu.py"

with urllib.request.urlopen(URL, timeout=60) as response:
    source = response.read(1024 * 1024 + 1)
if len(source) > 1024 * 1024 or hashlib.sha256(source).hexdigest() != RUNNER_SHA256:
    raise RuntimeError("Downloaded verifier differs from the reviewed source")
base = Path("/kaggle/working") if Path("/kaggle/working").is_dir() else Path.cwd()
with tempfile.TemporaryDirectory(prefix="attended-bridge-launcher-") as temporary:
    runner = Path(temporary) / "kaggle_cpu.py"
    runner.write_bytes(source)
    namespace = {"__name__": "attended_bridge_verifier", "__file__": str(runner)}
    exec(compile(source, str(runner), "exec"), namespace)
    namespace["main"]([
        "--commit", COMMIT, "--source-sha256", SOURCE_SHA256,
        "--output", str(base / "attended-bridge-evidence"),
    ])

