#!/usr/bin/env python3
"""
AegisLM Production QLoRA SFT + DPO Trainer
==========================================
Fine-tunes an open-weight foundation model (default: Qwen/Qwen2.5-Coder-3B-Instruct)
on real-world chat, coding, tool-calling, and AegisHarness verified trajectories.

Runs on:
  - Google Colab Free T4 GPU (15 GB VRAM) -> Qwen2.5-Coder-3B-Instruct in ~20 min ($0)
  - Kaggle Free 2xT4 GPU (30 GB VRAM)     -> Qwen2.5-Coder-7B-Instruct in ~30 min ($0)
  - Any local NVIDIA GPU (8GB+ VRAM) or CPU fallback (for 0.5B smoke runs)

Stages:
  1. Stage 1 (SFT): 4-bit NF4 QLoRA Supervised Fine-Tuning (chat + code + tool calling)
  2. Stage 2 (DPO): Direct Preference Optimization (verified hardened code > naive buggy code)
  3. Stage 3 (Merge): Merges LoRA adapters into standalone HuggingFace weights ready for
     vLLM, Ollama, llama.cpp GGUF quantization, or `model-training/serve_aegislm.py`.

Usage:
  python model-training/train_aegislm.py --dataset-dir .aegis-runs/aegislm-dataset --output-dir ./aegislm-3b
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train AegisLM via QLoRA SFT + DPO")
    p.add_argument(
        "--base-model",
        type=str,
        default="Qwen/Qwen2.5-Coder-3B-Instruct",
        help="HuggingFace base model ID (e.g. Qwen/Qwen2.5-Coder-3B-Instruct or 7B or 0.5B)",
    )
    p.add_argument("--dataset-dir", type=Path, required=True)
    p.add_argument("--output-dir", type=Path, default=Path("./aegislm-3b-checkpoint"))
    p.add_argument("--sft-epochs", type=float, default=2.0)
    p.add_argument("--dpo-epochs", type=float, default=1.0)
    p.add_argument("--batch-size", type=int, default=2)
    p.add_argument("--grad-accum", type=int, default=8)
    p.add_argument("--max-seq-len", type=int, default=2048)
    p.add_argument("--lora-r", type=int, default=16)
    p.add_argument("--lora-alpha", type=int, default=32)
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--dpo-lr", type=float, default=5e-5)
    p.add_argument("--skip-dpo", action="store_true")
    p.add_argument("--no-merge", action="store_true")
    return p.parse_args()


def main() -> None:
    args = parse_args()

    try:
        import torch
        from datasets import load_dataset
        from peft import LoraConfig, PeftModel, prepare_model_for_kbit_training
        from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
        from trl import DPOConfig, DPOTrainer, SFTConfig, SFTTrainer
    except ImportError as exc:
        raise SystemExit(
            f"Missing ML dependency: {exc}\n"
            "Install training deps on a GPU machine (or use model-training/AegisLM_Colab_Trainer.ipynb for free T4 GPU):\n"
            "  pip install -r model-training/requirements.txt"
        ) from exc

    has_cuda = torch.cuda.is_available()
    use_bf16 = has_cuda and torch.cuda.is_bf16_supported()
    print(f"\n=== AegisLM QLoRA SFT + DPO Trainer ===")
    print(f"Base Model  : {args.base_model}")
    print(f"Device      : {'CUDA (' + torch.cuda.get_device_name(0) + ')' if has_cuda else 'CPU (slow mode)'}")
    print(f"Precision   : {'bf16' if use_bf16 else ('fp16' if has_cuda else 'fp32')}")
    print(f"Dataset Dir : {args.dataset_dir}\n")

    tokenizer = AutoTokenizer.from_pretrained(args.base_model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "right"

    quant_config = None
    if has_cuda:
        quant_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=torch.bfloat16 if use_bf16 else torch.float16,
        )

    model = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        quantization_config=quant_config,
        device_map="auto" if has_cuda else None,
        torch_dtype=torch.bfloat16 if use_bf16 else (torch.float16 if has_cuda else torch.float32),
        trust_remote_code=True,
    )
    model.config.use_cache = False

    if has_cuda:
        model = prepare_model_for_kbit_training(model)

    lora_config = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=[
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
    )

    # ---- Stage 1: Supervised Fine-Tuning (SFT) ----
    train_sft_path = args.dataset_dir / "train_sft.jsonl"
    val_sft_path = args.dataset_dir / "val_sft.jsonl"
    if not train_sft_path.exists():
        raise SystemExit(f"Missing {train_sft_path}. Run build_real_dataset.py first.")

    data_files = {"train": str(train_sft_path)}
    if val_sft_path.exists() and val_sft_path.stat().st_size > 0:
        data_files["eval"] = str(val_sft_path)

    sft_ds = load_dataset("json", data_files=data_files)

    def format_chat(example: dict) -> dict:
        text = tokenizer.apply_chat_template(
            example["messages"], tokenize=False, add_generation_prompt=False
        )
        return {"text": text}

    sft_ds = sft_ds.map(format_chat)

    sft_out = args.output_dir / "sft-adapter"
    sft_args = SFTConfig(
        output_dir=str(sft_out),
        num_train_epochs=args.sft_epochs,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        learning_rate=args.lr,
        lr_scheduler_type="cosine",
        warmup_ratio=0.05,
        logging_steps=10,
        save_strategy="epoch",
        bf16=use_bf16,
        fp16=has_cuda and not use_bf16,
        gradient_checkpointing=has_cuda,
        optim="paged_adamw_8bit" if has_cuda else "adamw_torch",
        max_length=args.max_seq_len,
        dataset_text_field="text",
        report_to="none",
    )

    print("[Stage 1/3] Running QLoRA Supervised Fine-Tuning (SFT)...")
    sft_trainer = SFTTrainer(
        model=model,
        args=sft_args,
        train_dataset=sft_ds["train"],
        eval_dataset=sft_ds.get("eval"),
        processing_class=tokenizer,
        peft_config=lora_config,
    )
    sft_result = sft_trainer.train()
    sft_trainer.save_model(str(sft_out))
    tokenizer.save_pretrained(str(sft_out))
    print(f"[Stage 1/3] SFT complete. Train loss: {sft_result.training_loss:.4f}")

    final_adapter_dir = sft_out

    # ---- Stage 2: Direct Preference Optimization (DPO) ----
    train_dpo_path = args.dataset_dir / "train_dpo.jsonl"
    if not args.skip_dpo and train_dpo_path.exists() and train_dpo_path.stat().st_size > 0:
        print("\n[Stage 2/3] Running DPO Preference Alignment (verified hardened code > naive code)...")
        dpo_ds = load_dataset("json", data_files={"train": str(train_dpo_path)})["train"]
        dpo_out = args.output_dir / "dpo-adapter"
        dpo_args = DPOConfig(
            output_dir=str(dpo_out),
            num_train_epochs=args.dpo_epochs,
            per_device_train_batch_size=max(1, args.batch_size // 2),
            gradient_accumulation_steps=args.grad_accum,
            learning_rate=args.dpo_lr,
            beta=0.1,
            bf16=use_bf16,
            fp16=has_cuda and not use_bf16,
            logging_steps=5,
            save_strategy="epoch",
            report_to="none",
        )
        dpo_trainer = DPOTrainer(
            model=sft_trainer.model,
            args=dpo_args,
            train_dataset=dpo_ds,
            processing_class=tokenizer,
        )
        dpo_res = dpo_trainer.train()
        dpo_trainer.save_model(str(dpo_out))
        tokenizer.save_pretrained(str(dpo_out))
        final_adapter_dir = dpo_out
        print(f"[Stage 2/3] DPO complete. Train loss: {dpo_res.training_loss:.4f}")
    else:
        print("\n[Stage 2/3] Skipping DPO (either --skip-dpo set or train_dpo.jsonl empty).")

    # ---- Stage 3: Merge LoRA into Standalone Weights ----
    merged_dir = args.output_dir / "merged-hf"
    if not args.no_merge:
        print(f"\n[Stage 3/3] Merging LoRA adapter into standalone model at {merged_dir}...")
        del model
        if has_cuda:
            torch.cuda.empty_cache()
        base_fp16 = AutoModelForCausalLM.from_pretrained(
            args.base_model,
            torch_dtype=torch.bfloat16 if use_bf16 else torch.float16,
            device_map="auto" if has_cuda else "cpu",
            trust_remote_code=True,
        )
        merged = PeftModel.from_pretrained(base_fp16, str(final_adapter_dir)).merge_and_unload()
        merged.save_pretrained(str(merged_dir), safe_serialization=True)
        tokenizer.save_pretrained(str(merged_dir))
        print(f"[Stage 3/3] Standalone AegisLM weights saved to {merged_dir}")

    summary = {
        "modelName": "AegisLM",
        "baseModel": args.base_model,
        "sftLoss": round(float(sft_result.training_loss), 4),
        "finalAdapterDir": str(final_adapter_dir),
        "mergedModelDir": str(merged_dir) if not args.no_merge else None,
        "nextSteps": {
            "serveLocally": f"python model-training/serve_aegislm.py --hf-model {merged_dir} --port 8000",
            "connectHarness": "set AEGISLM_BASE_URL=http://127.0.0.1:8000 && npm run serve",
            "ggufQuantize": "Use llama.cpp convert_hf_to_gguf.py + llama-quantize Q4_K_M for fast CPU inference",
        },
    }
    (args.output_dir / "training_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\nTraining summary written to:", args.output_dir / "training_summary.json")


if __name__ == "__main__":
    main()
