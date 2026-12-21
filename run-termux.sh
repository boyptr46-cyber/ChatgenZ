#!/data/data/com.termux/files/usr/bin/bash
# Jalankan ChatgenZ di Termux (HP Android sendiri).
#
#   bash ~/ChatgenZ/run-termux.sh
#
# Update dari GitHub ditarik dulu bila ada, server + jembatan WhatsApp
# jalan di latar, lalu buka http://localhost:1878 di Chrome Android.
# Di HP ini sendiri bebas PIN (server hanya mendengar 127.0.0.1, tidak
# terbuka ke WiFi/internet). Berhenti: bash ~/ChatgenZ/stop-termux.sh
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${CHATGENZ_DIR:-$SCRIPT_DIR}"
# Bila skrip dijalankan dari luar folder aplikasi, pakai ~/ChatgenZ.
if [ ! -f "$APP_DIR/server.py" ] && [ -f "$HOME/ChatgenZ/server.py" ]; then
  APP_DIR="$HOME/ChatgenZ"
fi
cd "$APP_DIR" || { echo "Folder ChatgenZ tidak ditemukan: $APP_DIR" >&2; exit 1; }
mkdir -p data

# --- Update dari GitHub, lalu jalankan ulang skrip versi baru ---
# File skrip ini bisa ikut tertimpa update, jadi sesudah update proses
# diganti (exec) dengan skrip baru; penanda env mencegah putaran tak henti.
if [ -z "${CHATGENZ_TERMUX_UPDATED:-}" ] && [ -d .git ] && command -v git >/dev/null 2>&1; then
  echo "Mengecek update ChatgenZ dari GitHub..."
  if git fetch origin main >/dev/null 2>&1; then
    BEFORE="$(git rev-parse HEAD 2>/dev/null || echo none)"
    # data/ (sesi WhatsApp di HP) di-gitignore, tidak disentuh reset.
    git reset --hard origin/main >/dev/null 2>&1 || true
    AFTER="$(git rev-parse HEAD 2>/dev/null || echo none)"
    if [ "$BEFORE" != "$AFTER" ]; then
      echo "Update terpasang: ${AFTER%?????????????????????????????????}"
    else
      echo "Sudah versi terbaru."
    fi
  else
    echo "Tidak bisa menghubungi GitHub (offline?), lanjut versi yang ada."
  fi
  CHATGENZ_TERMUX_UPDATED=1 exec bash "$APP_DIR/run-termux.sh" "$@"
fi

for cmd in python3 node npm; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Gagal: '$cmd' belum terpasang. Jalankan install-termux.sh dulu." >&2
    exit 1
  fi
done

# Dependensi jembatan WhatsApp dipasang sekali bila belum ada.
if [ ! -d node_modules/@whiskeysockets/baileys ]; then
  echo "Memasang dependensi WhatsApp (npm install), sekali saja..."
  npm install --no-audit --no-fund || {
    echo "npm install gagal, jembatan WhatsApp belum bisa jalan." >&2
    exit 1
  }
fi

# --- Tutup server/bridge lama dari pidfile (hanya proses kita) ---
stop_from_pidfile() {
  pidfile="$1"; needle="$2"
  [ -f "$pidfile" ] || return 0
  pid="$(cat "$pidfile" 2>/dev/null || true)"
  case "$pid" in ''|*[!0-9]*) return 0 ;; esac
  if [ -r "/proc/$pid/cmdline" ]; then
    if tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q "$needle"; then
      kill "$pid" 2>/dev/null || true
    fi
  fi
}
stop_from_pidfile data/chatgenz-server.pid "server.py"
stop_from_pidfile data/wa-bridge.pid "bridge.js"
# Tunggu port 1878/1879 bebas (maks ~5 detik). Bila masih dipakai
# proses lain, berhenti dengan pesan jelas — jangan mengaku jalan
# padahal yang menjawab ping adalah server lama.
if ! python3 - <<'PY'
import socket, sys, time
for _ in range(50):
    busy = []
    for port in (1878, 1879):
        with socket.socket() as s:
            s.settimeout(0.2)
            if s.connect_ex(("127.0.0.1", port)) == 0:
                busy.append(port)
    if not busy:
        sys.exit(0)
    time.sleep(0.1)
print("Port masih dipakai proses lain:", busy, file=sys.stderr)
sys.exit(1)
PY
then
  echo "Gagal: port 1878/1879 masih dipakai. Jalankan stop-termux.sh," >&2
  echo "atau tutup proses lama itu, lalu jalankan run-termux.sh lagi." >&2
  exit 1
fi

# Jaga CPU tetap bangun selama Termux jalan (bila Termux:API ada).
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true

echo "Menjalankan ChatgenZ di latar..."
# Hanya HP ini sendiri: 127.0.0.1, bebas PIN, tidak terbuka ke jaringan.
CHATGENZ_BIND=127.0.0.1 nohup python3 server.py >> data/chatgenz-server.log 2>&1 &
echo $! > data/chatgenz-server.pid

# Tunggu server menjawab ping (maks ~15 detik).
if python3 - <<'PY'
import sys, time, urllib.request
for _ in range(75):
    try:
        with urllib.request.urlopen("http://127.0.0.1:1878/__chatgenz/ping", timeout=1) as r:
            if r.status == 200:
                sys.exit(0)
    except Exception:
        time.sleep(0.2)
sys.exit(1)
PY
then
  echo ""
  echo "ChatgenZ jalan di HP ini. Buka di Chrome Android:"
  echo "  http://localhost:1878"
  echo "Di HP ini bebas PIN. Sesi WhatsApp tersimpan di $APP_DIR/data"
  if [ -f data/dashboard-pin.json ]; then
    PIN="$(python3 -c "import json;print(json.load(open('data/dashboard-pin.json')).get('pin',''))" 2>/dev/null || true)"
    [ -n "$PIN" ] && echo "PIN dashboard (bila diminta): $PIN"
  fi
  echo "Berhenti: bash $APP_DIR/stop-termux.sh"
  echo "Catatan: Termux harus tetap jalan di latar; izinkan latar dan"
  echo "matikan penghemat baterai untuk Termux agar tidak dihentikan Android."
  # Buka browser HP langsung bila Termux:API tersedia.
  command -v termux-open-url >/dev/null 2>&1 && termux-open-url "http://localhost:1878" || true
else
  echo "Server belum menjawab. Lihat log: $APP_DIR/data/chatgenz-server.log" >&2
  exit 1
fi
