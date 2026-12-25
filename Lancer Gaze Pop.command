#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"
# Finder can start Terminal with a PATH that omits Homebrew.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

case "${1:-}" in
  ""|--server-only) ;;
  *) printf 'Usage : %s [--server-only]\n' "$0" >&2; exit 2 ;;
esac

port="${GAZE_POP_PORT:-5173}"
if [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ || "$port" -gt 65535 ]]; then
  printf 'Port HTTP invalide : %s\n' "$port" >&2
  exit 2
fi
mac_url="http://127.0.0.1:$port/"
server_pid=""

stop_server() {
  if [[ -n "$server_pid" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
}
trap stop_server EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

is_gaze_pop() {
  curl -fsS --max-time 1 "$mac_url" 2>/dev/null |
    grep -F '<title>Gaze Pop</title>' >/dev/null
}

open_pixel() {
  if ! command -v adb >/dev/null; then
    printf 'ADB est absent. Le jeu reste accessible sur le Mac.\n'
    return
  fi

  local target="${ANDROID_SERIAL:-}" devices
  if [[ -z "$target" ]]; then
    if ! devices="$(adb devices -l)"; then
      printf 'Impossible de lister les appareils ADB.\n' >&2
      return
    fi
    target="$(awk '$2 == "device" && /product:blueline/ {
      if (/ usb:/) { usb=$1; usb_count++ }
      else { wireless=$1; wireless_count++ }
    }
    END {
      if (wireless_count == 1) print wireless
      else if (wireless_count == 0 && usb_count == 1) print usb
    }' <<< "$devices")"
  fi

  if [[ -z "$target" ]]; then
    printf 'Aucun Pixel 3 sélectionné. Une fois connecté, relancez le lanceur.\n'
    return
  fi

  if ! ANDROID_SERIAL="$target" GAZE_POP_PORT="$port" bash scripts/capture-pixel.sh --open; then
    printf 'Ouverture sur le Pixel impossible. Le serveur du Mac est disponible sur %s\n' "$mac_url" >&2
  fi
}

if is_gaze_pop; then
  printf 'Gaze Pop est déjà en ligne sur %s\n' "$mac_url"
else
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    printf 'Un autre serveur écoute sur le port %s.\n' "$port" >&2
    exit 1
  fi
  if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
    printf 'Node.js et npm sont nécessaires. Voir README.md.\n' >&2
    exit 1
  fi
  if [[ ! -f node_modules/vite/bin/vite.js ]]; then npm ci; fi
  npm run build
  node node_modules/vite/bin/vite.js preview --port "$port" &
  server_pid=$!

  for ((attempt = 0; attempt < 30; attempt++)); do
    if is_gaze_pop; then break; fi
    if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
    sleep 0.2
  done
  if ! is_gaze_pop; then
    printf 'Le serveur de Gaze Pop n’a pas démarré.\n' >&2
    exit 1
  fi
  printf 'Gaze Pop est disponible sur %s\n' "$mac_url"
fi

if [[ "${1:-}" != --server-only ]]; then open_pixel; fi

if [[ -n "$server_pid" ]]; then
  printf 'Laissez cette fenêtre ouverte pendant la partie. Ctrl+C arrête le serveur.\n'
  wait "$server_pid"
fi
