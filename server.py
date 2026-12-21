#!/usr/bin/env python3
"""Server lokal ChatgenZ di http://localhost:1878 (tersembunyi, tanpa CMD).

Selain menyajikan file statis, server ini menyediakan endpoint khusus:
  GET  /__chatgenz/ping    -> cek server hidup
  POST /__chatgenz/update  -> tombol Update di aplikasi: server menutup
                              dirinya sendiri (tanpa Ctrl+C), menarik versi
                              terbaru dari GitHub, lalu menyala lagi
                              tersembunyi. Halaman menunggu ping lalu
                              memuat ulang dirinya.
  /__chatgenz/wa/...       -> proxy ke jembatan WhatsApp lokal
                              (wa/bridge.js, Baileys, 127.0.0.1:1879):
                              akun, QR, pesan masuk, dan balas pesan.

Endpoint update hanya menerima permintaan dari halaman ChatgenZ sendiri
(header khusus + Origin seasal), jadi situs lain tidak bisa memicunya.

Akses HP Android (LAN/Tailscale): server mendengarkan 0.0.0.0:1878 agar
bisa dibuka dari HP satu WiFi atau lewat Tailscale (data seluler).
Akses dari PC ini sendiri (loopback) bebas PIN; akses dari perangkat
lain wajib PIN dashboard (dibuat otomatis, tersimpan di
data/dashboard-pin.json yang di-gitignore) lalu cookie sesi persisten.
Jangan forward port 1878 ke internet — Tailscale adalah jalan masuknya.
File statis hanya index/css/js; folder data/ (sesi WhatsApp) dan file
server tidak pernah disajikan.
"""

import base64
import hashlib
import hmac
import ipaddress
import json
import os
import secrets
import shutil
import signal
import socket
import struct
import zlib
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"  # alamat internal (bridge WhatsApp, cek port)
BIND_HOST = os.environ.get("CHATGENZ_BIND") or "0.0.0.0"  # LAN + Tailscale
PORT = int(os.environ.get("CHATGENZ_PORT") or 1878)
# Updater dijalankan dari salinan sementara di folder temp agar git bisa
# menimpa server.py yang sedang berjalan (Windows mengunci file yang
# dieksekusi); folder aplikasi aslinya diteruskan lewat env ini.
BASE_DIR = os.environ.get("CHATGENZ_BASE_DIR") or os.path.dirname(os.path.abspath(__file__))
REPO_URL = os.environ.get("CHATGENZ_REPO_URL") or "https://github.com/boyptr46-cyber/ChatgenZ.git"
BOOT_ID = "%d-%d" % (int(time.time() * 1000), os.getpid())
UPDATE_STATUS_FILE = os.path.join(BASE_DIR, "data", "update-status.json")
LOG_FILE = os.path.join(tempfile.gettempdir(), "chatgenz-update.log")
IS_WINDOWS = os.name == "nt"
WA_PORT = 1879
WA_BRIDGE = os.path.join(BASE_DIR, "wa", "bridge.js")
WA_PID_FILE = os.path.join(BASE_DIR, "data", "wa-bridge.pid")
PIN_FILE = os.path.join(BASE_DIR, "data", "dashboard-pin.json")
MEDIA_DIR = os.path.join(BASE_DIR, "data", "wa-media")
AI_SETTINGS_FILE = os.path.join(BASE_DIR, "data", "ai-settings.json")
MAX_PROXY_BODY = 24 * 1024 * 1024
AI_DEFAULT_BASE_URL = "https://api.openai.com/v1"
AI_DEFAULT_MODEL = "gpt-4o-mini"
SESSION_COOKIE = "chatgenz_session"
SESSION_MAX_AGE = 30 * 24 * 3600  # sesi HP persisten 30 hari


def log(message):
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as fh:
            fh.write("[%s] %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), message))
    except OSError:
        pass


# ---------- PIN dashboard & akses HP (LAN/Tailscale) ----------
_pin_lock = threading.Lock()
_pin_cache = None
_login_attempts = {}  # ip -> [waktu gagal, ...]


def dashboard_pin():
    """PIN 6 digit dibuat sekali, disimpan lokal di data/ (gitignore).

    File yang sama memegang rahasia penanda cookie sesi, jadi sesi HP
    tetap sah setelah server restart/update. Ganti PIN: hapus file ini
    lalu jalankan run.bat lagi (PIN baru dibuat, sesi lama gugur).
    """
    global _pin_cache
    with _pin_lock:
        if _pin_cache:
            return _pin_cache
        env_pin = (os.environ.get("CHATGENZ_PIN") or "").strip()
        try:
            with open(PIN_FILE, encoding="utf-8") as fh:
                data = json.load(fh)
            if data.get("pin") and data.get("secret"):
                if env_pin:
                    data["pin"] = env_pin
                _pin_cache = data
                return data
        except (OSError, ValueError):
            pass
        data = {
            "pin": env_pin or "%06d" % secrets.randbelow(1000000),
            "secret": secrets.token_hex(32),
        }
        try:
            os.makedirs(os.path.dirname(PIN_FILE), exist_ok=True)
            with open(PIN_FILE, "w", encoding="utf-8") as fh:
                json.dump(data, fh)
        except OSError:
            pass
        _pin_cache = data
        return data


def session_token():
    secret = dashboard_pin()["secret"].encode("utf-8")
    return hmac.new(secret, b"chatgenz-session-v1", hashlib.sha256).hexdigest()


def access_addresses():
    """Alamat akses dashboard: localhost, LAN, dan Tailscale (100.64/10)."""
    found = []

    def add(ip):
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            return
        if addr.version != 4 or addr.is_loopback or addr.is_link_local \
                or addr.is_multicast or addr.is_unspecified:
            return
        if ip not in found:
            found.append(ip)

    # Tailscale CLI paling pasti bila terpasang.
    tailscale = shutil.which("tailscale")
    if tailscale:
        try:
            out = subprocess.run(
                [tailscale, "ip", "-4"], stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, text=True, timeout=3,
                **hidden_kwargs(),
            ).stdout
            for line in out.splitlines():
                add(line.strip())
        except Exception:
            pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            add(info[4][0])
    except OSError:
        pass
    try:  # alamat keluar utama (tanpa mengirim paket apa pun)
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            add(sock.getsockname()[0])
    except OSError:
        pass

    def kind(ip):
        return "tailscale" if ipaddress.ip_address(ip) in ipaddress.ip_network("100.64.0.0/10") else "lan"

    entries = [{"kind": "localhost", "url": "http://localhost:%d" % PORT}]
    # Tailscale Serve (HTTPS) bila sudah diaktifkan di PC ini: alamat
    # https://<nama>.ts.net yang ter-proxy ke port ini. HTTPS inilah
    # yang membuat Chrome Android mau memasang PWA secara penuh
    # (alamat HTTP LAN hanya bisa jalan pintas layar utama).
    https_url = tailscale_serve_url()
    if https_url:
        entries.append({"kind": "tailscale-https", "url": https_url})
    # Tailscale dulu: itu jalan masuk dari data seluler.
    for ip in sorted(found, key=lambda x: 0 if kind(x) == "tailscale" else 1):
        entries.append({"kind": kind(ip), "ip": ip, "url": "http://%s:%d" % (ip, PORT)})
    return entries


def tailscale_serve_url():
    """URL HTTPS Tailscale Serve yang mem-proxy port ini, atau None.

    Hanya membaca status; tidak mengubah konfigurasi Tailscale dan
    tidak membuka apa pun ke publik (Serve hanya di tailnet sendiri).
    """
    tailscale = shutil.which("tailscale")
    if not tailscale:
        return None
    try:
        status = subprocess.run(
            [tailscale, "serve", "status"], stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, timeout=3,
            **hidden_kwargs(),
        ).stdout or ""
        if ":%d" % PORT not in status:
            return None
        out = subprocess.run(
            [tailscale, "status", "--json"], stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, timeout=3,
            **hidden_kwargs(),
        ).stdout
        dns = (json.loads(out).get("Self") or {}).get("DNSName") or ""
        dns = dns.rstrip(".")
        return "https://" + dns if dns else None
    except Exception:
        return None


_qr_cache = {}


def qr_svg(text):
    """QR SVG dari paket node qrcode yang sudah ada untuk bridge WA."""
    if text in _qr_cache:
        return _qr_cache[text]
    node = shutil.which("node")
    module = os.path.join(BASE_DIR, "node_modules", "qrcode")
    if not node or not os.path.isdir(module):
        return None
    script = (
        "const QR=require(process.argv[1]);"
        "QR.toString(process.argv[2],{type:'svg',margin:1,width:280},"
        "(e,s)=>{if(e){process.exit(1)}process.stdout.write(s)});"
    )
    try:
        out = subprocess.run(
            [node, "-e", script, module, text], stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, timeout=10,
            **hidden_kwargs(),
        )
        svg = out.stdout if out.returncode == 0 and "<svg" in out.stdout else None
    except Exception:
        svg = None
    if svg:
        _qr_cache[text] = svg
    return svg



# ---------- Ikon PWA (PNG dibuat server, tanpa file biner di repo) ----------

def _png_bytes(width, height, rows):
    """rows: list of bytes RGBA per baris -> PNG valid (pure python)."""
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))
    raw = b"".join(b"\x00" + row for row in rows)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9))
            + chunk(b"IEND", b""))


def _inside_rounded(x, y, x0, y0, x1, y1, r):
    if x < x0 or x >= x1 or y < y0 or y >= y1:
        return False
    cx = min(max(x, x0 + r), x1 - r - 1)
    cy = min(max(y, y0 + r), y1 - r - 1)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r or (x0 + r <= x < x1 - r) or (y0 + r <= y < y1 - r)


_icon_cache = {}


def pwa_icon(size, maskable=False):
    """Ikon ChatgenZ: gelembung chat putih di latar hijau WhatsApp.

    Dibuat server agar repo tetap teks (push tanpa biner) dan ikon selalu
    tersedia di alamat LAN/Tailscale mana pun. Maskable: latar penuh,
    gelembung di zona aman tengah.
    """
    key = (size, maskable)
    if key in _icon_cache:
        return _icon_cache[key]
    s = size
    bg = (0, 128, 105, 255)        # hijau khas WhatsApp
    bubble = (255, 255, 255, 255)
    dot = (0, 128, 105, 255)
    clear = (0, 0, 0, 0)
    pad = 0 if maskable else int(s * 0.02)
    corner = 0 if maskable else int(s * 0.22)
    # Gelembung chat: kotak membulat + ekor segitiga kiri bawah.
    inset = int(s * (0.24 if maskable else 0.17))
    bx0, by0 = inset, int(s * (0.26 if maskable else 0.20))
    bx1, by1 = s - inset, int(s * (0.66 if maskable else 0.68))
    br = int(s * 0.10)
    tail_x, tail_y = bx0 + int(s * 0.06), by1 + int(s * 0.13)
    dots_y = (by0 + by1) // 2
    dot_r = max(2, int(s * 0.045))
    dot_xs = [int(s * f) for f in (0.36, 0.50, 0.64)]
    rows = []
    for y in range(s):
        row = bytearray()
        for x in range(s):
            px = clear
            if _inside_rounded(x, y, pad, pad, s - pad, s - pad, corner):
                px = bg
            in_bubble = _inside_rounded(x, y, bx0, by0, bx1, by1, br)
            in_tail = (bx0 <= x <= tail_x + int(s * 0.16) and by1 - 2 <= y <= tail_y
                       and (x - bx0) + (tail_y - y) * 1.4 >= int(s * 0.10))
            if in_bubble or in_tail:
                px = bubble
            for dx in dot_xs:
                if (x - dx) ** 2 + (y - dots_y) ** 2 <= dot_r * dot_r:
                    px = dot
            row += bytes(px)
        rows.append(bytes(row))
    png = _png_bytes(s, s, rows)
    _icon_cache[key] = png
    return png


PWA_ICONS = {
    "/icons/icon-192.png": (192, False),
    "/icons/icon-512.png": (512, False),
    "/icons/icon-maskable-512.png": (512, True),
    "/icons/apple-touch-icon.png": (180, True),
}

LOGIN_PAGE = """<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>ChatgenZ — Masuk</title>
<style>
body{font-family:system-ui,sans-serif;background:#0b141a;color:#e9edef;
display:flex;min-height:100dvh;align-items:center;justify-content:center;margin:0}
.card{background:#111b21;border-radius:16px;padding:28px 24px;width:min(88vw,340px);text-align:center}
h1{font-size:20px;margin:0 0 6px}p{color:#8696a0;font-size:14px;line-height:1.5}
input{width:100%;box-sizing:border-box;font-size:26px;letter-spacing:8px;text-align:center;
padding:12px;border-radius:10px;border:1px solid #2a3942;background:#202c33;color:#e9edef}
button{width:100%;margin-top:14px;padding:13px;border:0;border-radius:10px;
background:#25d366;color:#07301b;font-size:16px;font-weight:800}
#err{color:#f15c6d;min-height:20px;font-size:14px}
</style></head><body>
<form class="card" id="f"><h1>💬 ChatgenZ</h1>
<p>Masukkan PIN dashboard. PIN tampil di jendela run.bat / Termux dan
panel “Buka di HP” pada PC.</p>
<input id="pin" inputmode="numeric" autocomplete="one-time-code"
maxlength="6" placeholder="••••••" autofocus>
<div id="err"></div><button type="submit">Masuk</button></form>
<script>
document.getElementById("f").addEventListener("submit",async e=>{
e.preventDefault();
const pin=document.getElementById("pin").value.trim();
const r=await fetch("/__chatgenz/login",{method:"POST",
headers:{"Content-Type":"application/json","X-ChatgenZ-Login":"1"},
body:JSON.stringify({pin})});
if(r.ok){location.reload();return;}
const d=await r.json().catch(()=>({}));
document.getElementById("err").textContent=d.error||"PIN salah.";
});
</script></body></html>"""




# ---------- Pengaturan AI lokal ----------
# Kunci API dimasukkan Noah sendiri lewat panel dashboard dan hanya
# tersimpan di data/ai-settings.json (gitignore). Kunci TIDAK PERNAH
# dikembalikan ke browser; panel hanya melihat status terisi/tidak.
# Panggilan ke penyedia AI dilakukan server ini (OpenAI-compatible),
# jadi kunci tidak ada di localStorage dan tidak kena CORS.
_ai_lock = threading.Lock()


def ai_settings():
    try:
        with open(AI_SETTINGS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, dict):
            return {
                "baseUrl": str(data.get("baseUrl") or AI_DEFAULT_BASE_URL),
                "model": str(data.get("model") or AI_DEFAULT_MODEL),
                "apiKey": str(data.get("apiKey") or ""),
            }
    except (OSError, ValueError):
        pass
    return {"baseUrl": AI_DEFAULT_BASE_URL, "model": AI_DEFAULT_MODEL, "apiKey": ""}


def ai_public_settings():
    data = ai_settings()
    return {
        "ok": True,
        "configured": bool(data["apiKey"]),
        "baseUrl": data["baseUrl"],
        "model": data["model"],
    }


def save_ai_settings(base_url, model, api_key, clear_key=False):
    base_url = (base_url or AI_DEFAULT_BASE_URL).strip().rstrip("/")
    parsed = urllib.parse.urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Alamat endpoint AI harus diawali http:// atau https://")
    if parsed.username or parsed.password:
        raise ValueError("Jangan taruh kunci di alamat endpoint; isi kolom kunci API.")
    if parsed.query or parsed.fragment:
        raise ValueError("Alamat endpoint AI tidak boleh berisi query/fragment.")
    host = (parsed.hostname or "").lower()
    is_loopback_host = host in ("localhost", "127.0.0.1", "::1")
    if parsed.scheme == "http" and not is_loopback_host:
        raise ValueError(
            "Endpoint AI harus https (http hanya untuk AI lokal di perangkat ini).")
    if parsed.port in (1878, 1879):
        raise ValueError("Endpoint AI tidak boleh menunjuk dashboard/bridge ChatgenZ.")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_loopback and (ip.is_private or ip.is_link_local or ip.is_reserved):
            raise ValueError("Endpoint AI tidak boleh alamat IP privat.")
    except ValueError as exc:
        if "privat" in str(exc):
            raise
    model = (model or AI_DEFAULT_MODEL).strip()[:120]
    if not model:
        raise ValueError("Model AI wajib diisi.")
    with _ai_lock:
        current = ai_settings()
        old_host = (urllib.parse.urlparse(current["baseUrl"]).hostname or "").lower()
        if current["apiKey"] and not api_key and not clear_key and \
                old_host and old_host != (parsed.hostname or "").lower():
            raise ValueError(
                "Host endpoint AI berubah: masukkan kunci API lagi agar "
                "kunci lama tidak terkirim ke host baru.")
        key = "" if clear_key else (api_key.strip() if api_key else current["apiKey"])
        data = {"baseUrl": base_url, "model": model, "apiKey": key}
        os.makedirs(os.path.dirname(AI_SETTINGS_FILE), exist_ok=True)
        tmp = AI_SETTINGS_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh)
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
        os.replace(tmp, AI_SETTINGS_FILE)
    return ai_public_settings()


def ai_chat(messages, system_prompt=None):
    """Panggil endpoint OpenAI-compatible /chat/completions."""
    data = ai_settings()
    if not data["apiKey"]:
        raise ValueError(
            "Kunci AI belum diisi. Buka Pengaturan AI di dashboard, "
            "isi kunci API penyedia AI kamu, lalu coba lagi.")
    clean = []
    total = 0
    for item in (messages or [])[-24:]:
        if not isinstance(item, dict):
            continue
        role = item.get("role") if item.get("role") in ("user", "assistant") else "user"
        content = str(item.get("content") or "").strip()[:8000]
        if not content:
            continue
        total += len(content)
        if total > 60000:
            break
        clean.append({"role": role, "content": content})
    if not clean:
        raise ValueError("Pesan AI kosong.")
    payload_messages = []
    if system_prompt:
        payload_messages.append({"role": "system", "content": system_prompt})
    payload_messages.extend(clean)
    body = json.dumps({
        "model": data["model"],
        "messages": payload_messages,
        "temperature": 0.7,
    }).encode("utf-8")
    req = urllib.request.Request(
        data["baseUrl"].rstrip("/") + "/chat/completions",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + data["apiKey"],
        },
    )
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(req, timeout=90) as resp:
            payload = json.loads(resp.read(262144).decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", "replace")[:300]
        except Exception:
            pass
        raise ValueError("Penyedia AI menolak (HTTP %d). %s" % (exc.code, detail))
    except Exception as exc:
        raise ValueError("Tidak bisa menghubungi penyedia AI: %s" % exc)
    try:
        reply = payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise ValueError("Jawaban penyedia AI tidak dikenali.")
    return str(reply).strip()

def hidden_kwargs():
    """Kwargs subprocess agar proses anak tidak memunculkan jendela CMD."""
    if IS_WINDOWS:
        return {"creationflags": 0x08000000 | 0x00000200}  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
    return {"start_new_session": True}


def pythonw_executable():
    """pythonw.exe (tanpa jendela konsol) bila ada di samping python.exe."""
    exe = sys.executable or ""
    if IS_WINDOWS and exe.lower().endswith("python.exe"):
        candidate = exe[: -len("python.exe")] + "pythonw.exe"
        if os.path.exists(candidate):
            return candidate
    return exe


def port_listening(port=PORT):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex((HOST, port)) == 0


def run_git(args, timeout=120):
    """Jalankan git; kembalikan (berhasil, output)."""
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")
    result = subprocess.run(
        ["git", "-c", "safe.directory=*"] + args,
        cwd=BASE_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=timeout,
        **hidden_kwargs(),
    )
    out = (result.stdout or "").strip()
    if result.returncode != 0 or args[0] in ("reset", "init"):
        log("git %s -> %s\n%s" % (" ".join(args), result.returncode, out))
    return result.returncode == 0, out


def git_head(ref="HEAD"):
    if not os.path.isdir(os.path.join(BASE_DIR, ".git")) or not shutil.which("git"):
        return None
    try:
        ok, out = run_git(["rev-parse", ref], timeout=15)
    except Exception:
        return None
    return out.splitlines()[0].strip() if ok and out else None


_status_lock = threading.Lock()
_status_cache = {"at": 0.0, "payload": None}


def read_last_update():
    try:
        with open(UPDATE_STATUS_FILE, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def write_last_update(payload):
    try:
        os.makedirs(os.path.dirname(UPDATE_STATUS_FILE), exist_ok=True)
        with open(UPDATE_STATUS_FILE, "w", encoding="utf-8") as fh:
            json.dump(payload, fh)
    except OSError:
        pass


def update_status(force=False):
    """Bandingkan commit lokal dengan main di GitHub.

    Inilah sumber kebenaran tombol Update: semua file ikut terdeteksi
    (termasuk server.py dan wa/bridge.js), bukan hanya file tampilan.
    Fetch di-throttle 10 detik agar polling 15 detik dari halaman
    tidak membebani jaringan.
    """
    now = time.time()
    with _status_lock:
        if not force and _status_cache["payload"] and now - _status_cache["at"] < 10:
            return _status_cache["payload"]
        local = git_head("HEAD")
        payload = {
            "ok": True,
            "local": local,
            "localShort": local[:7] if local else None,
            "remote": None,
            "remoteShort": None,
            "updateAvailable": None,
            "error": None,
            "bootId": BOOT_ID,
            "lastUpdate": read_last_update(),
            "checkedAt": int(now * 1000),
        }
        if not shutil.which("git"):
            payload["ok"] = False
            payload["error"] = "Git tidak ditemukan di PC ini."
        elif not os.path.isdir(os.path.join(BASE_DIR, ".git")):
            # Belum tersambung: update akan menyambungkan + menyelaraskan.
            payload["updateAvailable"] = True
            payload["error"] = "Folder belum tersambung ke GitHub."
        else:
            try:
                run_git(["remote", "set-url", "origin", REPO_URL], timeout=15)
                fetched, out = run_git(["fetch", "origin", "main"], timeout=60)
                if not fetched:
                    payload["ok"] = False
                    payload["error"] = "Gagal menghubungi GitHub: " + (out[-200:] or "fetch gagal")
                else:
                    remote = git_head("origin/main")
                    payload["remote"] = remote
                    payload["remoteShort"] = remote[:7] if remote else None
                    payload["updateAvailable"] = bool(remote and remote != local)
            except Exception as exc:
                payload["ok"] = False
                payload["error"] = "Gagal mengecek update: %r" % (exc,)
        _status_cache["at"] = now
        _status_cache["payload"] = payload
        return payload


def git_update():
    """Tarik versi terbaru dari GitHub. Kembalikan (berhasil, pesan)."""
    if not shutil.which("git"):
        log("Git tidak ditemukan, update dilewati.")
        return False, "Git tidak ditemukan di PC ini."
    try:
        if os.path.isdir(os.path.join(BASE_DIR, ".git")):
            run_git(["remote", "set-url", "origin", REPO_URL])
        else:
            log("Folder belum tersambung ke GitHub, menyambungkan sekarang.")
            ok, out = run_git(["init"])
            if not ok:
                return False, out[-300:]
            if not run_git(["remote", "add", "origin", REPO_URL])[0]:
                run_git(["remote", "set-url", "origin", REPO_URL])
        ok, out = run_git(["fetch", "origin", "main"])
        if not ok:
            return False, "Gagal menarik dari GitHub: " + out[-300:]
        # Selaraskan paksa: file lokal yang berubah (mis. package-lock
        # hasil npm install) tidak boleh menggagalkan update.
        ok, out = run_git(["reset", "--hard", "origin/main"])
        if not ok:
            return False, "Gagal menyelaraskan file: " + out[-300:]
        local, remote = git_head("HEAD"), git_head("origin/main")
        if not local or local != remote:
            return False, "Versi lokal (%s) belum sama dengan GitHub (%s)." % (local, remote)
        return True, "Terpasang versi %s." % local[:7]
    except Exception as exc:  # jangan sampai server tidak menyala lagi
        log("Update gagal: %r" % (exc,))
        return False, "Update gagal: %r" % (exc,)


def start_server_hidden():
    exe = pythonw_executable()
    subprocess.Popen(
        [exe, os.path.join(BASE_DIR, "server.py")],
        cwd=BASE_DIR,
        env=dict(os.environ, CHATGENZ_BASE_DIR=BASE_DIR),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
        **hidden_kwargs(),
    )



def ensure_wa_deps():
    """Pasang dependensi Node jembatan WhatsApp sekali bila belum ada."""
    if os.path.isdir(os.path.join(BASE_DIR, "node_modules", "@whiskeysockets", "baileys")):
        return True
    npm = shutil.which("npm")
    if not npm:
        log("npm tidak ditemukan, jembatan WhatsApp tidak bisa dipasang.")
        return False
    log("Memasang dependensi WhatsApp (npm install), sekali saja...")
    try:
        result = subprocess.run(
            [npm, "install", "--no-audit", "--no-fund"],
            cwd=BASE_DIR,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=600,
            **hidden_kwargs(),
        )
        log("npm install -> %s\n%s" % (result.returncode, (result.stdout or "").strip()[-2000:]))
        return result.returncode == 0
    except Exception as exc:
        log("npm install gagal: %r" % (exc,))
        return False


_wa_start_lock = threading.Lock()


def start_wa_bridge():
    """Nyalakan wa/bridge.js tersembunyi bila belum jalan.

    Dikunci agar thread awal server dan proxy yang gagal menghubungi
    bridge tidak men-spawn dua bridge sekaligus (pidfile tertimpa dan
    satu bridge yatim tertinggal di port 1879, terasa di Termux).
    """
    if os.environ.get("CHATGENZ_NO_WA"):
        return
    with _wa_start_lock:
        _start_wa_bridge_locked()


def _start_wa_bridge_locked():
    if port_listening(WA_PORT):
        return
    node = shutil.which("node")
    if not node or not os.path.exists(WA_BRIDGE):
        log("Node.js tidak ditemukan, jembatan WhatsApp tidak dijalankan.")
        return
    if not ensure_wa_deps():
        return
    try:
        os.makedirs(os.path.join(BASE_DIR, "data"), exist_ok=True)
        proc = subprocess.Popen(
            [node, WA_BRIDGE],
            cwd=BASE_DIR,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            **hidden_kwargs(),
        )
        with open(WA_PID_FILE, "w", encoding="utf-8") as fh:
            fh.write(str(proc.pid))
        log("Jembatan WhatsApp dinyalakan (PID %s)." % proc.pid)
        # Tunggu bridge benar-benar mendengar sebelum melepas kunci:
        # Node butuh beberapa detik, dan tanpa ini pemanggil berikutnya
        # melihat port masih kosong lalu men-spawn bridge kedua.
        for _ in range(75):
            if port_listening(WA_PORT) or proc.poll() is not None:
                break
            time.sleep(0.2)
    except Exception as exc:
        log("Jembatan WhatsApp gagal dinyalakan: %r" % (exc,))


def stop_wa_bridge():
    """Tutup jembatan WhatsApp lama (dipakai sebelum update).

    Selain PID tersimpan, proses yang masih mendengarkan port bridge
    juga ditutup: bila file PID hilang/basi, bridge versi lama tidak
    boleh tetap hidup dan menelan update (pesan masuk tidak tampil).
    """
    try:
        with open(WA_PID_FILE, encoding="utf-8") as fh:
            pid = int(fh.read().strip())
    except (OSError, ValueError):
        pid = 0
    if pid and pid != os.getpid():
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass
    for _ in range(30):  # tunggu port bridge bebas, maks ~3 detik
        if not port_listening(WA_PORT):
            return
        time.sleep(0.1)
    if IS_WINDOWS:
        subprocess.run(
            [
                "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
                "Get-NetTCPConnection -LocalPort %d -State Listen -ErrorAction SilentlyContinue "
                "| ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" % WA_PORT,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **hidden_kwargs(),
        )
        for _ in range(30):
            if not port_listening(WA_PORT):
                break
            time.sleep(0.1)

def apply_update(old_pid):
    """Dijalankan sebagai proses terpisah oleh endpoint update.

    Menutup server lama (tanpa Ctrl+C), menarik update, menyalakan lagi.
    """
    log("Update dimulai, menutup server lama PID %s." % old_pid)
    stop_wa_bridge()
    if old_pid and old_pid != os.getpid():
        try:
            os.kill(old_pid, signal.SIGTERM)
        except OSError:
            pass
    for _ in range(50):  # tunggu port bebas, maks ~5 detik
        if not port_listening():
            break
        time.sleep(0.1)
    if port_listening() and IS_WINDOWS:
        # Paksa hanya proses yang masih mendengarkan port 1878.
        subprocess.run(
            [
                "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
                "Get-NetTCPConnection -LocalPort %d -State Listen -ErrorAction SilentlyContinue "
                "| ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" % PORT,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **hidden_kwargs(),
        )
        for _ in range(30):
            if not port_listening():
                break
            time.sleep(0.1)

    before = git_head("HEAD")
    ok, message = git_update()
    write_last_update({
        "ok": ok,
        "message": message,
        "from": before,
        "to": git_head("HEAD"),
        "at": int(time.time() * 1000),
    })
    log("Update %s: %s Menyalakan server lagi." % ("selesai" if ok else "gagal", message))
    start_server_hidden()
    for _ in range(50):
        if port_listening():
            log("Server menyala lagi di port %d." % PORT)
            return
        time.sleep(0.1)
    log("Server belum menyala setelah update.")


class Handler(SimpleHTTPRequestHandler):
    server_version = "ChatgenZ"
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript",
    }

    def log_message(self, *args):  # diam, server tersembunyi
        pass

    def end_headers(self):
        # File aplikasi tidak boleh ditahan cache browser: setelah
        # update, halaman harus benar-benar memuat kode baru.
        path = self.path.split("?")[0].lower()
        if path.endswith((".html", ".js", ".css")) or path in ("/", ""):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


    def _is_loopback(self):
        # Tailscale Serve mem-proxy dari HP ke 127.0.0.1; request itu
        # BUKAN PC ini sendiri dan tetap wajib PIN/sesi.
        host = (self.headers.get("Host") or "").lower()
        if host.endswith(".ts.net") or self.headers.get("X-Forwarded-For") \
                or self.headers.get("Tailscale-User-Login"):
            return False
        try:
            return ipaddress.ip_address(self.client_address[0]).is_loopback
        except (ValueError, IndexError):
            return False

    def _has_session(self):
        cookie = self.headers.get("Cookie") or ""
        for part in cookie.split(";"):
            name, _, value = part.strip().partition("=")
            if name == SESSION_COOKIE:
                return hmac.compare_digest(value, session_token())
        return False

    def _authorized(self):
        # PC ini sendiri bebas PIN; HP/perangkat lain wajib sesi PIN.
        return self._is_loopback() or self._has_session()

    def _local_ok(self, header):
        # Endpoint sensitif: header khusus (anti CSRF situs lain) +
        # Origin seasal bila ada + loopback/sesi PIN.
        host = (self.headers.get("Host") or "").lower()
        origin = (self.headers.get("Origin") or "").lower()
        return (
            self.headers.get(header) == "1"
            and self._authorized()
            and bool(host)
            and (not origin or origin in ("http://" + host, "https://" + host))
        )

    def _send_login(self):
        body = LOGIN_PAGE.encode("utf-8")
        self.send_response(401)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _handle_login(self):
        if self.headers.get("X-ChatgenZ-Login") != "1":
            self.send_json(403, {"ok": False, "error": "forbidden"})
            return
        ip = self.client_address[0] if self.client_address else "?"
        now = time.time()
        attempts = [t for t in _login_attempts.get(ip, []) if now - t < 300]
        if len(attempts) >= 5:
            _login_attempts[ip] = attempts
            self.send_json(429, {"ok": False,
                                 "error": "Terlalu banyak PIN salah. Tunggu 5 menit."})
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length > 1024:
            self.send_json(413, {"ok": False, "error": "Permintaan terlalu besar."})
            return
        try:
            pin = str(json.loads(self.rfile.read(length) or b"{}").get("pin") or "")
        except ValueError:
            pin = ""
        if not hmac.compare_digest(pin, dashboard_pin()["pin"]):
            attempts.append(now)
            _login_attempts[ip] = attempts
            self.send_json(401, {"ok": False, "error": "PIN salah."})
            return
        _login_attempts.pop(ip, None)
        body = json.dumps({"ok": True}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header(
            "Set-Cookie",
            "%s=%s; Path=/; Max-Age=%d; HttpOnly; SameSite=Lax"
            % (SESSION_COOKIE, session_token(), SESSION_MAX_AGE),
        )
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def proxy_wa(self):
        """Teruskan /__chatgenz/wa/... ke jembatan WhatsApp lokal."""
        if not self._local_ok("X-ChatgenZ-WA"):
            self.send_json(403, {"ok": False, "error": "forbidden"})
            return
        rest = self.path[len("/__chatgenz/wa"):] or "/"
        body = None
        if self.command == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_PROXY_BODY:
                self.send_json(413, {"ok": False,
                                     "error": "File lebih dari batas 16 MB."})
                return
            body = self.rfile.read(length) if length else b"{}"
        req = urllib.request.Request(
            "http://%s:%d%s" % (HOST, WA_PORT, rest),
            data=body,
            method=self.command,
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                payload = resp.read()
                code = resp.status
        except urllib.error.HTTPError as exc:
            payload = exc.read()
            code = exc.code
        except Exception:
            # Bridge belum jalan: coba nyalakan, lalu beri tahu halaman.
            threading.Thread(target=start_wa_bridge, daemon=True).start()
            self.send_json(503, {
                "ok": False,
                "error": "WhatsApp belum siap. Jalankan run.bat (PC) atau run-termux.sh (HP) lagi.",
            })
            return
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)


    def _read_json_body(self, limit=200000):
        length = int(self.headers.get("Content-Length") or 0)
        if length > limit:
            raise ValueError("Permintaan terlalu besar.")
        raw = self.rfile.read(length) if length else b"{}"
        return json.loads(raw or b"{}")

    def _serve_media(self, path):
        # Media WhatsApp lokal: hanya loopback/sesi PIN. Nama file
        # dibuat bridge dari hash; traversal ditolak keras.
        if not self._authorized():
            self.send_json(401, {"ok": False, "error": "PIN diperlukan"})
            return
        name = urllib.parse.unquote(path[len("/__chatgenz/media/"):])
        if not name or "/" in name or "\\" in name or name in (".", ".."):
            self.send_json(404, {"ok": False, "error": "not found"})
            return
        full = os.path.join(MEDIA_DIR, name)
        if os.path.dirname(os.path.abspath(full)) != os.path.abspath(MEDIA_DIR) \
                or not os.path.isfile(full):
            self.send_json(404, {"ok": False, "error": "not found"})
            return
        ext = os.path.splitext(name)[1].lower()
        types = {
            ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
            ".webp": "image/webp", ".gif": "image/gif", ".mp4": "video/mp4",
            ".webm": "video/webm", ".ogg": "audio/ogg", ".mp3": "audio/mpeg",
            ".m4a": "audio/mp4", ".wav": "audio/wav", ".pdf": "application/pdf",
        }
        size = os.path.getsize(full)
        query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        download = (query.get("download") or [""])[0] == "1"
        start, end = 0, size - 1
        range_header = self.headers.get("Range") or ""
        if range_header.startswith("bytes=") and size:
            try:
                first, _, last = range_header[6:].partition("-")
                start = int(first) if first else 0
                end = int(last) if last else size - 1
                end = min(end, size - 1)
                if start < 0 or start > end:
                    raise ValueError
            except ValueError:
                self.send_json(416, {"ok": False, "error": "range tidak valid"})
                return
            self.send_response(206)
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        else:
            self.send_response(200)
        self.send_header("Content-Type", types.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(end - start + 1 if size else 0))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        safe_inline = ext in (".jpg", ".jpeg", ".png", ".webp", ".gif",
                              ".mp4", ".webm", ".ogg", ".mp3", ".m4a", ".wav")
        self.send_header(
            "Content-Disposition",
            '%s; filename="%s"' % (
                "attachment" if download or not safe_inline else "inline", name))
        self.end_headers()
        with open(full, "rb") as fh:
            fh.seek(start)
            remaining = end - start + 1
            while remaining > 0:
                chunk = fh.read(min(65536, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def _handle_ai(self, path):
        if not self._local_ok("X-ChatgenZ-AI"):
            self.send_json(403, {"ok": False, "error": "forbidden"})
            return
        try:
            if self.command == "GET" and path == "/__chatgenz/ai/settings":
                self.send_json(200, ai_public_settings())
                return
            body = self._read_json_body()
            if path == "/__chatgenz/ai/settings":
                result = save_ai_settings(
                    str(body.get("baseUrl") or ""),
                    str(body.get("model") or ""),
                    str(body.get("apiKey") or ""),
                    clear_key=body.get("clearKey") is True)
                self.send_json(200, result)
                return
            if path == "/__chatgenz/ai/chat":
                reply = ai_chat(
                    body.get("messages") or [],
                    "Kamu asisten AI di dashboard ChatgenZ milik Noah. "
                    "Jawab dalam bahasa Indonesia yang lugas dan membantu, "
                    "kecuali Noah memakai bahasa lain.")
                self.send_json(200, {"ok": True, "reply": reply})
                return
            if path == "/__chatgenz/ai/draft":
                # Hanya dipanggil saat Noah menekan Bantu balas; isi
                # chat tidak pernah dikirim ke AI tanpa tombol itu.
                context = body.get("messages") or []
                instruction = str(body.get("instruction") or "").strip()[:500]
                prompt = (
                    "Susun SATU draf balasan WhatsApp untuk Noah. "
                    "Tulis hanya teks balasannya, tanpa pembuka/penutup "
                    "tambahan, nada wajar seperti manusia, bahasa mengikuti "
                    "lawan bicara. Jangan mengaku sudah mengirim apa pun.")
                if instruction:
                    prompt += " Arahan Noah: " + instruction
                reply = ai_chat(context, prompt)
                self.send_json(200, {"ok": True, "draft": reply})
                return
            self.send_json(404, {"ok": False, "error": "not found"})
        except ValueError as exc:
            self.send_json(400, {"ok": False, "error": str(exc)})

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/__chatgenz/wa/"):
            self.proxy_wa()
            return
        if path.startswith("/__chatgenz/media/"):
            self._serve_media(path)
            return
        if path.startswith("/__chatgenz/ai/"):
            self._handle_ai(path)
            return
        if path == "/__chatgenz/ping":
            if not self._authorized():
                self.send_json(401, {"ok": False, "error": "PIN diperlukan"})
                return
            local = git_head("HEAD")
            self.send_json(200, {
                "ok": True, "app": "ChatgenZ", "bootId": BOOT_ID,
                "version": local[:7] if local else None, "commit": local,
            })
            return
        if path == "/__chatgenz/update-status":
            if not self._local_ok("X-ChatgenZ-Update"):
                self.send_json(403, {"ok": False, "error": "forbidden"})
                return
            self.send_json(200, update_status())
            return
        if path == "/__chatgenz/access-info":
            if not self._local_ok("X-ChatgenZ-Access"):
                self.send_json(403, {"ok": False, "error": "forbidden"})
                return
            self.send_json(200, {
                "ok": True,
                "addresses": access_addresses(),
                # PIN hanya ditampilkan di PC ini sendiri.
                "pin": dashboard_pin()["pin"] if self._is_loopback() else None,
            })
            return
        if path == "/__chatgenz/access-qr":
            if not self._local_ok("X-ChatgenZ-Access"):
                self.send_json(403, {"ok": False, "error": "forbidden"})
                return
            query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            url = (query.get("url") or [""])[0]
            allowed = {e["url"] for e in access_addresses()}
            svg = qr_svg(url) if url in allowed else None
            if not svg:
                self.send_json(404, {"ok": False, "error": "QR tidak tersedia"})
                return
            body = svg.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "image/svg+xml")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        # Ikon PWA: PNG dibuat server. Publik tanpa PIN (tidak ada data
        # di dalamnya) agar Chrome Android bisa membacanya untuk pasang
        # aplikasi; manifest & service worker juga publik, isinya hanya
        # nama/ikon/cangkang aplikasi, bukan data WhatsApp atau PIN.
        if path in PWA_ICONS or path == "/favicon.ico":
            size, maskable = PWA_ICONS.get(path, (192, False))
            body = pwa_icon(size, maskable)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.end_headers()
            self.wfile.write(body)
            return
        # File statis: wajib PIN dari perangkat lain, dan hanya file
        # aplikasi. Folder data/ (sesi WhatsApp), wa/, node_modules/,
        # server.py, run.bat tidak pernah disajikan ke jaringan.
        decoded = urllib.parse.unquote(path)
        if decoded in ("/manifest.webmanifest", "/sw.js"):
            super().do_GET()
            return
        if not self._authorized():
            self._send_login()
            return
        if decoded in ("/", "/index.html") \
                or decoded.startswith(("/css/", "/js/")):
            super().do_GET()
            return
        self.send_json(404, {"ok": False, "error": "not found"})

    def do_HEAD(self):
        self.send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        path = self.path.split("?")[0]
        if path == "/__chatgenz/login":
            self._handle_login()
            return
        if path.startswith("/__chatgenz/wa/"):
            self.proxy_wa()
            return
        if path.startswith("/__chatgenz/ai/"):
            self._handle_ai(path)
            return
        if path != "/__chatgenz/update":
            self.send_json(404, {"ok": False, "error": "not found"})
            return
        if not self._local_ok("X-ChatgenZ-Update"):
            self.send_json(403, {"ok": False, "error": "forbidden"})
            return

        # Proses updater terpisah dari salinan sementara: menutup server
        # ini, git update (server.py asli bebas ditimpa), menyalakan lagi.
        updater = os.path.join(tempfile.gettempdir(), "chatgenz-updater.py")
        try:
            shutil.copyfile(os.path.join(BASE_DIR, "server.py"), updater)
        except OSError:
            updater = os.path.abspath(__file__)
        subprocess.Popen(
            [sys.executable, updater, "--apply-update", str(os.getpid())],
            cwd=BASE_DIR,
            env=dict(os.environ, CHATGENZ_BASE_DIR=BASE_DIR),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            **hidden_kwargs(),
        )
        self.send_json(202, {"ok": True, "message": "update dimulai"})
        threading.Thread(target=self.server.shutdown, daemon=True).start()


def main():
    if len(sys.argv) >= 3 and sys.argv[1] == "--apply-update":
        try:
            old_pid = int(sys.argv[2])
        except ValueError:
            old_pid = 0
        apply_update(old_pid)
        return
    dashboard_pin()  # buat PIN sekali agar run.bat bisa menampilkannya
    threading.Thread(target=start_wa_bridge, daemon=True).start()
    handler = partial(Handler, directory=BASE_DIR)
    with ThreadingHTTPServer((BIND_HOST, PORT), handler) as httpd:
        httpd.daemon_threads = True
        httpd.serve_forever()


if __name__ == "__main__":
    main()
