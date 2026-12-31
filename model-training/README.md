# AegisLM — Sovereign Real-World Model Training & Local Serving

Train your **own AI model (`AegisLM`)** on real-world general chat, coding, tool-calling, and AegisHarness verified trajectories — and run it **100% locally on your CPU with \$0 API keys**.

## Two Real Neural Training Paths Included

### Path A (Production): Train `AegisLM-3B` / `AegisLM-7B` on Real-World Data for \$0 (Free Colab / Kaggle GPU)
This gives you a **real ChatGPT/Claude-style general + coding AI** owned by you:
1. Open [AegisLM_Colab_Trainer.ipynb](./AegisLM_Colab_Trainer.ipynb) in **Google Colab** (`Runtime -> Change runtime type -> T4 GPU`) or **Kaggle Notebooks** (`2xT4 GPU`, 30 hrs/week free).
2. *(Optional)* Upload your local `.aegis-runs/training-data/sft-verified-trajectories.jsonl` and `dpo-preference-pairs.jsonl` in Cell 3.
3. Run all cells (~20–30 min):
   - Streams real-world HuggingFace data: `HuggingFaceH4/ultrachat_200k` (general chat), `ise-uiuc/Magicoder-Evol-Instruct-110K` (coding), `glaiveai/glaive-function-calling-v2` (tool calling), and `argilla/ultrafeedback-binarized-preferences-cleaned` (DPO preferences) merged with your Aegis trajectories.
   - Runs **Stage 1: 4-bit QLoRA SFT** + **Stage 2: DPO Alignment**.
   - Merges LoRA adapters and exports **`AegisLM-Q4_K_M.gguf`** (~1.9 GB for 3B, runs smoothly on a 12-core Intel CPU!).
4. Download `AegisLM-Q4_K_M.gguf` to your laptop and serve it locally:
   ```powershell
   pip install llama-cpp-python
   python model-training/serve_aegislm.py --gguf .\AegisLM-Q4_K_M.gguf --port 8000
   ```
5. Connect **AegisHarness** to your own model with zero API keys:
   ```powershell
   $env:AEGISLM_BASE_URL = "http://127.0.0.1:8000"
   npm run serve
   ```

Or run the standalone CLI trainer on any NVIDIA GPU machine:
```bash
pip install -r model-training/requirements.txt
python model-training/build_real_dataset.py --mode quick --max-per-source 2000
python model-training/train_aegislm.py --dataset-dir .aegis-runs/aegislm-dataset --output-dir ./aegislm-3b
```

---

### Path B (Instant Local CPU): From-Scratch Pure-NumPy GPT Transformer (`AegisLM-Micro`)
Watch **real neural Transformer weights** train live on your laptop CPU right now (zero PyTorch, zero GPU, zero API keys):
```powershell
# 1. Build local dataset from Aegis verified trajectories + world-intel.json
npm run build:dataset

# 2. Prove our analytical Transformer backpropagation matches numerical gradients (< 1e-5 error)
python model-training/micro_gpt.py --grad-check

# 3. Train 254K real float32 Transformer weights + BPE tokenizer live on CPU (~30s)
npm run train:micro

# 4. Serve your locally trained weights over an OpenAI-compatible HTTP API
npm run serve:model
```

> **Honest Scale Note:** `AegisLM-Micro` (~255K parameters trained on ~12K local tokens) is a real from-scratch GPT Transformer built to demonstrate authentic neural training locally with zero GPU. For full general-purpose Q&A, reasoning, and production code generation, use **Path A (`AegisLM-3B/7B` QLoRA on Free Colab/Kaggle GPU)**.
