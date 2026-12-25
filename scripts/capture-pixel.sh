#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
port="${GAZE_POP_PORT:-5173}"
cdp_port="${GAZE_POP_CDP_PORT:-9222}"
url="http://localhost:$port/"
adb_target=(adb)
if [[ -z "${ANDROID_SERIAL:-}" ]]; then adb_target+=(-d); fi

case "${1:-}" in
  ""|--open|--setup) ;;
  *) printf 'Usage : %s [--open | --setup]\n' "$0" >&2; exit 2 ;;
esac

if ! curl -fsS --max-time 3 "http://127.0.0.1:$port/" | grep -F '<title>Gaze Pop</title>' >/dev/null; then
  printf 'Gaze Pop est indisponible sur le port %s. Démarrez npm run dev ou npm run preview.\n' "$port" >&2
  exit 1
fi

serial="$("${adb_target[@]}" get-serialno)"
reverse_port="tcp:$port"
if ! "${adb_target[@]}" reverse --list | awk -v port="$reverse_port" '$2 == port && $3 == port { found=1 } END { exit !found }'; then
  "${adb_target[@]}" reverse --no-rebind "$reverse_port" "$reverse_port"
fi

forward_port="tcp:$cdp_port"
socket="localabstract:chrome_devtools_remote"
if ! "${adb_target[@]}" forward --list | awk -v serial="$serial" -v port="$forward_port" -v socket="$socket" \
  '$1 == serial && $2 == port && $3 == socket { found=1 } END { exit !found }'; then
  "${adb_target[@]}" forward --no-rebind "$forward_port" "$socket"
fi

case "${1:-}" in
  --open)
    "${adb_target[@]}" shell am start -W -a android.intent.action.VIEW -d "$url" -p com.android.chrome
    printf 'Page ouverte sur le Pixel. Touchez « Entrer en VR » avant d’insérer le téléphone.\n'
    ;;
  --setup)
    printf 'URL sur le Pixel : %s\n' "$url"
    ;;
  "")
    mkdir -p artifacts
    temporary="$(mktemp artifacts/pixel-vr.XXXXXX)"
    trap 'rm -f "$temporary"' EXIT
    "${adb_target[@]}" exec-out screencap -p > "$temporary"
    [[ -s "$temporary" ]]
    mv "$temporary" artifacts/pixel-vr.png
    printf 'Capture écrite dans artifacts/pixel-vr.png\n'
    ;;
esac
