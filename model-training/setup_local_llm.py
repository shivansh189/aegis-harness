#!/usr/bin/env python3
"""
Aegis Local Neural Model Installer ($0, Zero API Key)
=====================================================
Downloads:
  1. Official prebuilt Windows x64 CPU `llama-server.exe` from ggml-org/llama.cpp
  2. Real `Qwen2.5-3B-Instruct` quantized GGUF (`qwen2.5-3b-instruct-q4_k_m.gguf`, ~2.1 GB)
     from HuggingFace into `.aegis-runs/models/` (gitignored).

Once installed, runs natively with AVX2 on your 12-core Intel CPU and exposes a true
OpenAI-compatible streaming API at http://127.0.0.1:8080/v1/chat/completions.
"""

from __future__ import annotations

import json
import sys
import tarfile
import time
import urllib.request
import zipfile
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / ".aegis-runs" / "models"
BIN_DIR = MODELS_DIR / "llama-bin"
GGUF_NAME = "qwen2.5-3b-instruct-q4_k_m.gguf"
GGUF_PATH = MODELS_DIR / GGUF_NAME
GGUF_URL = f"https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/{GGUF_NAME}"
LLAMA_RELEASES_API = "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8"


def download_file(url: str, dest: Path, label: str, max_retries: int = 20) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")

    for attempt in range(1, max_retries + 1):
        existing = tmp.stat().st_size if tmp.exists() else 0
        headers = {"User-Agent": "AegisHarness-Installer/1.0"}
        if existing > 0:
            headers["Range"] = f"bytes={existing}-"
            print(f"[{label}] Resuming from {existing / (1024*1024):.1f} MB (attempt {attempt}/{max_retries})...", flush=True)

        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                status = getattr(resp, "status", 200)
                if existing > 0 and status == 206:
                    mode = "ab"
                    done = existing
                    remaining = int(resp.headers.get("Content-Length") or 0)
                    total = existing + remaining if remaining > 0 else 0
                else:
                    mode = "wb"
                    done = 0
                    total = int(resp.headers.get("Content-Length") or 0)

                last_pct = int((done / total) * 100) if total > 0 else -10
                with tmp.open(mode) as f:
                    while True:
                        chunk = resp.read(1024 * 1024)
                        if not chunk:
                            break
                        f.write(chunk)
                        done += len(chunk)
                        if total > 0:
                            pct = int((done / total) * 100)
                            if pct >= last_pct + 5 or done >= total:
                                print(f"[{label}] {pct:3d}% ({done / (1024*1024):.1f} / {total / (1024*1024):.1f} MB)", flush=True)
                                last_pct = pct

            if total == 0 or done >= total:
                tmp.replace(dest)
                return
            print(f"[{label}] Stream ended early at {done / (1024*1024):.1f} / {total / (1024*1024):.1f} MB; retrying...", flush=True)
        except Exception as err:
            print(f"[{label}] Connection hiccup ({err}); resuming in 3s...", flush=True)
            if attempt == max_retries:
                raise
            time.sleep(3)


def install_llama_server() -> Path:
    exe_candidates = list(BIN_DIR.rglob("llama-server.exe")) if BIN_DIR.exists() else []
    if exe_candidates:
        print(f"[llama.cpp] Already installed: {exe_candidates[0]}", flush=True)
        return exe_candidates[0]

    print("[llama.cpp] Querying latest Windows x64 CPU release...", flush=True)
    req = urllib.request.Request(LLAMA_RELEASES_API, headers={"User-Agent": "AegisHarness-Installer/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        releases = json.loads(resp.read().decode("utf-8"))

    chosen = None
    all_win_names: list[str] = []
    for release in releases:
        assets = release.get("assets", [])
        win_assets = [
            a for a in assets
            if "win" in str(a.get("name", "")).lower()
            and ("x64" in str(a.get("name", "")).lower() or "amd64" in str(a.get("name", "")).lower())
        ]
        all_win_names.extend(str(a.get("name", "")) for a in win_assets)
        for matcher in [
            lambda n: "cpu" in n and (n.endswith(".zip") or n.endswith(".tar.gz")),
            lambda n: "avx2" in n and (n.endswith(".zip") or n.endswith(".tar.gz")),
            lambda n: "vulkan" not in n and "cuda" not in n and "sycl" not in n and "hip" not in n and "opencl" not in n and (n.endswith(".zip") or n.endswith(".tar.gz")),
        ]:
            for a in win_assets:
                if matcher(str(a.get("name", "")).lower()):
                    chosen = a
                    break
            if chosen:
                break
        if chosen:
            break
    if not chosen:
        raise RuntimeError(f"Could not locate Windows x64 CPU archive. Seen win assets: {all_win_names[:15]}")

    arc_path = MODELS_DIR / chosen["name"]
    print(f"[llama.cpp] Downloading {chosen['name']}...", flush=True)
    download_file(chosen["browser_download_url"], arc_path, "llama.cpp")

    BIN_DIR.mkdir(parents=True, exist_ok=True)
    if arc_path.name.lower().endswith(".zip"):
        with zipfile.ZipFile(arc_path, "r") as zf:
            zf.extractall(BIN_DIR)
    else:
        with tarfile.open(arc_path, "r:*") as tf:
            tf.extractall(BIN_DIR)
    arc_path.unlink(missing_ok=True)

    exe_candidates = list(BIN_DIR.rglob("llama-server.exe"))
    if not exe_candidates:
        raise RuntimeError("llama-server.exe not found inside extracted archive")
    print(f"[llama.cpp] Ready: {exe_candidates[0]}", flush=True)
    return exe_candidates[0]


def install_qwen_gguf() -> Path:
    if GGUF_PATH.exists() and GGUF_PATH.stat().st_size > 1_500_000_000:
        print(f"[Qwen2.5-3B] Already downloaded: {GGUF_PATH} ({GGUF_PATH.stat().st_size / (1024**3):.2f} GB)", flush=True)
        return GGUF_PATH
    print(f"[Qwen2.5-3B] Downloading {GGUF_NAME} (~2.0 GB) from HuggingFace...", flush=True)
    download_file(GGUF_URL, GGUF_PATH, "Qwen2.5-3B")
    print(f"[Qwen2.5-3B] Ready: {GGUF_PATH}", flush=True)
    return GGUF_PATH


def main() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    server_exe = install_llama_server()
    model_gguf = install_qwen_gguf()
    manifest = {
        "llamaServerExe": str(server_exe),
        "modelPath": str(model_gguf),
        "modelName": "Qwen2.5-3B-Instruct (Q4_K_M)",
    }
    (MODELS_DIR / "local-llm-manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("\n=== Local Neural LLM Setup Complete ===", flush=True)
    print(json.dumps(manifest, indent=2), flush=True)


if __name__ == "__main__":
    main()
