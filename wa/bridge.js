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
const BRIDGE_VERSION = 8;
const BRIDGE_BOOT_ID = Date.now().toString(36) + "-" +
  Math.random().toString(36).slice(2, 10);
const SEND_TIMEOUT_MS = 30000; // batas menunggu konfirmasi server WA
const SEND_READY_WAIT_MS = 12000; // batas menunggu socket reconnect
const BASE_DIR = path.join(__dirname, "..");
// Env hanya untuk uji terisolasi; pemakaian normal selalu folder data/.
const DATA_DIR = process.env.CHATGENZ_DATA_DIR || path.join(BASE_DIR, "data");
const AUTH_ROOT = path.join(DATA_DIR, "wa-auth");
const HISTORY_FILE = path.join(DATA_DIR, "wa-history.json");
const ACCOUNTS_FILE = path.join(DATA_DIR, "wa-accounts.json");
const LOG_FILE = path.join(DATA_DIR, "wa-bridge.log");
const RAW_FILE = path.join(DATA_DIR, "wa-raw.json");
const MANUAL_FILE = path.join(DATA_DIR, "wa-manual.json");
const MEDIA_DIR = path.join(DATA_DIR, "wa-media");
const MAX_MEDIA_BYTES = 16 * 1024 * 1024; // batas jelas dashboard: 16 MB
const MAX_BODY_BYTES = 24 * 1024 * 1024; // base64 media 16 MB + metadata
const MAX_RAW = 1000;
const MAX_HISTORY = 5000;
const MAX_HISTORY_IMPORT = 500; // pesan terbaru per history sync
const PLACEHOLDER_TEXT = "[Pesan belum terbaca — buka WhatsApp di HP]";

// Diagnostik ringkas ke data/wa-bridge.log (tanpa isi pesan, nomor
// disamarkan) agar kegagalan pesan masuk terlihat, bukan diam saja.
function logDiag(event, detail) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    try {
      if (fs.statSync(LOG_FILE).size > 262144) fs.truncateSync(LOG_FILE, 0);
    } catch (e) { /* belum ada log */ }
    fs.appendFileSync(LOG_FILE,
      new Date().toISOString() + " " + event +
      (detail ? " " + JSON.stringify(detail) : "") + "\n");
  } catch (e) { /* log tidak boleh menjatuhkan bridge */ }
}
function maskJid(jid) {
  const user = String(jid || "").split("@")[0];
  return user.length > 4 ? "***" + user.slice(-4) : "***";
}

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
      reconnectDelay: 3000,
      stats: {
        received: 0, imported: 0, skipped: 0,
        incoming: 0, outgoing: 0, duplicates: 0,
        lastMessageAt: null, lastEventAt: null,
        lastIncomingAt: null, lastIncomingSource: null,
        lastIncomingJid: null,
        lastSkippedAt: null, lastSkipReason: null, skipReasons: {},
        historySyncs: 0, lastHistoryAt: null,
        lastHistoryOffered: 0, lastHistoryImported: 0,
        chatsSeen: 0, lastChatAt: null
      },
      contactNames: {}, // jid -> nama dari kontak/history sync
      presences: {}, // peerJid -> {status,lastSeen,updatedAt}
      presenceSubscribed: {}, // peerJid -> waktu subscribe terakhir
      lidToPn: {}, // jid @lid -> jid nomor telepon
      rawMessages: new Map(), // id+arah -> isi proto untuk retry/addon Baileys
      rawFullMessages: new Map(), // id+arah -> WAMessage utuh untuk teruskan
      // Alamat akun ini sendiri (nomor + LID). Balasan TIDAK PERNAH
      // boleh terkirim ke alamat ini kecuali chat ke diri sendiri;
      // alamat sendiri yang ikut tersimpan sebagai alias percakapan
      // orang lain adalah penyebab pesan masuk ke nomor pribadi.
      ownJids: readOwnIdentity(a.id)
    };
  }
  state[a.id].name = a.name;
  return state[a.id];
}
function noteSkip(acc, reason, detail) {
  if (!acc) return;
  if (!acc.stats.skipReasons) acc.stats.skipReasons = {};
  acc.stats.skipped++;
  acc.stats.lastSkippedAt = Date.now();
  acc.stats.lastSkipReason = reason;
  acc.stats.skipReasons[reason] = (acc.stats.skipReasons[reason] || 0) + 1;
  logDiag("skip-" + reason, Object.assign({ account: acc.id }, detail || {}));
}
ACCOUNTS.forEach(ensureState);

// ---------- Riwayat chat lokal ----------
let history = { seq: 0, messages: [], rebuildEpochs: {} };
function loadHistory() {
  try {
    const raw = fs.readFileSync(HISTORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.messages)) {
      const maxSeq = parsed.messages.reduce(
        (max, m) => Math.max(max, Number(m && m.seq) || 0), 0);
      history = {
        seq: Math.max(Number(parsed.seq) || 0, maxSeq, parsed.messages.length),
        messages: parsed.messages,
        rebuildEpochs: (parsed.rebuildEpochs && typeof parsed.rebuildEpochs === "object")
          ? parsed.rebuildEpochs : {}
      };
    }
  } catch (e) { /* belum ada riwayat */ }
}
let saveTimer = null;
let historyBatchDepth = 0;
function writeHistoryNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = HISTORY_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(history));
    fs.renameSync(tmp, HISTORY_FILE);
  } catch (e) {
    logDiag("history-save-failed", { error: String(e && e.message || e).slice(0, 160) });
  }
}
function saveHistory() {
  // Pesan live disimpan sinkron. Debounce lama bisa kehilangan pesan
  // dan membuat seq mundur bila bridge ditutup paksa saat update;
  // dashboard yang sudah memegang seq lebih besar lalu tidak pernah
  // mengambil pesan berikutnya. History sync besar tetap dibatch.
  if (historyBatchDepth > 0) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeHistoryNow, 300);
    return;
  }
  writeHistoryNow();
}
function flushHistory() { writeHistoryNow(); }

// ID stanza WhatsApp tidak cukup unik sendirian untuk dedupe global:
// ID yang sama bisa muncul lagi sebagai edit/placeholder, dari arah
// berbeda, atau (jarang) bertabrakan antarpercakapan. Simpan semua
// kandidat per ID dan hanya gabungkan yang benar-benar kompatibel.
const seenIds = new Map(); // "accountId:waMessageId" -> [pesan tersimpan]
function seenKey(accountId, id) { return accountId + ":" + String(id); }
function indexSeenMessage(msg) {
  const key = seenKey(msg.accountId, msg.waMessageId || msg.id);
  const list = seenIds.get(key) || [];
  if (!list.includes(msg)) list.push(msg);
  seenIds.set(key, list);
}
function unindexSeenMessage(msg) {
  const key = seenKey(msg.accountId, msg.waMessageId || msg.id);
  const list = (seenIds.get(key) || []).filter(m => m !== msg);
  if (list.length) seenIds.set(key, list);
  else seenIds.delete(key);
}
function messageAddressSet(msg, acc) {
  const own = j => !!(acc && j && isOwnJid(acc, j));
  return new Set([msg.jid, msg.peerJid, msg.remoteJid, ...(msg.aliases || [])]
    .map(normalizeJid)
    .filter(a => a && isPersonalJid(a) && (msg.selfChat || !own(a))));
}
function findSeenMessage(msg) {
  const candidates = seenIds.get(seenKey(msg.accountId, msg.waMessageId || msg.id)) || [];
  if (!candidates.length) return null;
  const acc = state[msg.accountId];
  const incoming = messageAddressSet(msg, acc);
  return candidates.find(existing => {
    if (!!existing.fromMe !== !!msg.fromMe) return false;
    // Chat ke diri sendiri dan chat lawan bicara adalah dua
    // percakapan berbeda walau ID/aliasnya bertabrakan. Menggabung
    // keduanya adalah akar bersama tiga gejala: pesan dia tidak
    // tampil di chat yang dibuka, chat kedua hilang tertelan, dan
    // balasan pergi ke nomor pribadi sendiri.
    if (typeof existing.selfChat === "boolean" &&
        typeof msg.selfChat === "boolean" &&
        existing.selfChat !== msg.selfChat) return false;
    const existingAddrs = messageAddressSet(existing, acc);
    const overlaps = [...incoming].some(a => existingAddrs.has(a));
    if (overlaps) return true;
    // Data lama kadang hanya menyimpan alamat sendiri. ID + arah +
    // timestamp yang sama tetap cukup untuk mengenali pesan yang sama,
    // tanpa menggabungkan tabrakan ID dari percakapan lain.
    return Math.abs((existing.timestamp || 0) - (msg.timestamp || 0)) <= 2000 &&
      (existing.text === msg.text || existing.text === PLACEHOLDER_TEXT ||
       msg.text === PLACEHOLDER_TEXT);
  }) || null;
}
function uniqueStoredId(msg) {
  const base = String(msg.waMessageId || msg.id);
  const taken = new Set(history.messages
    .filter(m => m.accountId === msg.accountId).map(m => String(m.id)));
  if (!taken.has(base)) return base;
  const seed = [msg.peerJid, msg.jid, msg.fromMe ? "out" : "in", msg.timestamp]
    .join("|");
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = ((hash * 31) + seed.charCodeAt(i)) >>> 0;
  let candidate = base + "#" + hash.toString(36);
  let n = 2;
  while (taken.has(candidate)) candidate = base + "#" + hash.toString(36) + "-" + (n++);
  return candidate;
}
function markDuplicate(msg, duplicate) {
  try {
    Object.defineProperty(msg, "_duplicate", {
      value: !!duplicate, enumerable: false, configurable: true
    });
  } catch (e) { /* penanda internal saja */ }
  return msg;
}
function recordMessage(msg) {
  msg.waMessageId = String(msg.waMessageId || msg.id);
  const existing = findSeenMessage(msg);
  const acc = state[msg.accountId];
  const peerIsOwn = j => !!(acc && j && isOwnJid(acc, j));
  if (existing) {
    let changed = false;
    // Gabungkan alias alamat (LID <-> nomor) agar guard balas-saja
    // mengenali percakapan yang sama dari alamat mana pun. Alamat akun
    // sendiri tidak ikut sebagai alias chat orang lain; alias lama
    // yang tercampur dipindah ke legacyAliases untuk pemulihan kirim.
    const rawAliases = new Set([existing.jid, ...(existing.aliases || []),
      msg.jid, ...(msg.aliases || [])].map(normalizeJid).filter(Boolean));
    const cleanAliases = [...rawAliases].filter(a =>
      msg.selfChat || existing.selfChat || !peerIsOwn(a));
    const legacyAliases = [...new Set([
      ...(existing.legacyAliases || []),
      ...[...rawAliases].filter(a => peerIsOwn(a) && !msg.selfChat)
    ].map(normalizeJid).filter(Boolean))];
    if (JSON.stringify(cleanAliases) !== JSON.stringify(existing.aliases || [])) {
      existing.aliases = cleanAliases;
      changed = true;
    }
    if (legacyAliases.length &&
        JSON.stringify(legacyAliases) !== JSON.stringify(existing.legacyAliases || [])) {
      existing.legacyAliases = legacyAliases;
      changed = true;
    }
    if (existing.jid && existing.jid.endsWith("@lid") &&
        msg.jid && msg.jid.endsWith("@s.whatsapp.net") && !peerIsOwn(msg.jid)) {
      existing.jid = msg.jid;
      changed = true;
    }
    // Alamat lawan bicara hanya boleh ditetapkan pesan MASUK, atau
    // pesan keluar bila belum ada alamat lawan yang dikenal.
    if (msg.peerJid && (!msg.fromMe || !existing.peerJid ||
        (peerIsOwn(existing.peerJid) && !peerIsOwn(msg.peerJid)))) {
      if (existing.peerJid !== msg.peerJid) {
        existing.peerJid = msg.peerJid;
        changed = true;
      }
    }
    if (existing.peerJid && !peerIsOwn(existing.peerJid)) {
      if (existing.selfChat) { existing.selfChat = false; changed = true; }
    } else if (msg.selfChat && !existing.peerJid && !existing.selfChat) {
      existing.selfChat = true;
      changed = true;
    }
    if (msg.remoteJid && existing.remoteJid !== msg.remoteJid &&
        (!msg.fromMe || !existing.remoteJid || peerIsOwn(existing.remoteJid))) {
      existing.remoteJid = msg.remoteJid;
      changed = true;
    }
    if (msg.pushName && !existing.pushName) {
      existing.pushName = msg.pushName;
      changed = true;
    }
    ["media", "quoted", "reactions", "forwarded"].forEach(field => {
      if (msg[field] !== undefined &&
          JSON.stringify(msg[field]) !== JSON.stringify(existing[field])) {
        existing[field] = msg[field];
        changed = true;
      }
    });
    if (msg.deliveryStatus &&
        deliveryRank(msg.deliveryStatus) > deliveryRank(existing.deliveryStatus)) {
      existing.deliveryStatus = msg.deliveryStatus;
      changed = true;
    }
    // Isi yang berubah pada ID yang sama (placeholder akhirnya terbaca,
    // edit pesan, atau pengiriman ulang dengan isi terbaca) harus naik
    // seq dan tampil. Dulu semua duplikat selain placeholder dibuang,
    // sehingga pesan kedua bisa hilang tanpa jejak.
    if (msg.text && existing.text !== msg.text &&
        (existing.text === PLACEHOLDER_TEXT ||
         (msg.timestamp || 0) >= (existing.timestamp || 0))) {
      existing.text = msg.text;
      if (msg.timestamp) existing.timestamp = msg.timestamp;
      changed = true;
    }
    if (!changed) return markDuplicate(existing, true);
    existing.seq = ++history.seq;
    saveHistory();
    return markDuplicate(existing, false);
  }
  msg.id = uniqueStoredId(msg);
  // Alias chat orang lain tidak boleh membawa alamat akun sendiri.
  if (!msg.selfChat) {
    const rawAliases = [msg.jid, msg.peerJid, ...(msg.aliases || [])]
      .map(normalizeJid).filter(Boolean);
    msg.legacyAliases = [...new Set(rawAliases.filter(peerIsOwn))];
    msg.aliases = [...new Set(rawAliases.filter(a => !peerIsOwn(a)))];
    if (!msg.legacyAliases.length) delete msg.legacyAliases;
  }
  msg.seq = ++history.seq;
  history.messages.push(msg);
  indexSeenMessage(msg);
  if (history.messages.length > MAX_HISTORY) {
    const dropped = history.messages.splice(0, history.messages.length - MAX_HISTORY);
    dropped.forEach(unindexSeenMessage);
  }
  saveHistory();
  return markDuplicate(msg, false);
}
loadHistory();
// Normalisasi + pemulihan riwayat lama. Data lama bisa terlanjur
// menyimpan alamat akun sendiri sebagai alias/jid percakapan orang
// lain (penyebab balasan terkirim ke nomor pribadi). Di sini alamat
// lawan bicara (peerJid) ditetapkan ulang dari alias BUKAN milik akun
// sendiri, jadi pemulihan otomatis tanpa scan QR ulang selama alamat
// lawan bicara pernah tersimpan di riwayat. Pemetaan LID dari alias
// tersimpan hanya dibangun bila kedua sisi sama-sama bukan akun
// sendiri (atau sama-sama akun sendiri): alias lama yang tercampur
// tidak boleh membuat LID lawan bicara dianggap LID sendiri.
history.messages.forEach(m => {
  const acc = state[m.accountId];
  m.jid = normalizeJid(m.jid) || m.jid;
  m.remoteJid = normalizeJid(m.remoteJid);
  m.peerJid = normalizeJid(m.peerJid);
  m.waMessageId = String(m.waMessageId || m.id || "");
  const aliases = new Set(
    [m.jid, m.remoteJid, m.peerJid, ...(m.aliases || []),
     ...(m.legacyAliases || [])]
      .map(normalizeJid).filter(Boolean));
  m.aliases = [...aliases];
  const own = j => !!(acc && j && isOwnJid(acc, j));
  const nonOwn = m.aliases.filter(a => isPersonalJid(a) && !own(a));
  if (nonOwn.length) {
    if (!m.peerJid || own(m.peerJid)) {
      m.peerJid = (m.remoteJid && !own(m.remoteJid) && isPersonalJid(m.remoteJid))
        ? m.remoteJid : nonOwn[0];
    }
    m.selfChat = false;
    if (own(m.jid)) {
      m.jid = nonOwn.find(a => a.endsWith("@s.whatsapp.net")) || m.peerJid;
    }
  } else if (m.aliases.length) {
    // Semua alamat yang dikenal adalah akun sendiri: chat ke diri
    // sendiri yang memang ditandai jelas.
    m.selfChat = true;
    if (!m.peerJid) m.peerJid = m.jid;
  }
  const lid = m.aliases.find(a => a.endsWith("@lid"));
  const pn = m.aliases.find(a => a.endsWith("@s.whatsapp.net"));
  if (lid && pn && acc && own(lid) === own(pn)) {
    acc.lidToPn[lid] = pn;
    if (m.jid === lid && !own(pn)) m.jid = pn;
  }
});
history.messages.forEach(m => {
  const acc = state[m.accountId];
  const own = j => !!(acc && j && isOwnJid(acc, j));
  if (!m.selfChat) {
    m.legacyAliases = [...new Set([
      ...(m.legacyAliases || []), ...(m.aliases || []).filter(own)
    ].map(normalizeJid).filter(Boolean))];
    m.aliases = (m.aliases || []).filter(a => !own(a));
    if (!m.legacyAliases.length) delete m.legacyAliases;
  }
  indexSeenMessage(m);
});

// ---------- Mode manual: semua mentah, tanpa saring/gabung ----------
// Usulan Noah: tampilkan dulu semuanya, lalu ia memilih manual mana
// percakapan yang benar. Setiap event pesan yang diterima bridge
// dicatat apa adanya di sini SEBELUM penyaringan/penggabungan apa
// pun, termasuk yang akhirnya dilewati, agar tidak ada yang hilang
// diam-diam. Ini PC Noah sendiri, jadi alamat/nama/cuplikan tampil.
let rawLog = loadRawLog();
function loadRawLog() {
  try {
    const parsed = JSON.parse(fs.readFileSync(RAW_FILE, "utf8"));
    if (Array.isArray(parsed)) return parsed.slice(-MAX_RAW);
  } catch (e) { /* belum ada */ }
  return [];
}
let rawSaveTimer = null;
function saveRawLog() {
  clearTimeout(rawSaveTimer);
  rawSaveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = RAW_FILE + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(rawLog.slice(-MAX_RAW)));
      fs.renameSync(tmp, RAW_FILE);
    } catch (e) { /* log mentah tidak boleh menjatuhkan bridge */ }
  }, 300);
  if (rawSaveTimer.unref) rawSaveTimer.unref();
}
function recordRaw(entry) {
  rawLog.push(entry);
  if (rawLog.length > MAX_RAW) rawLog = rawLog.slice(-MAX_RAW);
  saveRawLog();
}
// Pilihan manual per akun: percakapan yang ditandai Noah sebagai
// kontak yang benar. Persisten lokal, dipakai pesan masuk berikutnya
// dan tujuan balas. Satu pilihan per akun (tiap nomor satu orang).
let manualPeers = loadManualPeers();
function loadManualPeers() {
  try {
    const parsed = JSON.parse(fs.readFileSync(MANUAL_FILE, "utf8"));
    if (parsed && typeof parsed === "object") return parsed;
  } catch (e) { /* belum ada pilihan manual */ }
  return {};
}
function saveManualPeers() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = MANUAL_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(manualPeers, null, 2));
  fs.renameSync(tmp, MANUAL_FILE);
}
function manualPeerOf(accountId) {
  return manualPeers[accountId] || null;
}
// Apakah key pesan ini milik percakapan pilihan manual akun itu?
function matchesManual(acc, key) {
  const manual = manualPeerOf(acc.id);
  if (!manual || !key) return null;
  const addrs = [key.remoteJid, key.remoteJidAlt]
    .map(normalizeJid).filter(Boolean);
  const manualAddrs = new Set(
    [manual.remoteJid, manual.peerJid, ...(manual.aliases || [])]
      .map(normalizeJid).filter(Boolean));
  return addrs.some(a => manualAddrs.has(a)) ? manual : null;
}
// Daftar percakapan mentah TANPA penggabungan: dikelompokkan persis
// per alamat remoteJid apa adanya, LID dan nomor tampil terpisah.
function rawConversations(accountId) {
  const acc = state[accountId];
  const groups = new Map();
  rawLog.filter(e => e.accountId === accountId).forEach(e => {
    const key = e.remoteJid || "(tanpa alamat)";
    let g = groups.get(key);
    if (!g) {
      g = {
        remoteJid: e.remoteJid, remoteJidAlt: e.remoteJidAlt || null,
        participant: e.participant || null,
        participantAlt: e.participantAlt || null,
        name: null, incoming: 0, outgoing: 0, skipped: 0,
        lastText: "", lastAt: null, lastSource: null,
        isOwn: !!(acc && e.remoteJid && isOwnJid(acc, e.remoteJid)),
        aliases: [...new Set([e.remoteJid, e.remoteJidAlt,
          e.participant, e.participantAlt].map(normalizeJid).filter(Boolean))]
      };
      groups.set(key, g);
    }
    if (e.fromMe) g.outgoing++; else g.incoming++;
    if (e.decision && e.decision.startsWith("skip")) g.skipped++;
    if (e.pushName && !e.fromMe) g.name = e.pushName;
    if (!g.remoteJidAlt && e.remoteJidAlt) g.remoteJidAlt = e.remoteJidAlt;
    e.aliases && e.aliases.forEach(a => {
      if (!g.aliases.includes(a)) g.aliases.push(a);
    });
    if (!g.lastAt || (e.timestamp || 0) >= g.lastAt) {
      g.lastAt = e.timestamp || null;
      g.lastText = e.text || "";
      g.lastSource = e.source || null;
      g.lastFromMe = !!e.fromMe;
    }
  });
  const manual = manualPeerOf(accountId);
  return [...groups.values()]
    .map(g => Object.assign(g, {
      chosen: !!(manual && normalizeJid(manual.remoteJid) === normalizeJid(g.remoteJid))
    }))
    .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
}
// Tetapkan pilihan manual lalu impor pesan mentah percakapan itu ke
// riwayat normal, agar chat yang dipilih langsung tampil utuh walau
// sebelumnya tersaring/tergabung salah.
function setManualPeer(accountId, body) {
  const acc = state[accountId];
  if (!acc) return null;
  refreshOwnIdentity(acc);
  const remoteJid = normalizeJid(body && body.remoteJid);
  if (!remoteJid) return null;
  const aliases = [...new Set([remoteJid, body.remoteJidAlt,
    ...(Array.isArray(body.aliases) ? body.aliases : [])]
    .map(normalizeJid).filter(a => a && isPersonalJid(a)))];
  const nonOwn = aliases.filter(a => !isOwnJid(acc, a));
  const peerJid = normalizeJid(body.peerJid) ||
    (nonOwn.includes(remoteJid) ? remoteJid : nonOwn[0]) || remoteJid;
  const manual = {
    remoteJid,
    peerJid,
    aliases,
    name: String(body.name || "").trim().slice(0, 60) || null,
    selfChat: isOwnJid(acc, peerJid),
    chosenAt: Date.now()
  };
  manualPeers[accountId] = manual;
  saveManualPeers();
  let imported = 0;
  rawLog.filter(e => e.accountId === accountId &&
      normalizeJid(e.remoteJid) === remoteJid && e.text).forEach(e => {
    const recorded = recordMessage({
      id: String(e.id || (accountId + "-raw-" + e.timestamp)),
      accountId, accountName: acc.name,
      jid: manual.peerJid, peerJid: manual.peerJid,
      remoteJid: manual.remoteJid, selfChat: manual.selfChat,
      aliases: manual.aliases, fromMe: !!e.fromMe, text: e.text,
      timestamp: e.timestamp || Date.now(),
      pushName: e.fromMe ? null : (e.pushName || manual.name),
      deliveryStatus: null, source: "manual-import"
    });
    if (recorded && !recorded._duplicate) imported++;
  });
  logDiag("manual-peer-set", {
    account: accountId, peer: maskJid(peerJid), imported,
    selfChat: manual.selfChat
  });
  return { manual, imported };
}
function clearManualPeer(accountId) {
  delete manualPeers[accountId];
  saveManualPeers();
  logDiag("manual-peer-clear", { account: accountId });
}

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

// Bongkar bungkus pesan WhatsApp (disappearing, view-once, dokumen
// ber-caption, pesan dari perangkat sendiri, edit pesan, dsb.) sampai
// ke isi sebenarnya. Tanpa ini banyak pesan umum terbaca kosong lalu
// dibuang diam-diam dan tidak pernah tampil di Inbox.
function unwrapMessage(message) {
  let m = message;
  // Normalizer resmi Baileys mengenal wrapper masa depan yang tidak
  // ada di daftar manual lama (associatedChildMessage, audioSticker,
  // groupStatus, pollCreationOptionImage, editedMessage, dll.).
  try {
    if (baileys && typeof baileys.normalizeMessageContent === "function") {
      m = baileys.normalizeMessageContent(m) || m;
    }
    if (baileys && typeof baileys.extractMessageContent === "function") {
      m = baileys.extractMessageContent(m) || m;
    }
  } catch (e) { /* lanjut dengan pembongkaran manual */ }
  for (let depth = 0; m && depth < 8; depth++) {
    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message ||
      m.deviceSentMessage?.message ||
      m.protocolMessage?.editedMessage ||
      m.editedMessage?.message ||
      m.associatedChildMessage?.message ||
      m.pollCreationOptionImageMessage?.message ||
      m.groupStatusMessage?.message ||
      m.groupStatusMessageV2?.message ||
      m.audioStickerMessage?.message ||
      m.futureProofMessage?.message ||
      null;
    if (!inner) break;
    m = inner;
    try {
      if (baileys && typeof baileys.normalizeMessageContent === "function") {
        m = baileys.normalizeMessageContent(m) || m;
      }
    } catch (e) { /* abaikan */ }
  }
  return m || {};
}

function firstText(values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}
function extractText(message) {
  if (!message) return "";
  const m = unwrapMessage(message);
  const protocol = m.protocolMessage || {};
  const protocolTypes = baileys?.proto?.Message?.ProtocolMessage?.Type || {};
  if (protocol.type === protocolTypes.REVOKE) return "[Pesan dihapus]";
  if (protocol.type === protocolTypes.MESSAGE_EDIT && protocol.editedMessage) {
    return extractText(protocol.editedMessage);
  }
  const interactive = m.interactiveMessage || {};
  const template = m.templateMessage?.hydratedTemplate ||
    m.templateMessage?.hydratedFourRowTemplate || {};
  const buttons = m.buttonsMessage || {};
  return firstText([
    m.conversation,
    m.extendedTextMessage?.text,
    m.imageMessage?.caption,
    m.videoMessage?.caption,
    m.documentMessage?.caption,
    m.buttonsResponseMessage?.selectedDisplayText,
    m.templateButtonReplyMessage?.selectedDisplayText,
    m.listResponseMessage?.title,
    m.listResponseMessage?.description,
    m.listResponseMessage?.singleSelectReply?.selectedRowId,
    m.interactiveResponseMessage?.body?.text,
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson,
    interactive.body?.text,
    interactive.header?.title,
    interactive.header?.subtitle,
    template.hydratedContentText,
    template.hydratedTitleText,
    buttons.contentText,
    buttons.headerText,
    m.listMessage?.title,
    m.listMessage?.description,
    m.pollCreationMessage?.name && "[Polling] " + m.pollCreationMessage.name,
    m.pollCreationMessageV2?.name && "[Polling] " + m.pollCreationMessageV2.name,
    m.pollCreationMessageV3?.name && "[Polling] " + m.pollCreationMessageV3.name,
    m.reactionMessage?.text && "[Reaksi] " + m.reactionMessage.text,
    m.eventMessage?.name && "[Acara] " + m.eventMessage.name,
    m.orderMessage?.orderTitle && "[Pesanan] " + m.orderMessage.orderTitle,
    m.productMessage?.product?.title && "[Produk] " + m.productMessage.product.title,
    m.groupInviteMessage?.groupName && "[Undangan grup] " + m.groupInviteMessage.groupName,
    m.imageMessage && "[Foto]",
    m.videoMessage && "[Video]",
    m.audioMessage && "[Pesan suara]",
    m.ptvMessage && "[Video]",
    m.documentMessage && "[Dokumen]",
    m.stickerMessage && "[Stiker]",
    (m.locationMessage || m.liveLocationMessage) && "[Lokasi]",
    (m.contactMessage || m.contactsArrayMessage) && "[Kontak]",
    m.callLogMessage && "[Panggilan]",
    m.albumMessage && "[Album foto/video]"
  ]);
}

// ---------- Media, kutipan, reaksi (tahap 1-2) ----------
const MEDIA_KINDS = [
  ["imageMessage", "image", "[Foto]"],
  ["videoMessage", "video", "[Video]"],
  ["audioMessage", "audio", "[Pesan suara]"],
  ["documentMessage", "document", "[Dokumen]"],
  ["stickerMessage", "sticker", "[Stiker]"]
];
function mediaInfoOf(message) {
  const viewOnce = !!(message && (message.viewOnceMessage ||
    message.viewOnceMessageV2 || message.viewOnceMessageV2Extension));
  const m = unwrapMessage(message);
  for (const [key, kind, label] of MEDIA_KINDS) {
    const node = m && m[key];
    if (!node) continue;
    const mime = String(node.mimetype || node.mimeType || "").slice(0, 120) ||
      (kind === "image" ? "image/jpeg" : kind === "video" ? "video/mp4" :
       kind === "audio" ? "audio/ogg" : "application/octet-stream");
    const size = Number(node.fileLength && node.fileLength.toNumber
      ? node.fileLength.toNumber() : node.fileLength) || null;
    return {
      kind, label, mime,
      fileName: String(node.fileName || "").slice(0, 180) || null,
      caption: String(node.caption || "").slice(0, 2000) || null,
      size,
      seconds: Number(node.seconds) || null,
      ptt: kind === "audio" ? !!node.ptt : undefined,
      status: viewOnce ? "view-once" : "pending",
      error: viewOnce ? "Media sekali lihat: buka di WhatsApp HP." : undefined
    };
  }
  return null;
}
function contextInfoOf(message) {
  const m = unwrapMessage(message);
  if (!m || typeof m !== "object") return null;
  for (const value of Object.values(m)) {
    if (value && typeof value === "object" && value.contextInfo) {
      return value.contextInfo;
    }
  }
  return null;
}
function quotedInfoOf(acc, message) {
  const ctx = contextInfoOf(message);
  if (!ctx || !ctx.quotedMessage) return null;
  const media = mediaInfoOf(ctx.quotedMessage);
  const text = extractText(ctx.quotedMessage) || (media && media.label) || "[Pesan]";
  const participant = normalizeJid(ctx.participant);
  return {
    waId: ctx.stanzaId ? String(ctx.stanzaId) : null,
    fromMe: !!(participant && acc && isOwnJid(acc, participant)),
    text: String(text).slice(0, 500),
    mediaKind: media ? media.kind : null
  };
}
function reactionInfoOf(message) {
  const m = unwrapMessage(message);
  const r = m && m.reactionMessage;
  if (!r || !r.key || !r.key.id) return null;
  return {
    targetId: String(r.key.id),
    targetFromMe: !!r.key.fromMe,
    emoji: String(r.text || "").slice(0, 16)
  };
}
function safeMediaExt(mime, fileName) {
  const fromName = String(fileName || "").match(/\.([A-Za-z0-9]{1,10})$/);
  if (fromName) return "." + fromName[1].toLowerCase();
  const map = {
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
    "image/gif": ".gif", "video/mp4": ".mp4", "video/webm": ".webm",
    "audio/ogg": ".ogg", "audio/mpeg": ".mp3", "audio/mp4": ".m4a",
    "audio/webm": ".webm", "audio/wav": ".wav", "application/pdf": ".pdf"
  };
  return map[String(mime || "").split(";")[0].trim().toLowerCase()] || ".bin";
}
function mediaFileName(accountId, waId, mime, fileName) {
  const crypto = require("crypto");
  const hash = crypto.createHash("sha256")
    .update(String(accountId) + ":" + String(waId)).digest("hex").slice(0, 24);
  return hash + safeMediaExt(mime, fileName);
}
function publicMedia(media) {
  if (!media) return null;
  const out = Object.assign({}, media);
  if (out.file) out.url = "/__chatgenz/media/" + encodeURIComponent(out.file);
  return out;
}
// Antrean unduh media: maksimal 2 bersamaan agar history sync besar
// tidak membanjiri koneksi. File hanya di data/wa-media (gitignore);
// server.py yang menyajikannya dan hanya untuk loopback/sesi PIN.
const mediaQueue = [];
let mediaActive = 0;
function queueMediaDownload(acc, msg, recorded) {
  if (!acc || !msg || !recorded || !recorded.media) return;
  if (recorded.media.status === "ready" && recorded.media.file) return;
  if (recorded.media.size && recorded.media.size > MAX_MEDIA_BYTES) {
    recorded.media = Object.assign({}, recorded.media, {
      status: "too-large",
      error: "Media lebih dari 16 MB, buka di WhatsApp HP."
    });
    recorded.seq = ++history.seq;
    saveHistory();
    return;
  }
  if (mediaQueue.length > 50) {
    recorded.media = Object.assign({}, recorded.media, {
      status: "failed", error: "Antrean unduh media penuh; buka di WhatsApp HP."
    });
    recorded.seq = ++history.seq;
    saveHistory();
    return;
  }
  mediaQueue.push({ acc, msg, recorded });
  pumpMediaQueue();
}
function pumpMediaQueue() {
  while (mediaActive < 2 && mediaQueue.length) {
    const job = mediaQueue.shift();
    mediaActive++;
    downloadMediaJob(job).catch(() => {}).finally(() => {
      mediaActive--;
      pumpMediaQueue();
    });
  }
}
async function downloadMediaJob({ acc, msg, recorded }) {
  try {
    if (!baileys || typeof baileys.downloadMediaMessage !== "function") {
      throw new Error("Baileys belum siap");
    }
    const buffer = await baileys.downloadMediaMessage(msg, "buffer", {
      logger: silentLogger
    }, acc.sock && acc.sock.updateMediaMessage ? {
      logger: silentLogger,
      reuploadRequest: m => acc.sock.updateMediaMessage(m)
    } : undefined);
    if (!buffer || !buffer.length) throw new Error("Media kosong");
    if (buffer.length > MAX_MEDIA_BYTES) {
      recorded.media = Object.assign({}, recorded.media, {
        status: "too-large", size: buffer.length,
        error: "Media lebih dari 16 MB, buka di WhatsApp HP."
      });
    } else {
      fs.mkdirSync(MEDIA_DIR, { recursive: true });
      const file = mediaFileName(acc.id, recorded.waMessageId || recorded.id,
        recorded.media.mime, recorded.media.fileName);
      const tmp = path.join(MEDIA_DIR, file + ".tmp");
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, path.join(MEDIA_DIR, file));
      recorded.media = Object.assign({}, recorded.media, {
        status: "ready", file, size: buffer.length,
        url: "/__chatgenz/media/" + encodeURIComponent(file)
      });
    }
  } catch (e) {
    recorded.media = Object.assign({}, recorded.media, {
      status: "failed",
      error: "Media belum bisa diunduh dari WhatsApp."
    });
    logDiag("media-download-failed", {
      account: acc.id, error: String(e && e.message || e).slice(0, 160)
    });
  }
  recorded.seq = ++history.seq;
  saveHistory();
}
function applyReaction(acc, peer, msg, reaction, source) {
  const candidates = seenIds.get(seenKey(acc.id, reaction.targetId)) || [];
  const target = candidates.find(m => !!m.fromMe === !!reaction.targetFromMe) ||
    candidates[0];
  if (!target) return null;
  const fromMe = !!msg.key.fromMe;
  const list = Array.isArray(target.reactions) ? target.reactions.slice() : [];
  const kept = list.filter(r => !!r.fromMe !== fromMe);
  if (reaction.emoji) {
    kept.push({ emoji: reaction.emoji, fromMe, at: timestampMs(msg.messageTimestamp) });
  }
  target.reactions = kept;
  target.seq = ++history.seq;
  saveHistory();
  logDiag("reaction", { account: acc.id, source, fromMe, hasEmoji: !!reaction.emoji });
  return markDuplicate(target, false);
}

// Pesan personal yang isinya belum/tidak bisa diekstrak tetap harus
// tampil sebagai placeholder, bukan hilang. Hanya pesan protokol
// murni antarperangkat yang memang bukan chat yang dilewati.
function placeholderOrSkipReason(msg) {
  const raw = msg && msg.message;
  const m = unwrapMessage(raw);
  const keys = raw && typeof raw === "object" ? Object.keys(raw) : [];
  const innerKeys = m && typeof m === "object" ? Object.keys(m) : [];
  const allKeys = [...new Set([...keys, ...innerKeys])];
  const protocol = m.protocolMessage || raw?.protocolMessage || {};
  const types = baileys?.proto?.Message?.ProtocolMessage?.Type || {};
  const selfOnlyProtocol = [
    types.HISTORY_SYNC_NOTIFICATION,
    types.APP_STATE_SYNC_KEY_SHARE,
    types.LID_MIGRATION_MAPPING_SYNC,
    types.PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE
  ].filter(v => v !== undefined);
  if (selfOnlyProtocol.includes(protocol.type)) return { skip: "protocol-internal" };
  const meaningful = allKeys.filter(k => ![
    "messageContextInfo", "senderKeyDistributionMessage"
  ].includes(k));
  if (!meaningful.length) {
    // Kunci distribusi murni bukan pesan chat. Bila ada stub, ini
    // placeholder dekripsi dan tetap ditampilkan.
    return msg && msg.messageStubType !== undefined && msg.messageStubType !== null
      ? { text: PLACEHOLDER_TEXT }
      : { skip: "protocol-only" };
  }
  if (meaningful.every(k => k === "protocolMessage")) {
    return { skip: "protocol-only" };
  }
  return { text: PLACEHOLDER_TEXT };
}

// Normalisasi satu alamat JID: buang suffix perangkat (:12), samakan
// domain lama @c.us ke @s.whatsapp.net. Tanpa ini alamat yang sama
// terbaca berbeda antara penyimpanan, dashboard, dan endpoint send.
function normalizeJid(jid) {
  if (!jid) return null;
  const value = String(jid).trim();
  const at = value.lastIndexOf("@");
  if (at < 1) return value || null;
  const user = value.slice(0, at).split(":")[0];
  let domain = value.slice(at + 1).toLowerCase();
  if (domain === "c.us") domain = "s.whatsapp.net";
  return user + "@" + domain;
}

// ---------- Identitas akun sendiri & alamat lawan bicara ----------
// Alamat akun sendiri dibaca dari sesi tersimpan (creds.json: me.id
// nomor, me.lid alamat tersembunyi) dan diperbarui saat terhubung
// (sock.user). Tanpa ini bridge tidak bisa membedakan alamat lawan
// bicara dari alamat sendiri, dan balasan bisa terkirim ke nomor
// pribadi Noah sendiri.
function readOwnIdentity(accountId) {
  const ids = [];
  try {
    const creds = JSON.parse(fs.readFileSync(
      path.join(AUTH_ROOT, accountId, "creds.json"), "utf8"));
    const me = (creds && creds.me) || {};
    [me.id, me.lid].forEach(v => {
      const n = normalizeJid(v);
      if (n && isPersonalJid(n) && !ids.includes(n)) ids.push(n);
    });
  } catch (e) { /* belum ada sesi tersimpan */ }
  return ids;
}
// Identitas sendiri bisa baru muncul setelah pairing (creds.me
// ditulis saat scan QR) atau LID sendiri baru dikenal saat socket
// terbuka. Baca ulang sebelum memproses pesan/kirim agar history
// sync awal tidak salah mengira alamat sendiri sebagai lawan bicara.
function refreshOwnIdentity(acc) {
  if (!acc) return;
  rememberOwnIdentity(acc, readOwnIdentity(acc.id));
  if (acc.sock && acc.sock.user) {
    rememberOwnIdentity(acc, [acc.sock.user.id, acc.sock.user.lid]);
  }
}
function rememberOwnIdentity(acc, values) {
  if (!acc) return;
  if (!Array.isArray(acc.ownJids)) acc.ownJids = [];
  (values || []).forEach(v => {
    const n = normalizeJid(v);
    if (n && isPersonalJid(n) && !acc.ownJids.includes(n)) acc.ownJids.push(n);
  });
  const pn = acc.ownJids.find(j => j.endsWith("@s.whatsapp.net"));
  if (pn && !acc.phone) acc.phone = "+" + pn.split("@")[0];
}
// Apakah alamat ini milik akun pengirim sendiri? Dicek langsung,
// lewat pemetaan LID<->nomor, dan lewat nomor telepon akun.
function isOwnJid(acc, jid) {
  const n = normalizeJid(jid);
  if (!acc || !n) return false;
  const own = acc.ownJids || [];
  if (own.includes(n)) return true;
  const mapped = acc.lidToPn && acc.lidToPn[n] ? normalizeJid(acc.lidToPn[n]) : null;
  if (mapped && own.includes(mapped)) return true;
  if (acc.phone && n.endsWith("@s.whatsapp.net") &&
      n.split("@")[0] === String(acc.phone).replace(/\D/g, "")) return true;
  return false;
}
// Pelajari pemetaan LID<->nomor dari pasangan yang diberikan WhatsApp
// (remoteJid/remoteJidAlt, participant/participantAlt, kontak,
// lidPnMappings). Bila satu sisi terbukti akun sendiri, sisi lain
// adalah alamat sendiri juga (mis. LID sendiri) dan dicatat begitu.
function learnLidPn(acc, lidRaw, pnRaw) {
  if (!acc) return false;
  let lid = normalizeJid(lidRaw);
  let pn = normalizeJid(pnRaw);
  if (pn && !pn.includes("@")) pn = pn + "@s.whatsapp.net";
  if (lid && !lid.includes("@")) lid = lid + "@lid";
  if (!lid || !lid.endsWith("@lid") || !pn || !pn.endsWith("@s.whatsapp.net")) return false;
  acc.lidToPn[lid] = pn;
  if (isOwnJid(acc, pn)) rememberOwnIdentity(acc, [lid]);
  if (isOwnJid(acc, lid)) rememberOwnIdentity(acc, [pn]);
  return true;
}
function learnKeyPairs(acc, key) {
  if (!acc || !key) return;
  [[key.remoteJid, key.remoteJidAlt], [key.participant, key.participantAlt]]
    .forEach(([a, b]) => {
      const na = normalizeJid(a), nb = normalizeJid(b);
      if (!na || !nb) return;
      if (na.endsWith("@lid") && nb.endsWith("@s.whatsapp.net")) learnLidPn(acc, na, nb);
      if (nb.endsWith("@lid") && na.endsWith("@s.whatsapp.net")) learnLidPn(acc, nb, na);
    });
}
// Alamat lawan bicara dari satu key pesan. Di chat personal,
// percakapan ditentukan remoteJid/remoteJidAlt SAJA. participant
// TIDAK boleh jadi kandidat lawan bicara: pada pesan keluar dari HP
// participant adalah alamat akun sendiri (sering @lid yang belum
// dikenal sebagai milik sendiri), dan memasukkannya sebagai alias
// membuat chat lawan bicara tercampur chat diri sendiri — pesan dia
// lalu masuk percakapan lain, chat kedua tertelan gabungan, dan
// balasan bisa pergi ke nomor pribadi. participant hanya dipakai
// mempelajari pasangan LID<->nomor, dan sebagai cadangan bila
// remoteJid tidak personal sama sekali.
// peerJid = alamat pengalamatan percakapan (remoteJid lawan bicara,
// bisa @lid); canonical = JID nomor bila dikenal, untuk nama/identitas.
function peerAddress(acc, key) {
  if (!key) return null;
  learnKeyPairs(acc, key);
  let raw = [key.remoteJid, key.remoteJidAlt]
    .map(normalizeJid).filter(j => j && isPersonalJid(j));
  if (!raw.length) {
    raw = [key.participant, key.participantAlt]
      .map(normalizeJid).filter(j => j && isPersonalJid(j));
  }
  const candidates = [...new Set(raw)];
  if (!candidates.length) return null;
  const nonOwn = candidates.filter(j => !isOwnJid(acc, j));
  const aliases = new Set(candidates);
  nonOwn.forEach(j => {
    if (j.endsWith("@lid") && acc && acc.lidToPn[j]) aliases.add(normalizeJid(acc.lidToPn[j]));
    if (j.endsWith("@s.whatsapp.net") && acc) {
      Object.keys(acc.lidToPn).forEach(lid => {
        if (normalizeJid(acc.lidToPn[lid]) === j) aliases.add(normalizeJid(lid));
      });
    }
  });
  if (!nonOwn.length) {
    const pn = candidates.find(j => j.endsWith("@s.whatsapp.net"));
    return {
      peerJid: candidates[0], canonical: pn || candidates[0],
      addressingJid: candidates[0], aliases: [...aliases], selfChat: true
    };
  }
  const peerJid = nonOwn[0];
  const pn = nonOwn.find(j => j.endsWith("@s.whatsapp.net")) ||
    (peerJid.endsWith("@lid") && acc && acc.lidToPn[peerJid]
      ? normalizeJid(acc.lidToPn[peerJid]) : null);
  return {
    peerJid, canonical: pn || peerJid, addressingJid: peerJid,
    // Alamat sendiri bukan alias lawan bicara. Menyimpannya membuat
    // pesan berikutnya bisa tergabung ke chat sendiri / chat lain.
    aliases: [...aliases].filter(a => a && !isOwnJid(acc, a)),
    selfChat: false
  };
}
// JID kanonis percakapan personal: nomor lawan bicara bila dikenal,
// selain itu alamat lawan bicara apa adanya (@lid). Tidak pernah
// mengembalikan alamat akun sendiri untuk percakapan orang lain.
function canonicalJid(acc, key) {
  if (!key) return null;
  const peer = peerAddress(acc, key);
  if (peer) return peer.canonical;
  return normalizeJid(key.remoteJid);
}
// Semua alamat yang merujuk percakapan yang sama (LID + nomor).
function jidAliases(acc, key, jid) {
  const set = new Set();
  const peer = key ? peerAddress(acc, key) : null;
  if (peer) peer.aliases.forEach(a => set.add(a));
  // participant sengaja tidak ikut: di DM itu alamat pengirim
  // perangkat sendiri pada pesan keluar, bukan lawan bicara.
  [key && key.remoteJid, key && key.remoteJidAlt, jid].forEach(v => {
    const n = normalizeJid(v);
    if (n) set.add(n);
  });
  [...set].forEach(v => {
    if (v.endsWith("@lid") && acc && acc.lidToPn[v]) set.add(normalizeJid(acc.lidToPn[v]));
    if (v.endsWith("@s.whatsapp.net") && acc) {
      Object.keys(acc.lidToPn).forEach(lid => {
        if (normalizeJid(acc.lidToPn[lid]) === v) set.add(normalizeJid(lid));
      });
    }
  });
  return [...set].filter(a => a && (!peer || peer.selfChat || !isOwnJid(acc, a)));
}
// Cari percakapan tersimpan milik akun ini dari alamat mana pun
// (LID, nomor, @c.us, suffix perangkat). Percakapan yang tampil di
// Inbox — termasuk dari history sync dan pesan sendiri dari HP —
// harus bisa dibalas; tujuan yang sama sekali tidak dikenal ditolak.
// Alamat akun sendiri ikut dicocokkan HANYA untuk pemulihan data
// lama yang alamatnya terlanjur salah; tujuan kirimnya tetap alamat
// lawan bicara (lihat chooseSendJid), bukan alamat sendiri itu.
function resolveKnownConversation(acc, rawJid) {
  const target = normalizeJid(rawJid);
  if (!target) return null;
  const candidates = new Set(jidAliases(acc, { remoteJid: target }, canonicalJid(acc, { remoteJid: target })));
  candidates.add(target);
  const matched = history.messages.filter(m => m.accountId === acc.id &&
    [m.jid, m.peerJid, ...(m.aliases || []), ...(m.legacyAliases || [])].map(normalizeJid)
      .some(a => a && candidates.has(a)));
  if (!matched.length) return null;
  const all = new Set(candidates);
  matched.forEach(m => [m.jid, m.peerJid, ...(m.aliases || []), ...(m.legacyAliases || [])].forEach(a => {
    const n = normalizeJid(a);
    if (n) all.add(n);
  }));
  const peerPn = [...all].find(a => a.endsWith("@s.whatsapp.net") && !isOwnJid(acc, a));
  return {
    jid: peerPn || normalizeJid(matched[matched.length - 1].peerJid) ||
      normalizeJid(matched[matched.length - 1].jid) || target,
    aliases: [...all],
    matched
  };
}
// Status pengiriman jujur dari WhatsApp (WAMessageStatus):
// 0 ERROR, 1 PENDING, 2 SERVER_ACK, 3 DELIVERY_ACK, 4 READ, 5 PLAYED.
// Centang di dashboard hanya boleh naik mengikuti status ini.
const DELIVERY_RANK = { failed: 0, pending: 1, sent: 2, delivered: 3, read: 4 };
function deliveryRank(status) {
  return DELIVERY_RANK[status] || 0;
}
function deliveryStatusOf(waStatus) {
  switch (Number(waStatus)) {
    case 0: return "failed";
    case 1: return "pending";
    case 2: return "sent";
    case 3: return "delivered";
    case 4: case 5: return "read";
    default: return null;
  }
}
// Nomor telepon JID yang masuk akal: 7-15 digit, tidak diawali 0.
// Alamat @lid yang digitnya panjang bukan nomor telepon; bila alias
// "nomor" tidak masuk akal, jangan kirim ke tebakan itu.
function plausiblePnJid(jid) {
  if (!jid || !jid.endsWith("@s.whatsapp.net")) return false;
  const user = jid.split("@")[0];
  return /^[1-9]\d{6,14}$/.test(user);
}
// Tujuan kirim yang benar: alamat lawan bicara yang ditetapkan pesan
// MASUK terakhir (peerJid), bukan remoteJid pesan keluar terakhir.
// Alamat akun pengirim sendiri TIDAK PERNAH dipilih, kecuali
// percakapan ini memang chat ke diri sendiri (selfChat). Bila tidak
// ada alamat lawan bicara yang dikenal, kembalikan null dan pengirim
// menolak dengan error jelas — lebih baik gagal terlihat daripada
// pesan masuk ke nomor pribadi sendiri.
function chooseSendJid(acc, known, matched, opts) {
  const list = matched || (known && known.matched) || [];
  const sorted = list.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0));
  // Hanya dashboard yang secara eksplisit membuka chat ke diri
  // sendiri yang boleh mengirim ke alamat sendiri. Percakapan
  // tersimpan yang semuanya selfChat tetapi ditampilkan sebagai
  // kontak orang lain (mis. bernama Nezuko) TIDAK boleh diam-diam
  // dikirimi ke nomor pribadi — itu persis gejala yang dilaporkan.
  const selfConversation = !!(opts && opts.selfChat);
  const usable = j => {
    const n = normalizeJid(j);
    if (!n || !isPersonalJid(n)) return null;
    if (!(n.endsWith("@lid") || plausiblePnJid(n))) return null;
    if (!selfConversation && acc && isOwnJid(acc, n)) return null;
    return n;
  };
  const lastIncoming = sorted.find(m => !m.fromMe);
  const candidates = [
    lastIncoming && lastIncoming.peerJid,
    lastIncoming && lastIncoming.remoteJid,
    ...sorted.filter(m => !m.fromMe).map(m => m.peerJid),
    sorted[0] && sorted[0].peerJid,
    ...sorted.map(m => m.peerJid),
    ...sorted.filter(m => !m.fromMe).map(m => m.remoteJid),
    ...((known && known.aliases) || []),
    known && known.jid
  ];
  for (const c of candidates) {
    const n = usable(c);
    if (n) return n;
  }
  return null;
}
// Kelompok lawan bicara berbeda di antara pesan yang cocok. Dipakai
// saat dashboard lama mengirim alamat akun sendiri: bila alias
// sendiri tercampur di banyak percakapan, tujuan tidak boleh ditebak.
function distinctPeerGroups(acc, matched) {
  const groups = new Set();
  (matched || []).forEach(m => {
    if (m.selfChat) return;
    const addrs = [m.peerJid, m.jid, ...(m.aliases || [])]
      .map(normalizeJid).filter(a => a && isPersonalJid(a) && !isOwnJid(acc, a));
    if (!addrs.length) return;
    const pn = addrs.find(a => a.endsWith("@s.whatsapp.net"));
    groups.add(pn || addrs[0]);
  });
  return groups;
}
function socketReady(acc) {
  if (!acc || !acc.sock || acc.status !== "terhubung") return false;
  const ws = acc.sock.ws;
  // readyState 1 = OPEN. Socket yang sedang reconnect tidak boleh
  // mengaku terkirim; Baileys bisa mengantre diam-diam lalu hilang.
  if (ws && typeof ws.readyState === "number" && ws.readyState !== 1) return false;
  return true;
}
async function waitForReady(acc, timeoutMs) {
  const deadline = Date.now() + (timeoutMs ?? SEND_READY_WAIT_MS);
  while (!socketReady(acc)) {
    if (acc.manualStop || acc.status === "belum-login" || acc.status === "menunggu-qr") return false;
    if (Date.now() >= deadline) return false;
    await new Promise(r => setTimeout(r, 400));
  }
  return true;
}
class SendError extends Error {
  constructor(message, httpCode, code) {
    super(message);
    this.httpCode = httpCode;
    this.code = code;
  }
}

function findStoredMessage(acc, messageId) {
  if (!acc || !messageId) return null;
  const list = seenIds.get(seenKey(acc.id, messageId)) || [];
  return list[0] || history.messages.find(m =>
    m.accountId === acc.id && (m.id === String(messageId) ||
      m.waMessageId === String(messageId))) || null;
}
function quotedObject(acc, destJid, quotedId) {
  const target = findStoredMessage(acc, quotedId);
  if (!target) return null;
  const mediaLabel = target.media && target.media.label;
  return {
    key: {
      remoteJid: destJid,
      fromMe: !!target.fromMe,
      id: String(target.waMessageId || target.id)
    },
    message: { conversation: String(target.text || mediaLabel || "[Pesan]").slice(0, 2000) }
  };
}
function decodeMediaUpload(media) {
  if (!media || typeof media !== "object") return null;
  const kind = ["image", "video", "audio", "document"].includes(media.kind)
    ? media.kind : null;
  if (!kind) throw new SendError("Jenis media tidak dikenal.", 400, "bad-media");
  const b64 = String(media.dataBase64 || "").replace(/^data:[^,]+,/, "");
  if (!b64) throw new SendError("File media kosong.", 400, "bad-media");
  const buffer = Buffer.from(b64, "base64");
  if (!buffer.length) throw new SendError("File media kosong.", 400, "bad-media");
  if (buffer.length > MAX_MEDIA_BYTES) {
    throw new SendError("File lebih dari batas 16 MB.", 413, "media-too-large");
  }
  return {
    kind, buffer,
    mime: String(media.mime || "application/octet-stream").slice(0, 120),
    fileName: String(media.fileName || "file").replace(/[\\/:*?"<>|]/g, "_").slice(0, 180),
    caption: String(media.caption || "").slice(0, 2000),
    seconds: Number(media.seconds) || undefined,
    ptt: !!media.ptt
  };
}
function contentFromSpec(spec) {
  if (spec && spec.forwardRaw) return { forward: spec.forwardRaw, force: true };
  if (spec && spec.mediaUpload) {
    const up = spec.mediaUpload;
    if (up.kind === "image") return { image: up.buffer, caption: up.caption || undefined, mimetype: up.mime };
    if (up.kind === "video") return { video: up.buffer, caption: up.caption || undefined, mimetype: up.mime };
    if (up.kind === "audio") return { audio: up.buffer, mimetype: up.mime, ptt: up.ptt, seconds: up.seconds };
    return { document: up.buffer, mimetype: up.mime, fileName: up.fileName, caption: up.caption || undefined };
  }
  return { text: String((spec && spec.text) || "") };
}
function specText(spec) {
  if (spec && spec.mediaUpload) {
    const labels = { image: "[Foto]", video: "[Video]", audio: "[Pesan suara]", document: "[Dokumen]" };
    return spec.mediaUpload.caption || labels[spec.mediaUpload.kind] || "[Media]";
  }
  if (spec && spec.forwardText) return spec.forwardText;
  return String((spec && spec.text) || "");
}
// Satu-satunya jalur kirim. Mengembalikan pesan tersimpan berstatus
// "sent" hanya bila Baileys mengembalikan message id; semua kegagalan
// dilempar sebagai SendError agar bubble tampil ⚠, bukan centang.
async function sendWaMessage(acc, rawJid, text, opts) {
  return sendWaContent(acc, rawJid, { text }, opts);
}
async function sendWaContent(acc, rawJid, spec, opts) {
  const text = specText(spec);
  refreshOwnIdentity(acc);
  // Pulihkan pemetaan LID<->nomor dari store Baileys bila ada.
  try {
    const store = acc.sock && acc.sock.signalRepository &&
      acc.sock.signalRepository.lidMapping;
    const target = normalizeJid(rawJid);
    if (store && target && target.endsWith("@lid") && store.getPNForLID) {
      const pn = await store.getPNForLID(target);
      if (pn) learnLidPn(acc, target, pn);
    } else if (store && target && target.endsWith("@s.whatsapp.net") && store.getLIDForPN) {
      const lid = await store.getLIDForPN(target);
      if (lid) learnLidPn(acc, lid, target);
    }
  } catch (e) { /* pemetaan tambahan saja, guard tetap jalan */ }

  // Hanya membalas percakapan yang sudah tersimpan untuk akun ini
  // (masuk, history sync, atau pesan sendiri dari HP) — tidak ada
  // kirim ke nomor baru, tidak ada broadcast/massal.
  const known = resolveKnownConversation(acc, rawJid);
  if (!known) {
    logDiag("send-rejected-unknown", { account: acc.id, jid: maskJid(rawJid) });
    throw new SendError(
      "Hanya bisa membalas percakapan yang sudah masuk ke akun ini.", 403, "unknown-conversation");
  }
  const rawIsOwn = isOwnJid(acc, rawJid);
  const selfChat = !!(opts && opts.selfChat);
  // Dashboard lama bisa mengirim alamat akun sendiri karena data
  // chatnya terlanjur salah. Alihkan ke alamat lawan bicara yang
  // tersimpan; bila alias sendiri tercampur di banyak percakapan,
  // jangan tebak — tolak dan minta pesan masuk baru dari dia.
  if (rawIsOwn && !selfChat) {
    const groups = distinctPeerGroups(acc, known.matched);
    if (groups.size > 1) {
      logDiag("send-rejected-ambiguous-self", { account: acc.id, groups: groups.size });
      throw new SendError(
        "Alamat chat lama terdeteksi nomor sendiri dan tercampur di " +
        "beberapa percakapan, jadi tujuan tidak ditebak. Minta dia " +
        "kirim satu pesan baru, buka chatnya, lalu balas lagi.",
        409, "ambiguous-self-address");
    }
  }
  let jid = chooseSendJid(acc, known, known.matched, { selfChat });
  // Pilihan manual: bila percakapan yang dibalas adalah pilihan
  // Noah, tujuan balas selalu alamat pilihannya.
  const manual = manualPeerOf(acc.id);
  if (manual && (rawIsOwn || known.matched.some(m =>
      [m.peerJid, m.remoteJid, ...(m.aliases || [])].map(normalizeJid)
        .includes(normalizeJid(manual.remoteJid)) ||
      [m.peerJid, ...(m.aliases || [])].map(normalizeJid)
        .includes(normalizeJid(manual.peerJid))))) {
    if (manual.selfChat || !isOwnJid(acc, manual.peerJid)) jid = manual.peerJid;
  }
  if (!jid) {
    logDiag("send-rejected-self-address", { account: acc.id, jid: maskJid(rawJid) });
    throw new SendError(
      "Alamat tujuan terdeteksi nomor sendiri (" + (acc.phone || acc.name) +
      "), jadi pesan tidak dikirim agar tidak masuk ke nomor pribadi. " +
      "Minta dia kirim satu pesan baru ke akun " + acc.name +
      ", buka chatnya, lalu balas lagi.",
      409, "self-address");
  }
  if (rawIsOwn && !isOwnJid(acc, jid)) {
    logDiag("send-rerouted-from-self", { account: acc.id, jid: maskJid(jid) });
  }
  const destType = jid.endsWith("@lid") ? "lid" : "pn";

  if (!await waitForReady(acc)) {
    logDiag("send-not-ready", { account: acc.id, destType, status: acc.status });
    throw new SendError(
      "Akun " + acc.name + " belum terhubung/sedang menyambung ulang. " +
      "Tunggu status Terhubung, lalu kirim lagi.", 409, "not-ready");
  }

  const content = contentFromSpec(spec);
  const quoted = spec && spec.quotedId ? quotedObject(acc, jid, spec.quotedId) : null;
  let sent;
  try {
    sent = await Promise.race([
      acc.sock.sendMessage(jid, content, quoted ? { quoted } : undefined),
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new SendError(
          "Tidak ada konfirmasi dari server WhatsApp dalam " +
          Math.round(SEND_TIMEOUT_MS / 1000) + " detik. Cek WhatsApp di HP " +
          "sebelum kirim ulang agar tidak dobel.", 504, "send-timeout")), SEND_TIMEOUT_MS);
        if (timer.unref) timer.unref();
      })
    ]);
  } catch (e) {
    logDiag("send-failed", {
      account: acc.id, destType, jid: maskJid(jid),
      code: e.code || (e.output && e.output.statusCode) || null,
      error: String(e && e.message || e).slice(0, 160)
    });
    if (e instanceof SendError) throw e;
    throw new SendError(
      "WhatsApp menolak pengiriman: " + String(e && e.message || e), 502, "send-rejected");
  }
  const sentId = sent && sent.key && sent.key.id;
  if (!sentId) {
    logDiag("send-no-id", { account: acc.id, destType, jid: maskJid(jid) });
    throw new SendError(
      "Server WhatsApp tidak memberi tanda terima pesan. Cek WhatsApp di HP sebelum kirim ulang.",
      502, "send-no-id");
  }
  rememberRawMessage(acc, sent);
  const recorded = recordMessage({
    id: String(sentId),
    accountId: acc.id,
    accountName: acc.name,
    jid,
    peerJid: jid,
    remoteJid: jid,
    selfChat: isOwnJid(acc, jid),
    aliases: known.aliases,
    fromMe: true,
    text,
    timestamp: Date.now(),
    pushName: null,
    deliveryStatus: "sent",
    quoted: quoted ? {
      waId: String(spec.quotedId), fromMe: !!quoted.key.fromMe,
      text: quoted.message.conversation
    } : null,
    forwarded: !!(spec && (spec.forwardRaw || spec.forwarded)),
    media: spec && spec.mediaUpload ? {
      kind: spec.mediaUpload.kind,
      label: { image: "[Foto]", video: "[Video]", audio: "[Pesan suara]", document: "[Dokumen]" }[spec.mediaUpload.kind],
      mime: spec.mediaUpload.mime,
      fileName: spec.mediaUpload.fileName,
      caption: spec.mediaUpload.caption || null,
      size: spec.mediaUpload.buffer.length,
      seconds: spec.mediaUpload.seconds || null,
      ptt: spec.mediaUpload.kind === "audio" ? !!spec.mediaUpload.ptt : undefined,
      status: "pending"
    } : (spec && spec.forwardMedia ? publicMedia(spec.forwardMedia) : null)
  }) || (seenIds.get(seenKey(acc.id, sentId)) || [])[0];
  if (recorded && spec && spec.mediaUpload) {
    try {
      fs.mkdirSync(MEDIA_DIR, { recursive: true });
      const file = mediaFileName(acc.id, sentId, spec.mediaUpload.mime,
        spec.mediaUpload.fileName);
      fs.writeFileSync(path.join(MEDIA_DIR, file), spec.mediaUpload.buffer);
      recorded.media = Object.assign({}, recorded.media, {
        status: "ready", file,
        url: "/__chatgenz/media/" + encodeURIComponent(file)
      });
      recorded.seq = ++history.seq;
      saveHistory();
    } catch (e) { /* pesan terkirim; salinan lokal saja yang gagal */ }
  }
  if (recorded && !recorded.deliveryStatus) recorded.deliveryStatus = "sent";
  logDiag("send-ok", { account: acc.id, destType, jid: maskJid(jid) });
  return recorded;
}

// ---------- Presence & interaksi keluar (tahap 2-3) ----------
function presenceList() {
  const out = [];
  Object.values(state).forEach(acc => {
    Object.entries(acc.presences || {}).forEach(([jid, value]) => {
      out.push(Object.assign({ accountId: acc.id, jid }, value));
    });
  });
  return out;
}
function applyPresenceUpdate(accountId, update) {
  const acc = state[accountId];
  if (!acc || !update) return 0;
  if (!acc.presences) acc.presences = {};
  let changed = 0;
  const chatJid = normalizeJid(update.id);
  Object.entries(update.presences || {}).forEach(([participant, data]) => {
    const jid = normalizeJid(participant) || chatJid;
    if (!jid || !isPersonalJid(jid) || isOwnJid(acc, jid)) return;
    const status = String((data && data.lastKnownPresence) || "unavailable");
    const lastSeenRaw = Number(data && data.lastSeen) || null;
    acc.presences[jid] = {
      status,
      lastSeen: lastSeenRaw ? (lastSeenRaw > 1e12 ? lastSeenRaw : lastSeenRaw * 1000) : null,
      updatedAt: Date.now()
    };
    // Pasangan LID/nomor: status yang sama dikenal dari dua alamat.
    const mapped = acc.lidToPn && acc.lidToPn[jid];
    if (mapped) acc.presences[normalizeJid(mapped)] = acc.presences[jid];
    changed++;
  });
  return changed;
}
async function resolveDest(acc, rawJid, opts) {
  // Pakai guard yang sama seperti kirim: percakapan harus dikenal,
  // tujuan tidak pernah nomor sendiri kecuali chat diri sendiri.
  const known = resolveKnownConversation(acc, rawJid);
  if (!known) throw new SendError(
    "Hanya bisa membalas percakapan yang sudah masuk ke akun ini.",
    403, "unknown-conversation");
  const jid = chooseSendJid(acc, known, known.matched, opts || {});
  if (!jid) throw new SendError(
    "Alamat tujuan terdeteksi nomor sendiri, jadi tidak dikirim.",
    409, "self-address");
  return { jid, known };
}
async function subscribePresence(acc, rawJid, opts) {
  refreshOwnIdentity(acc);
  const { jid } = await resolveDest(acc, rawJid, opts);
  if (!socketReady(acc)) return { jid, subscribed: false };
  if (!acc.presenceSubscribed) acc.presenceSubscribed = {};
  const last = acc.presenceSubscribed[jid] || 0;
  if (Date.now() - last > 60000) {
    try { await acc.sock.sendPresenceUpdate("available"); } catch (e) { /* abaikan */ }
    await acc.sock.presenceSubscribe(jid);
    acc.presenceSubscribed[jid] = Date.now();
  }
  return { jid, subscribed: true };
}
async function sendTyping(acc, rawJid, typingState, opts) {
  const { jid } = await resolveDest(acc, rawJid, opts);
  if (!socketReady(acc)) return { jid, sent: false };
  const type = typingState === "recording" ? "recording" :
    typingState === "paused" ? "paused" : "composing";
  await acc.sock.sendPresenceUpdate(type, jid);
  return { jid, sent: true, type };
}
async function sendReaction(acc, rawJid, messageId, emoji, opts) {
  refreshOwnIdentity(acc);
  const { jid } = await resolveDest(acc, rawJid, opts);
  const target = findStoredMessage(acc, messageId);
  if (!target) throw new SendError("Pesan target reaksi tidak ditemukan.", 404, "target-missing");
  if (!await waitForReady(acc)) throw new SendError(
    "Akun " + acc.name + " belum terhubung.", 409, "not-ready");
  const cleanEmoji = String(emoji || "").slice(0, 16);
  await acc.sock.sendMessage(jid, {
    react: {
      text: cleanEmoji,
      key: {
        remoteJid: jid,
        fromMe: !!target.fromMe,
        id: String(target.waMessageId || target.id)
      }
    }
  });
  const kept = (Array.isArray(target.reactions) ? target.reactions : [])
    .filter(r => !r.fromMe);
  if (cleanEmoji) kept.push({ emoji: cleanEmoji, fromMe: true, at: Date.now() });
  target.reactions = kept;
  target.seq = ++history.seq;
  saveHistory();
  return target;
}
async function forwardMessage(acc, fromRawJid, messageId, toRawJid, opts) {
  const target = findStoredMessage(acc, messageId);
  if (!target) throw new SendError("Pesan yang diteruskan tidak ditemukan.", 404, "target-missing");
  // Tujuan harus percakapan dikenal di akun yang sama; guard alamat
  // sendiri tetap berlaku di sendWaContent.
  const rawKey = String(target.waMessageId || target.id) + ":" +
    (target.fromMe ? "out" : "in");
  const rawFull = acc.rawFullMessages && acc.rawFullMessages.get(rawKey);
  if (rawFull && rawFull.message) {
    return sendWaContent(acc, toRawJid, {
      forwardRaw: rawFull, forwardText: target.text, forwarded: true,
      forwardMedia: target.media || null
    }, opts);
  }
  if (target.media && target.media.file) {
    const filePath = path.join(MEDIA_DIR, path.basename(target.media.file));
    if (fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      return sendWaContent(acc, toRawJid, {
        mediaUpload: {
          kind: target.media.kind === "sticker" ? "image" : target.media.kind,
          buffer, mime: target.media.mime || "application/octet-stream",
          fileName: target.media.fileName || path.basename(filePath),
          caption: target.media.caption || "",
          seconds: target.media.seconds || undefined,
          ptt: !!target.media.ptt
        },
        forwarded: true
      }, opts);
    }
  }
  return sendWaContent(acc, toRawJid, {
    text: target.text || (target.media && target.media.label) || "[Pesan]",
    forwarded: true
  }, opts);
}
// Event messages.update: status centang naik (terkirim -> diterima ->
// dibaca) atau gagal. Perbarui pesan tersimpan dan naikkan seq agar
// polling dashboard mengambil status terbarunya.
function applyMessageUpdates(accountId, updates) {
  let changed = 0;
  (updates || []).forEach(u => {
    try {
      if (!u || !u.key || !u.key.id || !u.update) return;
      const status = deliveryStatusOf(u.update.status);
      if (!status) return;
      const candidates = seenIds.get(seenKey(accountId, u.key.id)) || [];
      const existing = candidates.find(m => m.fromMe) || candidates[0];
      if (!existing) return;
      if (status === "failed" || deliveryRank(status) > deliveryRank(existing.deliveryStatus)) {
        existing.deliveryStatus = status;
        existing.seq = ++history.seq;
        changed++;
        logDiag("delivery-status", { account: accountId, status });
      }
    } catch (e) { /* satu update rusak tidak boleh menjatuhkan bridge */ }
  });
  if (changed) saveHistory();
  return changed;
}
function isPersonalJid(jid) {
  return !!jid && (jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid"));
}
function timestampMs(value) {
  // Baileys memberi Long, angka, atau string tergantung jalur event.
  let sec = 0;
  if (value && typeof value.toNumber === "function") sec = value.toNumber();
  else sec = Number(value) || 0;
  if (!sec) return Date.now();
  return sec > 1e12 ? sec : sec * 1000;
}

// Satu pintu masuk semua pesan WhatsApp (live, offline, history sync).
// Mengembalikan pesan tersimpan atau null bila dilewati; alasan lewati
// dihitung di statistik akun dan ditulis ke log diagnostik.
function rememberRawMessage(acc, msg) {
  if (!acc || !msg || !msg.key || !msg.key.id || !msg.message) return;
  if (!acc.rawMessages) acc.rawMessages = new Map();
  acc.rawFullMessages = new Map();
  const key = String(msg.key.id) + ":" + (msg.key.fromMe ? "out" : "in");
  acc.rawMessages.set(key, msg.message);
  while (acc.rawMessages.size > 500) {
    acc.rawMessages.delete(acc.rawMessages.keys().next().value);
  }
  if (!acc.rawFullMessages) acc.rawFullMessages = new Map();
  acc.rawFullMessages.set(key, msg);
  while (acc.rawFullMessages.size > 500) {
    acc.rawFullMessages.delete(acc.rawFullMessages.keys().next().value);
  }
}
async function lookupRawMessage(acc, key) {
  if (!acc || !key || !key.id) return undefined;
  const exact = acc.rawMessages &&
    acc.rawMessages.get(String(key.id) + ":" + (key.fromMe ? "out" : "in"));
  if (exact) return exact;
  const candidates = seenIds.get(seenKey(acc.id, key.id)) || [];
  const stored = candidates.find(m => !!m.fromMe === !!key.fromMe) || candidates[0];
  if (stored && stored.text && stored.text !== PLACEHOLDER_TEXT) {
    return { conversation: stored.text };
  }
  return undefined;
}
// Lengkapi pasangan LID<->nomor dari store Signal Baileys sebelum
// pesan diproses. Tanpa ini pesan pertama beralamat nomor dan pesan
// kedua hanya @lid (atau sebaliknya) bisa jadi dua chat terpisah.
async function enrichAddressMapping(acc, msg) {
  try {
    const store = acc && acc.sock && acc.sock.signalRepository &&
      acc.sock.signalRepository.lidMapping;
    if (!store || !msg || !msg.key) return;
    const fields = ["remoteJid", "remoteJidAlt", "participant", "participantAlt"];
    for (const field of fields) {
      const value = normalizeJid(msg.key[field]);
      if (!value) continue;
      if (value.endsWith("@lid") && store.getPNForLID) {
        const pn = await store.getPNForLID(value);
        if (pn) learnLidPn(acc, value, pn);
      } else if (value.endsWith("@s.whatsapp.net") && store.getLIDForPN) {
        const lid = await store.getLIDForPN(value);
        if (lid) learnLidPn(acc, lid, value);
      }
    }
  } catch (e) { /* pemetaan tambahan; handler utama tetap jalan */ }
}

function handleWaMessageInner(accountId, msg, source) {
  const acc = state[accountId];
  if (!acc) return null;
  refreshOwnIdentity(acc);
  acc.stats.lastEventAt = Date.now();
  if (!msg || !msg.key) {
    noteSkip(acc, "no-key", { source });
    return null;
  }
  let peer = peerAddress(acc, msg.key);
  // Pilihan manual Noah menang atas tebakan alamat: percakapan yang
  // ia tandai selalu memakai alamat lawan bicara pilihannya.
  const manual = matchesManual(acc, msg.key);
  if (manual) {
    peer = {
      peerJid: manual.peerJid, canonical: manual.peerJid,
      addressingJid: manual.remoteJid,
      aliases: manual.aliases, selfChat: !!manual.selfChat
    };
  }
  const jid = peer ? peer.canonical : canonicalJid(acc, msg.key);
  if (!jid || jid === "status@broadcast") {
    noteSkip(acc, "no-jid", { source, jid: maskJid(msg.key.remoteJid) });
    return null;
  }
  // Personal satu lawan satu saja: abaikan grup dan saluran.
  if (!isPersonalJid(jid)) {
    noteSkip(acc, "nonpersonal", { source, jid: maskJid(jid) });
    return null;
  }
  const reaction = reactionInfoOf(msg.message);
  if (reaction) {
    rememberRawMessage(acc, msg);
    const target = applyReaction(acc, peer, msg, reaction, source || "notify");
    if (target) return target;
    noteSkip(acc, "reaction-target-missing", { source, jid: maskJid(jid) });
    return null;
  }
  let text = extractText(msg.message);
  if (!text) {
    const fallback = placeholderOrSkipReason(msg);
    if (fallback.skip) {
      noteSkip(acc, fallback.skip, {
        source, jid: maskJid(jid),
        keys: msg.message ? Object.keys(msg.message).slice(0, 6) : [],
        stub: msg.messageStubType ?? null
      });
      return null;
    }
    text = fallback.text;
  }
  const ts = timestampMs(msg.messageTimestamp);
  const pushName = msg.pushName || acc.contactNames[jid] ||
    (peer && acc.contactNames[peer.peerJid]) ||
    (peer && peer.aliases.map(a => acc.contactNames[a]).find(Boolean)) || null;
  rememberRawMessage(acc, msg);
  const recorded = recordMessage({
    id: String(msg.key.id || (accountId + "-" + ts + "-" + Math.random().toString(36).slice(2))),
    accountId,
    accountName: acc.name,
    jid,
    // Alamat lawan bicara eksplisit, disaring dari alamat akun
    // sendiri. Inilah tujuan kirim; pesan keluar dari HP tidak
    // menimpanya (lihat recordMessage).
    peerJid: peer ? peer.peerJid : jid,
    remoteJid: peer ? peer.addressingJid : normalizeJid(msg.key.remoteJid),
    selfChat: peer ? peer.selfChat : false,
    aliases: peer ? peer.aliases : jidAliases(acc, msg.key, jid),
    fromMe: !!msg.key.fromMe,
    text,
    timestamp: ts,
    pushName: msg.key.fromMe ? null : (pushName || (manual && manual.name) || null),
    deliveryStatus: msg.key.fromMe ? deliveryStatusOf(msg.status) : null,
    media: publicMedia(mediaInfoOf(msg.message)),
    quoted: quotedInfoOf(acc, msg.message),
    forwarded: !!((contextInfoOf(msg.message) || {}).forwardingScore > 0 ||
      (contextInfoOf(msg.message) || {}).isForwarded),
    source: source || "notify"
  });
  if (recorded && recorded.media && recorded.media.status === "pending") {
    queueMediaDownload(acc, msg, recorded);
  }
  if (recorded) {
    if (recorded._duplicate) {
      acc.stats.duplicates++;
      logDiag("message-duplicate", {
        account: accountId, source, jid: maskJid(jid),
        fromMe: !!msg.key.fromMe, seq: recorded.seq
      });
      return recorded;
    }
    if (source === "history" || source === "chat-history") acc.stats.imported++;
    else acc.stats.received++;
    if (msg.key.fromMe) acc.stats.outgoing++;
    else {
      acc.stats.incoming++;
      acc.stats.lastIncomingAt = Date.now();
      acc.stats.lastIncomingSource = source || "notify";
      acc.stats.lastIncomingJid = maskJid(peer ? peer.peerJid : jid);
    }
    acc.stats.lastMessageAt = Date.now();
    logDiag("message", {
      account: accountId, source, jid: maskJid(jid),
      peer: maskJid(peer ? peer.peerJid : jid),
      fromMe: !!msg.key.fromMe, seq: recorded.seq
    });
  }
  return recorded;
}

// Pintu masuk resmi: catat mentah dulu (tanpa saring/gabung), baru
// proses normal. Keputusan akhir ikut dicatat agar mode manual
// memperlihatkan mana yang tersimpan dan mana yang dilewati.
function handleWaMessage(accountId, msg, source) {
  const acc = state[accountId];
  const key = (msg && msg.key) || {};
  let text = "";
  try { text = extractText(msg && msg.message) || ""; } catch (e) { /* mentah tetap dicatat */ }
  const entry = {
    accountId, source: source || "notify",
    id: key.id ? String(key.id) : null,
    remoteJid: normalizeJid(key.remoteJid),
    remoteJidAlt: normalizeJid(key.remoteJidAlt),
    participant: normalizeJid(key.participant),
    participantAlt: normalizeJid(key.participantAlt),
    fromMe: !!key.fromMe,
    pushName: (msg && msg.pushName) || null,
    timestamp: timestampMs(msg && msg.messageTimestamp),
    text: text.slice(0, 300),
    decision: "pending"
  };
  const recorded = handleWaMessageInner(accountId, msg, source);
  if (!recorded) {
    entry.decision = "skip:" + ((acc && acc.stats.lastSkipReason) || "unknown");
  } else if (recorded._duplicate) {
    entry.decision = "duplicate";
  } else {
    entry.decision = recorded.selfChat ? "stored-self" : "stored";
  }
  entry.peerJid = recorded ? recorded.peerJid : null;
  entry.aliases = recorded ? (recorded.aliases || []) : [];
  recordRaw(entry);
  return recorded;
}

// Nama kontak dari history sync / event kontak, agar pengirim yang
// belum pernah chat live tetap tampil dengan nama, bukan nomor.
// Contact Baileys bisa ber-id LID dengan phoneNumber, atau ber-id
// nomor dengan lid; keduanya harus dipelajari sebagai pasangan.
function rememberContacts(acc, contacts) {
  (contacts || []).forEach(c => {
    if (!c) return;
    const id = normalizeJid(c.id);
    const lid = normalizeJid(c.lid) || (id && id.endsWith("@lid") ? id : null);
    const pn = normalizeJid(c.phoneNumber || c.pn) ||
      (id && id.endsWith("@s.whatsapp.net") ? id : null);
    if (lid && pn) learnLidPn(acc, lid, pn);
    const name = c.name || c.notify || c.verifiedName;
    if (!name) return;
    [id, lid, pn].filter(Boolean).forEach(jid => { acc.contactNames[jid] = name; });
  });
}

// Chat dari history sync / chats.upsert / chats.update membawa
// pasangan pnJid-lidJid, nama, dan kadang pesan terakhir di
// chat.messages[].message. Handler lama mengabaikan array chats,
// jadi pemetaan alamat dan sebagian pesan history tidak pernah masuk.
function handleChats(accountId, chats, source) {
  const acc = state[accountId];
  if (!acc || !Array.isArray(chats)) return 0;
  let imported = 0;
  historyBatchDepth++;
  try {
    chats.forEach(chat => {
      try {
        if (!chat) return;
        acc.stats.chatsSeen++;
        acc.stats.lastChatAt = Date.now();
        const id = normalizeJid(chat.id);
        const lid = normalizeJid(chat.lidJid) ||
          (id && id.endsWith("@lid") ? id : null);
        const pn = normalizeJid(chat.pnJid) ||
          (id && id.endsWith("@s.whatsapp.net") ? id : null);
        if (lid && pn) learnLidPn(acc, lid, pn);
        const name = chat.name || chat.displayName;
        if (name) {
          [id, lid, pn, normalizeJid(chat.newJid), normalizeJid(chat.oldJid)]
            .filter(Boolean).forEach(jid => { acc.contactNames[jid] = name; });
        }
        const entries = Array.isArray(chat.messages) ? chat.messages : [];
        entries.forEach(entry => {
          const msg = entry && entry.message ? entry.message : entry;
          if (!msg || typeof msg !== "object") return;
          if (!msg.key) msg.key = {};
          if (!msg.key.remoteJid && id) msg.key.remoteJid = id;
          if (!msg.key.remoteJidAlt && lid && pn) {
            msg.key.remoteJidAlt = msg.key.remoteJid === lid ? pn : lid;
          }
          const before = history.seq;
          const recorded = handleWaMessage(accountId, msg, source || "chat-history");
          if (recorded && !recorded._duplicate && history.seq > before) imported++;
        });
      } catch (e) {
        noteSkip(acc, "chat-error", {
          source, error: String(e && e.message || e).slice(0, 160)
        });
      }
    });
  } finally {
    historyBatchDepth--;
    flushHistory();
  }
  if (chats.length) {
    logDiag("chats", { account: accountId, source, offered: chats.length, imported });
  }
  return imported;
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
  if (authState.creds && authState.creds.me) {
    rememberOwnIdentity(acc, [authState.creds.me.id, authState.creds.me.lid]);
  }
  let version;
  try {
    ({ version } = await baileys.fetchLatestWaWebVersion({}));
  } catch (e) { /* pakai versi bawaan library */ }

  const sock = baileys.makeWASocket({
    version,
    auth: {
      creds: authState.creds,
      keys: typeof baileys.makeCacheableSignalKeyStore === "function"
        ? baileys.makeCacheableSignalKeyStore(authState.keys, silentLogger)
        : authState.keys
    },
    // Baileys meminta isi pesan lama untuk retry dekripsi dan addon
    // (reaksi/edit/polling). Tanpa ini sebagian pesan bisa gagal
    // diproses dan tidak pernah sampai ke messages.upsert.
    getMessage: key => lookupRawMessage(acc, key),
    logger: silentLogger,
    browser: baileys.Browsers.windows("ChatgenZ"),
    markOnlineOnConnect: false,
    // Riwayat awal (bootstrap/recent) tetap diminta agar percakapan
    // yang sudah ada sebelum pairing tampil di Inbox; sinkronisasi
    // PENUH yang sangat besar tetap dilewati.
    syncFullHistory: false,
    shouldSyncHistoryMessage: ({ syncType }) => {
      const full = baileys.proto?.HistorySync?.HistorySyncType?.FULL;
      return full === undefined || syncType !== full;
    },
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
      rememberOwnIdentity(acc, [meId, sock.user && sock.user.lid]);
      acc.phone = meId ? "+" + meId.split(":")[0].split("@")[0] : acc.phone;
      logDiag("connected", { account: accountId, phone: maskJid(meId) });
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

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    // notify = live, append = offline/dari HP sendiri. Keduanya masuk.
    acc.stats.lastEventAt = Date.now();
    logDiag("messages-upsert", {
      account: accountId, type: type || "notify",
      count: (messages || []).length,
      incoming: (messages || []).filter(m => m && m.key && !m.key.fromMe).length
    });
    for (const msg of messages || []) {
      try {
        await enrichAddressMapping(acc, msg);
        handleWaMessage(accountId, msg, type || "notify");
      } catch (e) {
        noteSkip(acc, "message-error", {
          source: type || "notify",
          error: String(e && e.message || e).slice(0, 160)
        });
      }
    }
  });

  // Percakapan yang sudah ada sebelum pairing / saat bridge mati
  // tiba lewat history sync, BUKAN messages.upsert. Tanpa handler ini
  // Inbox tetap kosong meski akun terhubung dan chat sudah dibalas.
  sock.ev.on("messaging-history.set", async data => {
    const { chats, contacts, messages, lidPnMappings, syncType } = data || {};
    try {
      acc.stats.historySyncs++;
      acc.stats.lastHistoryAt = Date.now();
      acc.stats.lastHistoryOffered = (messages || []).length;
      (lidPnMappings || []).forEach(m => {
        if (m && m.lid && (m.pn || m.phoneNumber)) {
          learnLidPn(acc, m.lid, m.pn || m.phoneNumber);
        }
      });
      rememberContacts(acc, contacts);
      const sorted = (messages || []).slice().sort(
        (a, b) => timestampMs(a.messageTimestamp) - timestampMs(b.messageTimestamp)
      );
      let imported = 0;
      historyBatchDepth++;
      try {
        // Ambil 500 terbaru, tetapi proses kronologis agar seq dan
        // alamat lawan bicara terakhir tidak tertimpa pesan lama.
        for (const msg of sorted.slice(-MAX_HISTORY_IMPORT)) {
          try {
            await enrichAddressMapping(acc, msg);
            const recorded = handleWaMessage(accountId, msg, "history");
            if (recorded && !recorded._duplicate) imported++;
          } catch (e) {
            noteSkip(acc, "history-message-error", {
              error: String(e && e.message || e).slice(0, 160)
            });
          }
        }
      } finally {
        historyBatchDepth--;
        flushHistory();
      }
      // Array chats juga diproses: pasangan LID/nomor, nama, dan
      // pesan terakhir di dalamnya adalah jalur pemulihan bila
      // messages history kosong/terpotong.
      imported += handleChats(accountId, chats || [], "chat-history");
      acc.stats.lastHistoryImported = imported;
      logDiag("history-sync", {
        account: accountId, syncType,
        offered: (messages || []).length,
        chats: (chats || []).length, imported
      });
    } catch (e) {
      noteSkip(acc, "history-error", {
        error: String(e && e.message || e).slice(0, 160)
      });
    }
  });
  sock.ev.on("messaging-history.status", status => {
    logDiag("history-status", {
      account: accountId,
      syncType: status && status.syncType,
      status: status && status.status,
      explicit: !!(status && status.explicit)
    });
  });
  sock.ev.on("chats.upsert", chats => handleChats(accountId, chats, "chats-upsert"));
  sock.ev.on("chats.update", chats => handleChats(accountId, chats, "chats-update"));

  // Status centang pesan keluar: terkirim/diterima/dibaca/gagal.
  sock.ev.on("messages.update", updates => {
    try { applyMessageUpdates(accountId, updates); } catch (e) { /* abaikan */ }
  });

  sock.ev.on("messages.reaction", reactions => {
    (reactions || []).forEach(item => {
      try {
        if (!item || !item.key || !item.reaction) return;
        const fakeMsg = {
          key: {
            id: item.reaction.key && item.reaction.key.id,
            remoteJid: item.key.remoteJid,
            fromMe: !!(item.reaction.key && item.reaction.key.fromMe)
          },
          messageTimestamp: item.reaction.senderTimestampMs
            ? Math.floor(Number(item.reaction.senderTimestampMs) / 1000)
            : Math.floor(Date.now() / 1000)
        };
        applyReaction(acc, null, fakeMsg, {
          targetId: String(item.key.id),
          targetFromMe: !!item.key.fromMe,
          emoji: String(item.reaction.text || "")
        }, "reaction-event");
      } catch (e) { /* abaikan */ }
    });
  });
  sock.ev.on("presence.update", update => {
    try { applyPresenceUpdate(accountId, update); } catch (e) { /* abaikan */ }
  });
  sock.ev.on("contacts.upsert", contacts => rememberContacts(acc, contacts));
  sock.ev.on("contacts.update", contacts => rememberContacts(acc, contacts));
  sock.ev.on("lid-mapping.update", mapping => {
    const list = Array.isArray(mapping) ? mapping : [mapping];
    list.forEach(m => {
      if (m && m.lid && (m.pn || m.phoneNumber)) {
        learnLidPn(acc, m.lid, m.pn || m.phoneNumber);
      }
    });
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

// Ringkasan percakapan tersimpan per akun untuk panel diagnostik:
// satu screenshot panel harus memperlihatkan apakah percakapan yang
// tampil itu chat ke diri sendiri atau lawan bicara, berapa pesan
// masuk/keluar, dan dari sumber apa pesan terakhir datang.
function conversationDiagnostics(accountId) {
  const acc = state[accountId];
  const groups = new Map();
  history.messages.filter(m => m.accountId === accountId).forEach(m => {
    const peer = normalizeJid(m.peerJid) || normalizeJid(m.jid) || "?";
    const pnAlias = [m.jid, ...(m.aliases || [])].map(normalizeJid)
      .find(a => a && a.endsWith("@s.whatsapp.net") &&
        (m.selfChat || !(acc && isOwnJid(acc, a))));
    const key = (m.selfChat ? "self:" : "peer:") + (pnAlias || peer);
    let g = groups.get(key);
    if (!g) {
      g = {
        peer: maskJid(peer),
        peerType: peer.endsWith("@lid") ? "lid" : "pn",
        selfChat: !!m.selfChat,
        name: null, incoming: 0, outgoing: 0,
        lastSource: null, lastAt: null, lastSeq: 0
      };
      groups.set(key, g);
    }
    if (m.fromMe) g.outgoing++; else g.incoming++;
    if (!m.fromMe && m.pushName) g.name = m.pushName;
    if ((m.seq || 0) >= g.lastSeq) {
      g.lastSeq = m.seq || 0;
      g.lastSource = m.source || null;
      g.lastAt = m.timestamp || null;
    }
  });
  return [...groups.values()].sort((a, b) => b.lastSeq - a.lastSeq).slice(0, 12);
}
function maskedOwnJids(acc) {
  refreshOwnIdentity(acc);
  return (acc.ownJids || []).map(j =>
    (j.endsWith("@lid") ? "lid " : "nomor ") + maskJid(j));
}

// Bangun ulang inbox satu akun TANPA menghapus sesi login: riwayat
// lokal akun itu dibuang, lalu socket disambung ulang agar WhatsApp
// mengirim sinkronisasi lagi. Ini jalan pemulihan bersih bila
// identitas percakapan lama sudah tercampur (chat diri sendiri
// menyamar sebagai kontak, alias salah) dan tambalan tidak cukup.
// Risiko jujur: pesan yang tidak dikirim ulang WhatsApp saat
// reconnect tidak kembali ke dashboard (tetap ada di HP).
async function rebuildAccountInbox(accountId) {
  const acc = state[accountId];
  if (!acc) return null;
  refreshOwnIdentity(acc);
  const before = history.messages.length;
  history.messages = history.messages.filter(m => m.accountId !== accountId);
  const removed = before - history.messages.length;
  // Indeks dedupe dibangun ulang dari sisa riwayat.
  seenIds.clear();
  history.messages.forEach(indexSeenMessage);
  if (!history.rebuildEpochs) history.rebuildEpochs = {};
  history.rebuildEpochs[accountId] = Date.now();
  history.seq++; // seq tidak mundur; dashboard tahu ada perubahan
  saveHistory();
  acc.rawMessages = new Map();
  acc.rawFullMessages = new Map();
  rawLog = rawLog.filter(e => e.accountId !== accountId);
  saveRawLog();
  acc.stats = {
    received: 0, imported: 0, skipped: 0,
    incoming: 0, outgoing: 0, duplicates: 0,
    lastMessageAt: null, lastEventAt: null,
    lastIncomingAt: null, lastIncomingSource: null,
    lastIncomingJid: null,
    lastSkippedAt: null, lastSkipReason: null, skipReasons: {},
    historySyncs: 0, lastHistoryAt: null,
    lastHistoryOffered: 0, lastHistoryImported: 0,
    chatsSeen: 0, lastChatAt: null
  };
  logDiag("rebuild-inbox", { account: accountId, removed });
  const hadSession = hasSavedSession(accountId);
  if (acc.sock) await disconnectAccount(accountId, false);
  if (hadSession) {
    // Sambung ulang dengan sesi yang sama (tanpa scan QR) agar
    // history sync / pesan offline mengalir lagi ke inbox bersih.
    setTimeout(() => {
      connectAccount(accountId).catch(e => {
        acc.status = "terputus";
        acc.lastError = String(e && e.message || e);
      });
    }, 800);
    acc.status = "menghubungkan";
  }
  return { removed, epoch: history.rebuildEpochs[accountId], hadSession };
}

function publicAccount(acc) {
  return {
    id: acc.id,
    name: acc.name,
    status: acc.status,
    phone: acc.phone,
    qrDataUrl: acc.status === "menunggu-qr" ? acc.qrDataUrl : null,
    lastError: acc.lastError,
    hasSession: hasSavedSession(acc.id),
    ownJids: acc.ownJids || [],
    ownMasked: maskedOwnJids(acc),
    bridgeVersion: BRIDGE_VERSION,
    conversations: conversationDiagnostics(acc.id),
    manualPeer: manualPeerOf(acc.id),
    rawCount: rawLog.filter(e => e.accountId === acc.id).length,
    stats: acc.stats,
    storedMessages: history.messages.filter(m => m.accountId === acc.id).length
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
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const data = Buffer.concat(chunks).toString("utf8");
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
      return sendJson(res, 200, {
        ok: true, app: "ChatgenZ WA bridge", depsReady: !!baileys,
        version: BRIDGE_VERSION, bootId: BRIDGE_BOOT_ID, seq: history.seq,
        storedMessages: history.messages.length
      });
    }
    if (req.method === "GET" && url.pathname === "/accounts") {
      return sendJson(res, 200, {
        ok: true,
        depsReady: !!baileys,
        bridgeVersion: BRIDGE_VERSION, bootId: BRIDGE_BOOT_ID,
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
    if (req.method === "POST" && parts[0] === "accounts" && parts[2] === "rebuild-inbox") {
      const acc = state[parts[1]];
      if (!acc) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      const result = await rebuildAccountInbox(acc.id);
      return sendJson(res, 200, {
        ok: true, removed: result.removed, epoch: result.epoch,
        hadSession: result.hadSession, seq: history.seq,
        bootId: BRIDGE_BOOT_ID, account: publicAccount(acc)
      });
    }
    if (req.method === "GET" && parts[0] === "accounts" && parts[2] === "raw") {
      const acc = state[parts[1]];
      if (!acc) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      refreshOwnIdentity(acc);
      return sendJson(res, 200, {
        ok: true, bridgeVersion: BRIDGE_VERSION,
        account: publicAccount(acc),
        manualPeer: manualPeerOf(acc.id),
        conversations: rawConversations(acc.id),
        messages: rawLog.filter(e => e.accountId === acc.id).slice(-300).reverse()
      });
    }
    if (req.method === "POST" && parts[0] === "accounts" && parts[2] === "manual-peer") {
      const acc = state[parts[1]];
      if (!acc) return sendJson(res, 404, { ok: false, error: "akun tidak dikenal" });
      const body = await readBody(req);
      if (body && body.clear) {
        clearManualPeer(acc.id);
        return sendJson(res, 200, { ok: true, manualPeer: null, account: publicAccount(acc) });
      }
      const result = setManualPeer(acc.id, body || {});
      if (!result) return sendJson(res, 400, { ok: false, error: "remoteJid wajib diisi" });
      return sendJson(res, 200, {
        ok: true, manualPeer: result.manual, imported: result.imported,
        seq: history.seq, account: publicAccount(acc)
      });
    }
    if (req.method === "GET" && url.pathname === "/messages") {
      const since = Number(url.searchParams.get("since")) || 0;
      // Bila seq server mundur (riwayat lama/tertimpa), jangan biarkan
      // dashboard menunggu seq yang tidak akan pernah tercapai:
      // kirim ulang semua pesan tersimpan dan tandai reset.
      const reset = since > history.seq;
      const messages = reset ? history.messages.slice()
        : history.messages.filter(m => m.seq > since);
      return sendJson(res, 200, {
        ok: true, seq: history.seq, bootId: BRIDGE_BOOT_ID, reset, messages,
        presences: presenceList(),
        rebuildEpochs: history.rebuildEpochs || {}
      });
    }
    if (req.method === "POST" && url.pathname === "/send") {
      const body = await readBody(req);
      const acc = state[body.accountId];
      const text = String(body.text || "").trim();
      if (!acc || !body.jid || (!text && !body.media)) {
        return sendJson(res, 400, { ok: false, error: "accountId, jid, dan text/media wajib diisi" });
      }
      try {
        const spec = body.media
          ? { mediaUpload: decodeMediaUpload(body.media), quotedId: body.quotedId || null }
          : { text, quotedId: body.quotedId || null };
        if (body.media && text && !spec.mediaUpload.caption) {
          spec.mediaUpload.caption = text;
        }
        const recorded = await sendWaContent(acc, body.jid, spec,
          { selfChat: body.selfChat === true });
        return sendJson(res, 200, { ok: true, message: recorded, seq: history.seq, bootId: BRIDGE_BOOT_ID });
      } catch (e) {
        return sendJson(res, e.httpCode || 502, {
          ok: false, error: String(e && e.message || e), code: e.code || "send-failed"
        });
      }
    }
    if (req.method === "POST" && url.pathname === "/react") {
      const body = await readBody(req);
      const acc = state[body.accountId];
      if (!acc || !body.jid || !body.messageId) {
        return sendJson(res, 400, { ok: false, error: "accountId, jid, messageId wajib diisi" });
      }
      try {
        const message = await sendReaction(acc, body.jid, body.messageId,
          body.emoji || "", { selfChat: body.selfChat === true });
        return sendJson(res, 200, { ok: true, message, seq: history.seq });
      } catch (e) {
        return sendJson(res, e.httpCode || 502, {
          ok: false, error: String(e && e.message || e), code: e.code || "react-failed"
        });
      }
    }
    if (req.method === "POST" && url.pathname === "/forward") {
      const body = await readBody(req);
      const acc = state[body.accountId];
      if (!acc || !body.messageId || !body.toJid) {
        return sendJson(res, 400, { ok: false, error: "accountId, messageId, toJid wajib diisi" });
      }
      try {
        const message = await forwardMessage(acc, body.fromJid, body.messageId,
          body.toJid, { selfChat: body.selfChat === true });
        return sendJson(res, 200, { ok: true, message, seq: history.seq });
      } catch (e) {
        return sendJson(res, e.httpCode || 502, {
          ok: false, error: String(e && e.message || e), code: e.code || "forward-failed"
        });
      }
    }
    if (req.method === "POST" && url.pathname === "/presence/subscribe") {
      const body = await readBody(req);
      const acc = state[body.accountId];
      if (!acc || !body.jid) return sendJson(res, 400, { ok: false, error: "accountId dan jid wajib diisi" });
      try {
        const result = await subscribePresence(acc, body.jid,
          { selfChat: body.selfChat === true });
        return sendJson(res, 200, { ok: true, ...result, presences: presenceList() });
      } catch (e) {
        return sendJson(res, e.httpCode || 502, { ok: false, error: String(e && e.message || e) });
      }
    }
    if (req.method === "POST" && url.pathname === "/presence/typing") {
      const body = await readBody(req);
      const acc = state[body.accountId];
      if (!acc || !body.jid) return sendJson(res, 400, { ok: false, error: "accountId dan jid wajib diisi" });
      try {
        const result = await sendTyping(acc, body.jid, body.state || "composing",
          { selfChat: body.selfChat === true });
        return sendJson(res, 200, { ok: true, ...result });
      } catch (e) {
        return sendJson(res, e.httpCode || 502, { ok: false, error: String(e && e.message || e) });
      }
    }
    return sendJson(res, 404, { ok: false, error: "not found" });
  } catch (e) {
    return sendJson(res, 500, { ok: false, error: String(e && e.message || e) });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log("ChatgenZ WA bridge di http://" + HOST + ":" + PORT);
    logDiag("bridge-start", { version: BRIDGE_VERSION, stored: history.messages.length });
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
}

// Untuk uji simulasi event pesan masuk tanpa WhatsApp asli.
module.exports = {
  extractText, unwrapMessage, canonicalJid, normalizeJid, jidAliases,
  resolveKnownConversation, isPersonalJid, timestampMs,
  handleWaMessage, handleChats, rememberContacts, recordMessage, publicAccount,
  placeholderOrSkipReason, enrichAddressMapping, lookupRawMessage,
  flushHistory, BRIDGE_BOOT_ID,
  sendWaMessage, chooseSendJid, plausiblePnJid, socketReady,
  isOwnJid, rememberOwnIdentity, peerAddress, learnLidPn, distinctPeerGroups,
  deliveryStatusOf, applyMessageUpdates, SendError,
  conversationDiagnostics, rebuildAccountInbox, refreshOwnIdentity,
  rawConversations, setManualPeer, clearManualPeer, manualPeerOf,
  mediaInfoOf, quotedInfoOf, reactionInfoOf, publicMedia, decodeMediaUpload,
  sendWaContent, sendReaction, forwardMessage, applyPresenceUpdate,
  presenceList, subscribePresence, sendTyping, findStoredMessage,
  MAX_MEDIA_BYTES,
  matchesManual, get rawLog() { return rawLog; },
  state, history, server, PLACEHOLDER_TEXT, BRIDGE_VERSION
};
