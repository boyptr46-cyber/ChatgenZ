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
PORT = 1878
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_URL = "https://github.com/boyptr46-cyber/ChatgenZ.git"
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
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")
    result = subprocess.run(
        ["git"] + args,
        cwd=BASE_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=timeout,
        **hidden_kwargs(),
    )
    log("git %s -> %s\n%s" % (" ".join(args), result.returncode, (result.stdout or "").strip()))
    return result.returncode == 0


def git_update():
    """Tarik versi terbaru dari GitHub. True bila berhasil."""
    if not shutil.which("git"):
        log("Git tidak ditemukan, update dilewati.")
        return False
    try:
        if os.path.isdir(os.path.join(BASE_DIR, ".git")):
            run_git(["remote", "set-url", "origin", REPO_URL])
            if run_git(["pull", "origin", "main"]):
                return True
            log("git pull gagal, menyelaraskan paksa ke versi GitHub.")
        else:
            log("Folder belum tersambung ke GitHub, menyambungkan sekarang.")
            if not run_git(["init"]):
                return False
            if not run_git(["remote", "add", "origin", REPO_URL]):
                run_git(["remote", "set-url", "origin", REPO_URL])
        return run_git(["fetch", "origin", "main"]) and run_git(
            ["reset", "--hard", "origin/main"]
        )
    except Exception as exc:  # jangan sampai server tidak menyala lagi
        log("Update gagal: %r" % (exc,))
        return False


def start_server_hidden():
    exe = pythonw_executable()
    subprocess.Popen(
        [exe, os.path.join(BASE_DIR, "server.py")],
        cwd=BASE_DIR,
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

    ok = git_update()
    log("Update %s, menyalakan server lagi." % ("selesai" if ok else "gagal, lanjut versi lokal"))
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
            self.send_json(200, {"ok": True, "app": "ChatgenZ"})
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

        # Proses updater terpisah: menutup server ini, git update, menyalakan lagi.
        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__), "--apply-update", str(os.getpid())],
            cwd=BASE_DIR,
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
