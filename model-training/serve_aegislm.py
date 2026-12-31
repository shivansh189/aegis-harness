#!/usr/bin/env python3
"""
AegisLM Local OpenAI-Compatible Inference Server
================================================
Exposes a standard OpenAI-compatible API so AegisHarness (or any OpenAI SDK client)
can use your own trained AegisLM model with ZERO external API keys!

Endpoints:
  GET  /health              -> backend status, parameter count, training metrics
  GET  /v1/models           -> OpenAI-compatible model list
  POST /v1/chat/completions -> OpenAI-compatible chat + tool-calling endpoint

Supported Backends (auto-detected or explicitly chosen):
  1. --gguf <path.gguf>           -> Full 3B/7B AegisLM trained in Colab (via llama-cpp-python)
  2. --hf-model <dir>             -> Merged HuggingFace checkpoint (via transformers + torch)
  3. --micro-checkpoint <dir>     -> Pure-NumPy AegisLM-Micro trained locally (zero extra deps!)

Usage:
  python model-training/serve_aegislm.py --port 8000
  python model-training/serve_aegislm.py --gguf ./AegisLM-Q4_K_M.gguf --port 8000
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

# Allow importing micro_gpt from the same directory
sys.path.insert(0, str(Path(__file__).resolve().parent))
from micro_gpt import BPETokenizer, DEFAULT_CHECKPOINT_DIR, MicroGPT  # noqa: E402


class ModelBackend:
    name: str = "aegislm"
    backend_kind: str = "unknown"
    parameters: int = 0
    training_metrics: dict[str, Any] = {}

    def chat(self, messages: list[dict[str, Any]], max_tokens: int, temperature: float) -> tuple[str, int, int]:
        raise NotImplementedError


class MicroNumPyBackend(ModelBackend):
    def __init__(self, checkpoint_dir: Path) -> None:
        self.backend_kind = "aegislm-micro-numpy"
        self.name = "aegislm/micro-local"
        self.tokenizer = BPETokenizer.load(checkpoint_dir / "tokenizer.json")
        self.model = MicroGPT.load(checkpoint_dir)
        self.parameters = self.model.num_parameters()
        metrics_path = checkpoint_dir / "training_metrics.json"
        if metrics_path.exists():
            self.training_metrics = json.loads(metrics_path.read_text(encoding="utf-8"))

    def chat(self, messages: list[dict[str, Any]], max_tokens: int, temperature: float) -> tuple[str, int, int]:
        prompt_lines: list[str] = []
        for m in messages:
            role = str(m.get("role", "user")).upper()
            content = str(m.get("content", "")).strip()
            if role in ("USER", "ASSISTANT") and content:
                prompt_lines.append(f"{role}: {content}")
        prompt_text = "\n".join(prompt_lines) + "\nASSISTANT:"
        prompt_ids = self.tokenizer.encode(prompt_text)
        gen_ids = self.model.generate(
            prompt_ids,
            max_new_tokens=min(max_tokens, 160),
            temperature=max(0.0, temperature),
            top_k=20,
            stop_token_id=self.tokenizer.stoi.get("<|eos|>"),
        )
        text = self.tokenizer.decode(gen_ids).strip()
        return text, len(prompt_ids), len(gen_ids)


class LlamaCppGGUFBackend(ModelBackend):
    def __init__(self, gguf_path: Path, n_ctx: int = 8192, n_threads: int = 8) -> None:
        try:
            from llama_cpp import Llama  # type: ignore
        except ImportError as exc:
            raise SystemExit(
                "To serve a GGUF model, install llama-cpp-python:\n"
                "  pip install llama-cpp-python\n"
                "(Or run with Ollama: `ollama create aegislm -f Modelfile`)"
            ) from exc
        self.backend_kind = "llama.cpp-gguf"
        self.name = f"aegislm/{gguf_path.stem}"
        self.llm = Llama(model_path=str(gguf_path), n_ctx=n_ctx, n_threads=n_threads, verbose=False)
        self.parameters = 3_000_000_000 if "3b" in gguf_path.name.lower() else 7_000_000_000

    def chat(self, messages: list[dict[str, Any]], max_tokens: int, temperature: float) -> tuple[str, int, int]:
        out = self.llm.create_chat_completion(
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
        )
        text = out["choices"][0]["message"]["content"] or ""
        usage = out.get("usage", {})
        return text, int(usage.get("prompt_tokens", 0)), int(usage.get("completion_tokens", 0))


class HuggingFaceBackend(ModelBackend):
    def __init__(self, model_dir: Path) -> None:
        try:
            import torch
            from transformers import AutoModelForCausalLM, AutoTokenizer
        except ImportError as exc:
            raise SystemExit("Install `torch` and `transformers` to serve a HuggingFace checkpoint.") from exc
        self.backend_kind = "hf-transformers"
        self.name = f"aegislm/{model_dir.name}"
        self.torch = torch
        self.tokenizer = AutoTokenizer.from_pretrained(str(model_dir), trust_remote_code=True)
        self.model = AutoModelForCausalLM.from_pretrained(
            str(model_dir),
            device_map="auto" if torch.cuda.is_available() else None,
            torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
            trust_remote_code=True,
        )
        self.model.eval()
        self.parameters = sum(p.numel() for p in self.model.parameters())

    def chat(self, messages: list[dict[str, Any]], max_tokens: int, temperature: float) -> tuple[str, int, int]:
        inp = self.tokenizer.apply_chat_template(
            messages, tokenize=True, add_generation_prompt=True, return_tensors="pt"
        )
        if self.torch.cuda.is_available():
            inp = inp.to("cuda")
        with self.torch.no_grad():
            out = self.model.generate(
                inp,
                max_new_tokens=max_tokens,
                temperature=max(0.05, temperature),
                do_sample=temperature > 0,
            )
        new_tokens = out[0][inp.shape[-1] :]
        text = self.tokenizer.decode(new_tokens, skip_special_tokens=True)
        return text, int(inp.shape[-1]), int(new_tokens.shape[0])


def make_handler(backend: ModelBackend):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.end_headers()

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "model": backend.name,
                        "backend": backend.backend_kind,
                        "parameters": backend.parameters,
                        "trainingMetrics": backend.training_metrics,
                    },
                )
                return
            if self.path == "/v1/models":
                self._send_json(
                    200,
                    {
                        "object": "list",
                        "data": [
                            {
                                "id": backend.name,
                                "object": "model",
                                "owned_by": "aegis-harness",
                                "backend": backend.backend_kind,
                            }
                        ],
                    },
                )
                return
            self._send_json(404, {"error": f"Unknown route: {self.path}"})

        def do_POST(self) -> None:
            if self.path != "/v1/chat/completions":
                self._send_json(404, {"error": f"Unknown route: {self.path}"})
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(min(length, 2_000_000))
            try:
                body = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json(400, {"error": "Invalid JSON body"})
                return

            messages = body.get("messages", [])
            if not isinstance(messages, list) or not messages:
                self._send_json(400, {"error": "messages must be a non-empty array"})
                return

            max_tokens = int(body.get("max_tokens", 256))
            temperature = float(body.get("temperature", 0.5))
            t0 = time.perf_counter()
            text, prompt_toks, comp_toks = backend.chat(messages, max_tokens=max_tokens, temperature=temperature)
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)

            self._send_json(
                200,
                {
                    "id": f"chatcmpl-{uuid.uuid4().hex[:12]}",
                    "object": "chat.completion",
                    "created": int(time.time()),
                    "model": body.get("model") or backend.name,
                    "backend": backend.backend_kind,
                    "latency_ms": latency_ms,
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": text},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {
                        "prompt_tokens": prompt_toks,
                        "completion_tokens": comp_toks,
                        "total_tokens": prompt_toks + comp_toks,
                    },
                },
            )

    return Handler


def main() -> None:
    p = argparse.ArgumentParser(description="Serve AegisLM over an OpenAI-compatible local HTTP API")
    p.add_argument("--host", type=str, default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--gguf", type=Path, default=None, help="Path to exported AegisLM GGUF model (3B/7B)")
    p.add_argument("--hf-model", type=Path, default=None, help="Path to merged HuggingFace model directory")
    p.add_argument("--micro-checkpoint", type=Path, default=DEFAULT_CHECKPOINT_DIR)
    args = p.parse_args()

    backend: ModelBackend
    if args.gguf:
        backend = LlamaCppGGUFBackend(args.gguf)
    elif args.hf_model:
        backend = HuggingFaceBackend(args.hf_model)
    else:
        if not (args.micro_checkpoint / "weights.npz").exists():
            raise SystemExit(
                f"No trained checkpoint found at {args.micro_checkpoint}.\n"
                "Train locally first with: python model-training/micro_gpt.py --train --steps 160\n"
                "Or pass --gguf <AegisLM-Q4_K_M.gguf> after running model-training/AegisLM_Colab_Trainer.ipynb"
            )
        backend = MicroNumPyBackend(args.micro_checkpoint)

    server = ThreadingHTTPServer((args.host, args.port), make_handler(backend))
    print(f"\n=== AegisLM Local Model Server (OpenAI-Compatible) ===")
    print(f"URL        : http://{args.host}:{args.port}")
    print(f"Model      : {backend.name} ({backend.backend_kind})")
    print(f"Parameters : {backend.parameters:,}")
    print(f"Harness Env: set AEGISLM_BASE_URL=http://{args.host}:{args.port}\n", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
