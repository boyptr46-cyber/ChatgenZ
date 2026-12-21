// Jembatan WhatsApp ChatgenZ — akun pribadi Noah dalam satu dashboard.
//
// Memakai Baileys (@whiskeysockets/baileys), library tidak resmi yang
// meniru WhatsApp Web. Ini BUKAN WhatsApp Business API resmi Meta:
// secara aturan WhatsApp program tidak resmi dilarang, jadi risiko
// pembatasan/blokir nomor tetap ada meski pemakaian personal wajar.
// Karena itu di sini TIDAK ada fitur kirim massal/broadcast — hanya
// membalas percakapan yang masuk, satu lawan satu.
//
// Sesi login tiap akun dan riwayat chat disimpan lokal di folder data/
// (di-gitignore, tidak pernah di-push ke GitHub).
//
// Bridge ini hanya mendengar di 127.0.0.1:1879 dan diakses lewat proxy
// server.py (/__chatgenz/wa/...), bukan langsung dari browser lain.
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const HOST = "127.0.0.1";
const PORT = 1879;
const BASE_DIR = path.join(__dirname, "..");
const DATA_DIR = path.join(BASE_DIR, "data");
const AUTH_ROOT = path.join(DATA_DIR, "wa-auth");
const HISTORY_FILE = path.join(DATA_DIR, "wa-history.json");
const ACCOUNTS_FILE = path.join(DATA_DIR, "wa-accounts.json");
const MAX_HISTORY = 5000;

const DEFAULT_ACCOUNTS = [
  { id: "marketing", name: "Marketing" },
  { id: "desain", name: "Desain" },
  { id: "toko", name: "Toko" },
  { id: "engineer", name: "Engineer" }
];

// Daftar akun tersimpan lokal persisten di data/wa-accounts.json.
// Id akun stabil (kunci folder sesi login), nama boleh diganti kapan saja.
let ACCOUNTS = loadAccounts();
function loadAccounts() {
  try {
    const parsed = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
    if (Array.isArray(parsed)) {
      const clean = parsed
        .filter(a => a && typeof a.id === "string" && /^[a-z0-9][a-z0-9-]*$/.test(a.id) &&
          typeof a.name === "string" && a.name.trim())
        .map(a => ({ id: a.id, name: a.name.trim().slice(0, 40) }));
      const seen = new Set();
      const unique = clean.filter(a => !seen.has(a.id) && seen.add(a.id));
      if (unique.length) return unique;
    }
  } catch (e) { /* belum ada daftar tersimpan: pakai bawaan */ }
  return DEFAULT_ACCOUNTS.slice();
}
function saveAccounts() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = ACCOUNTS_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(ACCOUNTS, null, 2));
  fs.renameSync(tmp, ACCOUNTS_FILE);
}
function cleanAccountName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").slice(0, 40);
}
function nameTaken(name, exceptId) {
  return ACCOUNTS.some(a => a.id !== exceptId &&
    a.name.toLowerCase() === name.toLowerCase());
}
function newAccountId(name) {
  const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 24) || "akun";
  let id;
  do {
    id = slug + "-" + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 6);
  } while (state[id]);
  return id;
}

// status: belum-login | menunggu-qr | menghubungkan | terhubung | terputus
const state = {};
function ensureState(a) {
  if (!state[a.id]) {
    state[a.id] = {
      id: a.id,
      name: a.name,
      status: "belum-login",
      phone: null,
      qrDataUrl: null,
      lastError: null,
      sock: null,
      manualStop: false,
      reconnectTimer: null,
      reconnectDelay: 3000
    };
  }
  state[a.id].name = a.name;
  return state[a.id];
}
ACCOUNTS.forEach(ensureState);

// ---------- Riwayat chat lokal ----------
let history = { seq: 0, messages: [] };
function loadHistory() {
  try {
    const raw = fs.readFileSync(HISTORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.messages)) {
      history = { seq: parsed.seq || parsed.messages.length, messages: parsed.messages };
    }
  } catch (e) { /* belum ada riwayat */ }
}
let saveTimer = null;
function saveHistory() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = HISTORY_FILE + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(history));
      fs.renameSync(tmp, HISTORY_FILE);
    } catch (e) { /* abaikan, coba lagi pada pesan berikutnya */ }
  }, 300);
}
const seenIds = new Set();
function recordMessage(msg) {
  const key = msg.accountId + ":" + msg.id;
  if (seenIds.has(key)) return null;
  seenIds.add(key);
  msg.seq = ++history.seq;
  history.messages.push(msg);
  if (history.messages.length > MAX_HISTORY) {
    history.messages.splice(0, history.messages.length - MAX_HISTORY);
  }
  saveHistory();
  return msg;
}
loadHistory();
history.messages.forEach(m => seenIds.add(m.accountId + ":" + m.id));

// ---------- Baileys ----------
let baileys = null;
let QRCode = null;
try {
  baileys = require("@whiskeysockets/baileys");
  QRCode = require("qrcode");
} catch (e) {
  console.error("Dependensi WhatsApp belum terpasang:", e.message);
}

const silentLogger = {
  level: "silent",
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
  child() { return silentLogger; }
};

function extractText(message) {
  if (!message) return "";
  const m = message.ephemeralMessage?.message || message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message || message;
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    (m.imageMessage ? "[Foto]" : "") ||
    (m.videoMessage ? "[Video]" : "") ||
    (m.audioMessage ? "[Pesan suara]" : "") ||
    (m.documentMessage ? "[Dokumen]" : "") ||
    (m.stickerMessage ? "[Stiker]" : "") ||
    (m.locationMessage ? "[Lokasi]" : "") ||
    (m.contactMessage ? "[Kontak]" : "") ||
    ""
  );
}

function authDir(accountId) {
  return path.join(AUTH_ROOT, accountId);
}
function hasSavedSession(accountId) {
  try {
    const creds = JSON.parse(fs.readFileSync(path.join(authDir(accountId), "creds.json"), "utf8"));
    return !!(creds && creds.me && creds.me.id);
  } catch (e) {
    return false;
  }
}

async function connectAccount(accountId) {
  const acc = state[accountId];
  if (!acc || acc.sock) return acc;
  if (!baileys) {
    acc.status = "terputus";
    acc.lastError = "Dependensi WhatsApp (Baileys) belum terpasang. Jalankan run.bat lagi agar npm install berjalan.";
    return acc;
  }
  acc.manualStop = false;
  acc.status = "menghubungkan";
  acc.lastError = null;

  const { state: authState, saveCreds } = await baileys.useMultiFileAuthState(authDir(accountId));
  let version;
  try {
    ({ version } = await baileys.fetchLatestWaWebVersion({}));
  } catch (e) { /* pakai versi bawaan library */ }

  const sock = baileys.makeWASocket({
    version,
    auth: authState,
    logger: silentLogger,
    browser: baileys.Browsers.windows("ChatgenZ"),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false
  });
  acc.sock = sock;

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async update => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      acc.status = "menunggu-qr";
      try {
        acc.qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
      } catch (e) {
        acc.qrDataUrl = null;
      }
    }
    if (connection === "open") {
      acc.status = "terhubung";
      acc.qrDataUrl = null;
      acc.lastError = null;
      acc.reconnectDelay = 3000;
      const meId = sock.user && sock.user.id ? String(sock.user.id) : "";
      acc.phone = meId ? "+" + meId.split(":")[0].split("@")[0] : null;
    }
    if (connection === "close") {
      const code = lastDisconnect && lastDisconnect.error &&
        lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      acc.sock = null;
      acc.qrDataUrl = null;
      if (acc.manualStop) {
        acc.status = hasSavedSession(accountId) ? "terputus" : "belum-login";
        return;
      }
      if (code === baileys.DisconnectReason.loggedOut) {
        acc.status = "belum-login";
        acc.phone = null;
        acc.lastError = "Sesi dikeluarkan dari HP. Hubungkan lagi dan scan QR untuk masuk kembali.";
        return;
      }
      if (code === baileys.DisconnectReason.restartRequired) {
        // Normal tepat setelah scan QR pertama: sambung ulang segera.
        acc.status = "menghubungkan";
        setTimeout(() => connectAccount(accountId).catch(() => {}), 500);
        return;
      }
      acc.status = "terputus";
      acc.lastError = "Koneksi terputus" + (code ? " (kode " + code + ")" : "") +
        ", menyambung ulang otomatis…";
      clearTimeout(acc.reconnectTimer);
      acc.reconnectTimer = setTimeout(() => {
        connectAccount(accountId).catch(() => {});
      }, acc.reconnectDelay);
      acc.reconnectDelay = Math.min(acc.reconnectDelay * 2, 60000);
    }
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    if (type !== "notify" && type !== "append") return;
    for (const msg of messages || []) {
      try {
        const jid = msg.key && msg.key.remoteJid;
        if (!jid || jid === "status@broadcast") continue;
        // Personal satu lawan satu saja: abaikan grup dan saluran.
        if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) continue;
        const text = extractText(msg.message);
        if (!text) continue;
        const ts = Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000);
        recordMessage({
          id: String(msg.key.id || (accountId + "-" + ts + "-" + Math.random().toString(36).slice(2))),
          accountId,
          accountName: acc.name,
          jid,
          fromMe: !!(msg.key && msg.key.fromMe),
          text,
          timestamp: ts * 1000,
          pushName: msg.pushName || null
        });
      } catch (e) { /* satu pesan rusak tidak boleh menjatuhkan bridge */ }
    }
  });

  return acc;
}

async function disconnectAccount(accountId, logout) {
  const acc = state[accountId];
  if (!acc) return acc;
  acc.manualStop = true;
  clearTimeout(acc.reconnectTimer);
  const sock = acc.sock;
  acc.sock = null;
  acc.qrDataUrl = null;
  if (sock) {
    try {
      if (logout) await sock.logout();
      else sock.end(undefined);
    } catch (e) { /* abaikan */ }
    try { sock.ws && sock.ws.close(); } catch (e) { /* abaikan */ }
  }
  if (logout) {
    // Hapus sesi lokal agar bisa scan nomor lain dari awal.
    try { fs.rmSync(authDir(accountId), { recursive: true, force: true }); } catch (e) { /* abaikan */ }
    acc.phone = null;
    acc.status = "belum-login";
  } else {
    acc.status = hasSavedSession(accountId) ? "terputus" : "belum-login";
  }
  acc.lastError = null;
  return acc;
}

function publicAccount(acc) {
  return {
    id: acc.id,
    name: acc.name,
    status: acc.status,
    phone: acc.phone,
    qrDataUrl: acc.status === "menunggu-qr" ? acc.qrDataUrl : null,
    lastError: acc.lastError,
    hasSession: hasSavedSession(acc.id)
  };
}

// ---------- HTTP API lokal ----------
function sendJson(res, code, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}
function readBody(req) {
  return new Promise(resolve => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > 100000) req.destroy();
    });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + HOST + ":" + PORT);
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (req.method === "GET" && url.pathname === "/ping") {
      return sendJson(res, 200, { ok: true, app: "ChatgenZ WA bridge", depsReady: !!baileys });
    }
    if (req.method === "GET" && url.pathname === "/accounts") {
      return sendJson(res, 200, {
        ok: true,
        depsReady: !!baileys,
        accounts: ACCOUNTS.map(a => publicAccount(state[a.id]))
      });
    }
    if (req.method === "POST" && url.pathname === "/accounts") {
      const body = await readBody(req);
      const name = cleanAccountName(body.name);
      if (!name) return sendJson(res, 400, { ok: false, error: "Nama akun wajib diisi." });
      if (nameTaken(name, null)) {
        return sendJson(res, 409, { ok: false, error: "Nama akun \"" + name + "\" sudah dipakai." });
      }
      const acc = { id: newAccountId(name), name };
      ACCOUNTS.push(acc);
      ensureState(acc);
      saveAccounts();
      return sendJson(res, 200, {
        ok: true, account: publicAccount(state[acc.id]),
        accounts: ACCOUNTS.map(a => publicAccount(state[a.id]))
      });
    }
    if (req.method === "POST" && parts[0] === "accounts" && parts[2] === "rename") {
      const def = ACCOUNTS.find(a => a.id === parts[1]);
      if (!def) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      const body = await readBody(req);
      const name = cleanAccountName(body.name);
      if (!name) return sendJson(res, 400, { ok: false, error: "Nama akun wajib diisi." });
      if (nameTaken(name, def.id)) {
        return sendJson(res, 409, { ok: false, error: "Nama akun \"" + name + "\" sudah dipakai." });
      }
      def.name = name; // id tetap: sesi login tidak berubah
      ensureState(def);
      saveAccounts();
      return sendJson(res, 200, {
        ok: true, account: publicAccount(state[def.id]),
        accounts: ACCOUNTS.map(a => publicAccount(state[a.id]))
      });
    }
    if (req.method === "POST" && parts[0] === "accounts" && parts[2] === "delete") {
      const def = ACCOUNTS.find(a => a.id === parts[1]);
      if (!def) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      const acc = state[def.id];
      if (acc.sock || acc.status === "terhubung" || acc.status === "menghubungkan" ||
          acc.status === "menunggu-qr") {
        return sendJson(res, 409, {
          ok: false,
          error: "Akun " + def.name + " masih terhubung. Putuskan dulu, baru bisa dihapus."
        });
      }
      clearTimeout(acc.reconnectTimer);
      ACCOUNTS = ACCOUNTS.filter(a => a.id !== def.id);
      delete state[def.id];
      saveAccounts();
      try { fs.rmSync(authDir(def.id), { recursive: true, force: true }); } catch (e) { /* abaikan */ }
      return sendJson(res, 200, {
        ok: true,
        accounts: ACCOUNTS.map(a => publicAccount(state[a.id]))
      });
    }
    if (req.method === "POST" && parts[0] === "accounts" && parts[2] === "connect") {
      const acc = state[parts[1]];
      if (!acc) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      await connectAccount(acc.id);
      return sendJson(res, 200, { ok: true, account: publicAccount(acc) });
    }
    if (req.method === "POST" && parts[0] === "accounts" && parts[2] === "disconnect") {
      const acc = state[parts[1]];
      if (!acc) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      const body = await readBody(req);
      await disconnectAccount(acc.id, body.logout !== false);
      return sendJson(res, 200, { ok: true, account: publicAccount(acc) });
    }
    if (req.method === "GET" && url.pathname === "/messages") {
      const since = Number(url.searchParams.get("since")) || 0;
      const messages = history.messages.filter(m => m.seq > since);
      return sendJson(res, 200, { ok: true, seq: history.seq, messages });
    }
    if (req.method === "POST" && url.pathname === "/send") {
      const body = await readBody(req);
      const acc = state[body.accountId];
      const text = String(body.text || "").trim();
      if (!acc || !body.jid || !text) {
        return sendJson(res, 400, { ok: false, error: "accountId, jid, dan text wajib diisi" });
      }
      // Hanya membalas percakapan yang sudah masuk — tidak ada kirim
      // ke nomor baru, tidak ada broadcast/massal.
      const known = history.messages.some(
        m => m.accountId === acc.id && m.jid === body.jid && !m.fromMe
      );
      if (!known) {
        return sendJson(res, 403, {
          ok: false,
          error: "Hanya bisa membalas percakapan yang sudah masuk ke akun ini."
        });
      }
      if (!acc.sock || acc.status !== "terhubung") {
        return sendJson(res, 409, {
          ok: false,
          error: "Akun " + acc.name + " belum terhubung. Buka panel Akun WhatsApp dan scan QR dulu."
        });
      }
      const sent = await acc.sock.sendMessage(body.jid, { text });
      const recorded = recordMessage({
        id: String((sent && sent.key && sent.key.id) || ("local-" + Date.now())),
        accountId: acc.id,
        accountName: acc.name,
        jid: body.jid,
        fromMe: true,
        text,
        timestamp: Date.now(),
        pushName: null
      });
      return sendJson(res, 200, { ok: true, message: recorded, seq: history.seq });
    }
    return sendJson(res, 404, { ok: false, error: "not found" });
  } catch (e) {
    return sendJson(res, 500, { ok: false, error: String(e && e.message || e) });
  }
});

server.listen(PORT, HOST, () => {
  console.log("ChatgenZ WA bridge di http://" + HOST + ":" + PORT);
  // Akun yang sesinya sudah tersimpan langsung disambungkan lagi.
  ACCOUNTS.forEach(a => {
    if (hasSavedSession(a.id)) {
      connectAccount(a.id).catch(e => {
        state[a.id].status = "terputus";
        state[a.id].lastError = String(e && e.message || e);
      });
    }
  });
});
