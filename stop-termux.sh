#!/data/data/com.termux/files/usr/bin/bash
# Hentikan ChatgenZ di Termux. Sesi WhatsApp di data/ tidak dihapus.
set -u
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${CHATGENZ_DIR:-$SCRIPT_DIR}"
if [ ! -f "$APP_DIR/server.py" ] && [ -f "$HOME/ChatgenZ/server.py" ]; then
  APP_DIR="$HOME/ChatgenZ"
fi
cd "$APP_DIR" || exit 1

stop_from_pidfile() {
  pidfile="$1"; needle="$2"
  [ -f "$pidfile" ] || return 0
  pid="$(cat "$pidfile" 2>/dev/null || true)"
  case "$pid" in ''|*[!0-9]*) return 0 ;; esac
  if [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q "$needle"; then
    kill "$pid" 2>/dev/null || true
    echo "Dihentikan: $needle (PID $pid)"
  fi
}
stop_from_pidfile data/chatgenz-server.pid "server.py"
stop_from_pidfile data/wa-bridge.pid "bridge.js"
command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock || true
echo "ChatgenZ berhenti. Sesi WhatsApp tetap tersimpan di $APP_DIR/data"
