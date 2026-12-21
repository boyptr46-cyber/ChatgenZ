#!/data/data/com.termux/files/usr/bin/bash
# ChatgenZ di HP Android sendiri lewat Termux — install sekali jalan.
#
# Cara pakai (tempel satu baris ini di Termux):
#   curl -fsSL https://raw.githubusercontent.com/boyptr46-cyber/ChatgenZ/main/install-termux.sh | bash
#
# Sesudah terpasang, dashboard dibuka dari Chrome Android di
# http://localhost:1878 — servernya jalan di HP ini sendiri, data dan
# sesi WhatsApp tersimpan di folder ChatgenZ/data di HP, terpisah dari
# PC, dan PC tidak perlu menyala.
set -e

REPO_URL="https://github.com/boyptr46-cyber/ChatgenZ.git"
APP_DIR="${CHATGENZ_DIR:-$HOME/ChatgenZ}"

echo "== ChatgenZ Termux: memasang paket (git, python, nodejs) =="
# pkg hanya ada di Termux. Di Linux biasa lewati dan pakai yang sudah ada.
if command -v pkg >/dev/null 2>&1; then
  pkg update -y
  pkg install -y git python nodejs curl
fi

for cmd in git python3 node npm; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Gagal: perintah '$cmd' tidak ditemukan." >&2
    echo "Di Termux jalankan: pkg install -y git python nodejs" >&2
    exit 1
  fi
done

echo "== Mengambil ChatgenZ ke $APP_DIR =="
if [ -d "$APP_DIR/.git" ]; then
  # Sudah pernah terpasang: selaraskan ke versi GitHub terbaru.
  # Folder data/ (sesi WhatsApp di HP) tidak disentuh reset ini.
  git -C "$APP_DIR" remote set-url origin "$REPO_URL" || true
  git -C "$APP_DIR" fetch origin main
  git -C "$APP_DIR" reset --hard origin/main
elif [ -e "$APP_DIR" ] && [ -n "$(ls -A "$APP_DIR" 2>/dev/null)" ]; then
  echo "Gagal: $APP_DIR sudah ada tapi bukan repo ChatgenZ." >&2
  echo "Ganti nama folder itu dulu, lalu jalankan perintah install lagi." >&2
  exit 1
else
  git clone "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"
echo "== Memasang dependensi WhatsApp (npm install) =="
npm install --no-audit --no-fund

chmod +x install-termux.sh run-termux.sh stop-termux.sh 2>/dev/null || true

echo "== Selesai pasang, menjalankan ChatgenZ =="
exec bash "$APP_DIR/run-termux.sh"
