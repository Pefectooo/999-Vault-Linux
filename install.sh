#!/usr/bin/env bash
set -euo pipefail

APP_NAME="999 Vault"
APP_ID="999-vault"
APP_EXEC_NAME="999-vault-linux"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="${HOME}/.local/share/${APP_EXEC_NAME}"
LAUNCHER_PATH="${HOME}/.local/bin/${APP_ID}"
ICON_DIR="${HOME}/.local/share/icons/hicolor/512x512/apps"
ICON_SVG_DIR="${HOME}/.local/share/icons/hicolor/scalable/apps"
APPS_DIR="${HOME}/.local/share/applications"

if [ -n "${XDG_DESKTOP_DIR:-}" ]; then
  DESKTOP_DIR="${XDG_DESKTOP_DIR}"
elif command -v xdg-user-dir >/dev/null 2>&1; then
  DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || echo "${HOME}/Desktop")"
else
  DESKTOP_DIR="${HOME}/Desktop"
fi

DESKTOP_FILE_APPS="${APPS_DIR}/${APP_ID}.desktop"
DESKTOP_FILE_USER="${DESKTOP_DIR}/${APP_ID}.desktop"

UNINSTALL_ONLY=false
if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "uninstall" ]; then
  UNINSTALL_ONLY=true
fi

echo "========================================="
echo "  ${APP_NAME} — Linux Desktop Installer"
echo "========================================="

uninstall_previous() {
  echo "[1/5] Stopping any running ${APP_NAME} instances & removing old versions..."

  # Stop running Electron app instances safely without killing this script
  if command -v pkill >/dev/null 2>&1; then
    pkill -x "${APP_EXEC_NAME}" 2>/dev/null || true
    pkill -f "release/linux-unpacked/${APP_EXEC_NAME}" 2>/dev/null || true
    pkill -f "${INSTALL_DIR}/${APP_EXEC_NAME}" 2>/dev/null || true
    sleep 0.4
  fi

  # Remove old installed app bundles & launchers (user DB in ~/.config/999-vault-linux is preserved)
  rm -rf "${INSTALL_DIR}" "${HOME}/.local/share/${APP_ID}"
  rm -f "${HOME}/.local/bin/${APP_ID}" "${HOME}/.local/bin/${APP_EXEC_NAME}"

  # Remove old .desktop files from Applications and Desktop directories
  for name in "${APP_ID}.desktop" "${APP_EXEC_NAME}.desktop" "io.vault999.linux.desktop"; do
    rm -f "${APPS_DIR}/${name}"
    rm -f "${DESKTOP_DIR}/${name}"
    if [ "${DESKTOP_DIR}" != "${HOME}/Desktop" ]; then
      rm -f "${HOME}/Desktop/${name}"
    fi
  done

  # Remove old icons
  for icon_name in "${APP_ID}" "${APP_EXEC_NAME}" "io.vault999.linux"; do
    rm -f "${ICON_DIR}/${icon_name}.png"
    rm -f "${ICON_SVG_DIR}/${icon_name}.svg"
  done

  if command -v update-desktop-database >/dev/null 2>&1 && [ -d "${APPS_DIR}" ]; then
    update-desktop-database "${APPS_DIR}" 2>/dev/null || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1 && [ -d "${HOME}/.local/share/icons/hicolor" ]; then
    gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" 2>/dev/null || true
  fi
}

uninstall_previous

if [ "${UNINSTALL_ONLY}" = true ]; then
  echo "Uninstalled previous ${APP_NAME} installation."
  echo "User database preserved in: \${XDG_CONFIG_HOME:-\$HOME/.config}/999-vault-linux/vault-db.json"
  exit 0
fi

# 2. Verify Node.js v20+ and npm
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

echo "[2/5] Node.js $(node -v) & npm $(npm -v) verified."

# 3. Clean stale build output, install dependencies & build production Linux app
cd "${PROJECT_DIR}"
rm -rf "${PROJECT_DIR}/dist" "${PROJECT_DIR}/dist-electron" "${PROJECT_DIR}/release"

echo "[3/5] Installing dependencies..."
if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund || npm install --no-audit --no-fund
else
  npm install --no-audit --no-fund
fi

# Ensure icon exists
if [ ! -f "${PROJECT_DIR}/assets/icon.png" ]; then
  node "${PROJECT_DIR}/scripts/generate-icon.mjs"
fi

echo "[4/5] Building fresh production Linux bundle..."
npm run build

PACKAGED_BIN=""
if npm run build:linux; then
  if [ -x "${PROJECT_DIR}/release/linux-unpacked/${APP_EXEC_NAME}" ]; then
    mkdir -p "$(dirname "${INSTALL_DIR}")"
    rm -rf "${INSTALL_DIR}"
    cp -a "${PROJECT_DIR}/release/linux-unpacked" "${INSTALL_DIR}"
    PACKAGED_BIN="${INSTALL_DIR}/${APP_EXEC_NAME}"
  fi
else
  echo "WARN: electron-builder packaging step skipped or failed; falling back to local Electron launcher."
fi

# 5. Install icons, CLI launcher & desktop shortcuts
mkdir -p "${HOME}/.local/bin" "${ICON_DIR}" "${ICON_SVG_DIR}" "${APPS_DIR}" "${DESKTOP_DIR}"

cp -f "${PROJECT_DIR}/assets/icon.png" "${ICON_DIR}/${APP_ID}.png"
if [ -f "${PROJECT_DIR}/assets/icon.svg" ]; then
  cp -f "${PROJECT_DIR}/assets/icon.svg" "${ICON_SVG_DIR}/${APP_ID}.svg"
fi

if [ -n "${PACKAGED_BIN}" ]; then
  cat > "${LAUNCHER_PATH}" <<EOF
#!/usr/bin/env bash
exec "${PACKAGED_BIN}" --ozone-platform-hint=auto --enable-features=WaylandWindowDecorations --disable-renderer-backgrounding --disable-background-timer-throttling --js-flags="--expose-gc" "\$@"
EOF
else
  cat > "${LAUNCHER_PATH}" <<EOF
#!/usr/bin/env bash
cd "${PROJECT_DIR}"
exec npx electron --ozone-platform-hint=auto --enable-features=WaylandWindowDecorations --disable-renderer-backgrounding --disable-background-timer-throttling --js-flags="--expose-gc" . "\$@"
EOF
fi
chmod +x "${LAUNCHER_PATH}"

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
StartupWMClass=${APP_EXEC_NAME}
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

echo "[5/5] Installed fresh ${APP_NAME}:"
if [ -n "${PACKAGED_BIN}" ]; then
  echo "  - App bundle:   ${INSTALL_DIR}"
fi
echo "  - Applications: ${DESKTOP_FILE_APPS}"
echo "  - Desktop:      ${DESKTOP_FILE_USER}"
echo "  - CLI launcher: ${LAUNCHER_PATH}"
echo ""
echo "Persistent database preserved safely in: \${XDG_CONFIG_HOME:-\$HOME/.config}/999-vault-linux/vault-db.json"
echo "Done! Launch ${APP_NAME} from your Desktop, application menu, or run '${APP_ID}'."
