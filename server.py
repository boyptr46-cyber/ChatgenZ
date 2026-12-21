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
(header khusus + Host/Origin localhost), jadi situs lain tidak bisa
memicunya.
"""

import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"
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


def log(message):
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as fh:
            fh.write("[%s] %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), message))
    except OSError:
        pass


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


def start_wa_bridge():
    """Nyalakan wa/bridge.js tersembunyi bila belum jalan."""
    if os.environ.get("CHATGENZ_NO_WA"):
        return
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


    def _local_ok(self, header):
        host = (self.headers.get("Host") or "").lower()
        origin = (self.headers.get("Origin") or "").lower()
        allowed_hosts = {"localhost:%d" % PORT, "127.0.0.1:%d" % PORT}
        allowed_origins = {"http://" + h for h in allowed_hosts}
        return (
            self.headers.get(header) == "1"
            and host in allowed_hosts
            and (not origin or origin in allowed_origins)
        )

    def proxy_wa(self):
        """Teruskan /__chatgenz/wa/... ke jembatan WhatsApp lokal."""
        if not self._local_ok("X-ChatgenZ-WA"):
            self.send_json(403, {"ok": False, "error": "forbidden"})
            return
        rest = self.path[len("/__chatgenz/wa"):] or "/"
        body = None
        if self.command == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else b"{}"
        req = urllib.request.Request(
            "http://%s:%d%s" % (HOST, WA_PORT, rest),
            data=body,
            method=self.command,
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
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
                "error": "WhatsApp belum siap. Jalankan run.bat lagi.",
            })
            return
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path.split("?")[0].startswith("/__chatgenz/wa/"):
            self.proxy_wa()
            return
        if self.path.split("?")[0] == "/__chatgenz/ping":
            local = git_head("HEAD")
            self.send_json(200, {
                "ok": True, "app": "ChatgenZ", "bootId": BOOT_ID,
                "version": local[:7] if local else None, "commit": local,
            })
            return
        if self.path.split("?")[0] == "/__chatgenz/update-status":
            if not self._local_ok("X-ChatgenZ-Update"):
                self.send_json(403, {"ok": False, "error": "forbidden"})
                return
            self.send_json(200, update_status())
            return
        super().do_GET()

    def do_POST(self):
        if self.path.split("?")[0].startswith("/__chatgenz/wa/"):
            self.proxy_wa()
            return
        if self.path.split("?")[0] != "/__chatgenz/update":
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
    threading.Thread(target=start_wa_bridge, daemon=True).start()
    handler = partial(Handler, directory=BASE_DIR)
    with ThreadingHTTPServer((HOST, PORT), handler) as httpd:
        httpd.daemon_threads = True
        httpd.serve_forever()


if __name__ == "__main__":
    main()
