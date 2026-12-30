#!/usr/bin/env bash
set -euo pipefail

# 999 Vault — AI Word-Sync CLI Parity Setup Script (Bash + Fish friendly)
# Never modifies sibling AI Stems venv ($CONFIG_DIR/venv).

CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/999-vault-linux"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/999-vault/lyric-sync"
VENV_DIR="${CONFIG_DIR}/word-sync-venv"
MODELS_DIR="${CONFIG_DIR}/word-sync-models"
AI_STEMS_VENV="${CONFIG_DIR}/venv"

MODEL_ID="mms-300m-1130-forced-aligner"
MODEL_REV="49402e9577b1158620820667c218cd494cc44486"
MODEL_BASE_URL="https://huggingface.co/MahmoudAshraf/mms-300m-1130-forced-aligner/resolve/${MODEL_REV}"

MODE="install"
BACKEND="auto"
DRY_RUN=false

while [ $# -gt 0 ]; do
  case "$1" in
    --check)
      MODE="check"
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --uninstall)
      MODE="uninstall"
      shift
      ;;
    --backend)
      BACKEND="${2:-auto}"
      shift 2
      ;;
    --backend=*)
      BACKEND="${1#*=}"
      shift
      ;;
    -h|--help)
      echo "Usage: bash scripts/setup-word-sync.sh [--check] [--dry-run] [--backend auto|rocm|cpu] [--uninstall]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

case "${BACKEND}" in
  auto|rocm|cpu) ;;
  *)
    echo "Invalid --backend '${BACKEND}' (expected auto, rocm, or cpu)" >&2
    exit 2
    ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ALIGNER_SCRIPT="${PROJECT_DIR}/python/word_aligner.py"

pick_python() {
  for cand in python3.12 python3.11 python3.10 python3; do
    if command -v "${cand}" >/dev/null 2>&1; then
      echo "${cand}"
      return 0
    fi
  done
  return 1
}

if [ "${MODE}" = "uninstall" ]; then
  echo "Will remove ONLY AI Word-Sync artifacts:"
  echo "  - ${VENV_DIR}"
  echo "  - ${MODELS_DIR}"
  echo "  (Sibling AI Stems venv untouched: ${AI_STEMS_VENV})"
  if [ "${DRY_RUN}" = true ]; then
    echo "[dry-run] No files deleted."
    exit 0
  fi
  rm -rf "${VENV_DIR}" "${MODELS_DIR}"
  echo "Removed AI Word-Sync venv & models."
  exit 0
fi

PY_BIN="$(pick_python || true)"
FFMPEG_OK="no"
if command -v ffmpeg >/dev/null 2>&1; then FFMPEG_OK="yes"; fi
ROCM_OK="no"
if [ -e /dev/kfd ]; then ROCM_OK="yes"; fi

if [ "${MODE}" = "check" ] || [ "${DRY_RUN}" = true ]; then
  echo "=== 999 Vault AI Word-Sync Check ==="
  echo "Config dir:       ${CONFIG_DIR}"
  echo "Sibling venv:     ${VENV_DIR}"
  echo "Models dir:       ${MODELS_DIR}"
  echo "Cache dir:        ${CACHE_DIR}"
  echo "AI Stems venv:    ${AI_STEMS_VENV} (strictly untouched)"
  echo "Aligner script:   ${ALIGNER_SCRIPT}"
  echo "Python candidate: ${PY_BIN:-missing}"
  echo "FFmpeg detected:  ${FFMPEG_OK}"
  echo "ROCm /dev/kfd:    ${ROCM_OK}"
  echo "Backend choice:   ${BACKEND}"
  echo "Model target:     ${MODEL_ID} (${MODEL_REV})"
  if [ -f "${VENV_DIR}/engine-manifest.json" ]; then
    echo "Engine manifest:  present"
  else
    echo "Engine manifest:  not installed"
  fi
  if [ "${DRY_RUN}" = true ]; then
    echo "[dry-run] Planned actions:"
    echo "  1. Create isolated venv at ${VENV_DIR} using ${PY_BIN:-python3.12}"
    echo "  2. Install torch (${BACKEND}) + transformers>=4.40,<5 safetensors>=0.4 numpy>=1.26,<3"
    echo "  3. Download ${MODEL_ID} files from ${MODEL_BASE_URL} into ${MODELS_DIR}/${MODEL_ID}"
    echo "  4. Run offline --self-test and write ${VENV_DIR}/engine-manifest.json"
  fi
  exit 0
fi

if [ -z "${PY_BIN}" ]; then
  echo "ERROR: Python 3 not found. Install python3.12 and retry." >&2
  exit 1
fi

if [ "${FFMPEG_OK}" != "yes" ]; then
  echo "ERROR: ffmpeg is required for audio decoding. Install ffmpeg and retry." >&2
  exit 1
fi

echo "[1/4] Creating isolated venv at ${VENV_DIR} using ${PY_BIN}..."
mkdir -p "${CONFIG_DIR}" "${MODELS_DIR}/${MODEL_ID}" "${CACHE_DIR}"
"${PY_BIN}" -m venv "${VENV_DIR}"

RESOLVED_BACKEND="${BACKEND}"
if [ "${RESOLVED_BACKEND}" = "auto" ]; then
  if [ "${ROCM_OK}" = "yes" ]; then
    RESOLVED_BACKEND="rocm"
  else
    RESOLVED_BACKEND="cpu"
  fi
fi

echo "[2/4] Installing PyTorch (${RESOLVED_BACKEND}) and alignment dependencies..."
"${VENV_DIR}/bin/python" -m pip install --no-cache-dir --upgrade pip wheel setuptools
if [ "${RESOLVED_BACKEND}" = "rocm" ]; then
  "${VENV_DIR}/bin/python" -m pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/rocm7.2 \
    || "${VENV_DIR}/bin/python" -m pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
else
  "${VENV_DIR}/bin/python" -m pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
fi
"${VENV_DIR}/bin/python" -m pip install --no-cache-dir "transformers>=4.40,<5" "safetensors>=0.4" "numpy>=1.26,<3"

echo "[3/4] Downloading ${MODEL_ID} weights..."
for fname in config.json preprocessor_config.json vocab.json tokenizer_config.json special_tokens_map.json model.safetensors; do
  echo "  -> ${fname}"
  curl -fSL --retry 3 -C - -H "Accept-Encoding: identity" -o "${MODELS_DIR}/${MODEL_ID}/${fname}" "${MODEL_BASE_URL}/${fname}"
done

echo "[4/4] Running offline self-test..."
env HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 \
  "${VENV_DIR}/bin/python" -u "${ALIGNER_SCRIPT}" --model-dir "${MODELS_DIR}/${MODEL_ID}" --device "${RESOLVED_BACKEND}" --self-test

echo "Done! AI Word-Sync is ready (sibling AI Stems venv untouched)."
