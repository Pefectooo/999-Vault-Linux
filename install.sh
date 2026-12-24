#!/usr/bin/env bash
set -euo pipefail

APP_NAME="999 Vault"
APP_ID="999-vault"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LAUNCHER_PATH="${HOME}/.local/bin/${APP_ID}"
ICON_DIR="${HOME}/.local/share/icons/hicolor/512x512/apps"
ICON_SVG_DIR="${HOME}/.local/share/icons/hicolor/scalable/apps"
APPS_DIR="${HOME}/.local/share/applications"
DESKTOP_DIR="${XDG_DESKTOP_DIR:-${HOME}/Desktop}"
DESKTOP_FILE_APPS="${APPS_DIR}/${APP_ID}.desktop"
DESKTOP_FILE_USER="${DESKTOP_DIR}/${APP_ID}.desktop"

echo "========================================="
echo "  ${APP_NAME} — Linux Desktop Installer"
echo "========================================="

# 1. Verify Node.js v20+ and npm
if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js is not installed. Please install Node.js v20+ and try again." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${NODE_MAJOR}" -lt 20 ]; then
  echo "ERROR: Node.js v20+ is required (found $(node -v))." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: npm is not installed. Please install npm and try again." >&2
  exit 1
fi

echo "[1/4] Node.js $(node -v) & npm $(npm -v) verified."

# 2. Install dependencies & build production Linux app
cd "${PROJECT_DIR}"
echo "[2/4] Installing dependencies..."
if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund || npm install --no-audit --no-fund
else
  npm install --no-audit --no-fund
fi

# Ensure icon exists
if [ ! -f "${PROJECT_DIR}/assets/icon.png" ]; then
  node "${PROJECT_DIR}/scripts/generate-icon.mjs"
fi

echo "[3/4] Building production Linux bundle..."
npm run build

PACKAGED_BIN=""
if npm run build:linux; then
  if [ -x "${PROJECT_DIR}/release/linux-unpacked/999-vault-linux" ]; then
    PACKAGED_BIN="${PROJECT_DIR}/release/linux-unpacked/999-vault-linux"
  fi
else
  echo "WARN: electron-builder packaging step skipped or failed; falling back to local Electron launcher."
fi

# 3. Install icons & wrapper launcher
mkdir -p "${HOME}/.local/bin" "${ICON_DIR}" "${ICON_SVG_DIR}" "${APPS_DIR}" "${DESKTOP_DIR}"

cp -f "${PROJECT_DIR}/assets/icon.png" "${ICON_DIR}/${APP_ID}.png"
if [ -f "${PROJECT_DIR}/assets/icon.svg" ]; then
  cp -f "${PROJECT_DIR}/assets/icon.svg" "${ICON_SVG_DIR}/${APP_ID}.svg"
fi

if [ -n "${PACKAGED_BIN}" ]; then
  cat > "${LAUNCHER_PATH}" <<EOF
#!/usr/bin/env bash
exec "${PACKAGED_BIN}" --ozone-platform-hint=auto --enable-features=WaylandWindowDecorations --js-flags="--expose-gc" "\$@"
EOF
else
  cat > "${LAUNCHER_PATH}" <<EOF
#!/usr/bin/env bash
cd "${PROJECT_DIR}"
exec npx electron --ozone-platform-hint=auto --enable-features=WaylandWindowDecorations --js-flags="--expose-gc" . "\$@"
EOF
fi
chmod +x "${LAUNCHER_PATH}"

# 4. Generate valid .desktop shortcuts in BOTH Desktop and Applications
cat > "${DESKTOP_FILE_APPS}" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=999 Vault
GenericName=Local Audio Player
Comment=Native Linux local audio player for massive Juice WRLD libraries with Karaoke lyrics & Slowed + Reverb DSP
Exec=${LAUNCHER_PATH} %U
Icon=${ICON_DIR}/${APP_ID}.png
Terminal=false
Categories=AudioVideo;Audio;Player;
Keywords=music;audio;player;juice wrld;flac;mp3;karaoke;999;
StartupNotify=true
StartupWMClass=999-vault-linux
EOF

chmod +x "${DESKTOP_FILE_APPS}"
cp -f "${DESKTOP_FILE_APPS}" "${DESKTOP_FILE_USER}"
chmod +x "${DESKTOP_FILE_USER}"

# Mark desktop shortcut trusted on GNOME/Nautilus when gio is available
if command -v gio >/dev/null 2>&1; then
  gio set "${DESKTOP_FILE_USER}" metadata::trusted true 2>/dev/null || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${APPS_DIR}" 2>/dev/null || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" 2>/dev/null || true
fi

echo "[4/4] Installed desktop launchers:"
echo "  - ${DESKTOP_FILE_APPS}"
echo "  - ${DESKTOP_FILE_USER}"
echo "  - CLI launcher: ${LAUNCHER_PATH}"
echo ""
echo "Persistent database preserved safely in: \${XDG_CONFIG_HOME:-\$HOME/.config}/999-vault-linux/vault-db.json"
echo "Done! Launch 999 Vault from your Desktop or application launcher."
