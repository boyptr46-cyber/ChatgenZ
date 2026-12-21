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
const BRIDGE_VERSION = 5;
const SEND_TIMEOUT_MS = 30000; // batas menunggu konfirmasi server WA
const SEND_READY_WAIT_MS = 12000; // batas menunggu socket reconnect
const BASE_DIR = path.join(__dirname, "..");
// Env hanya untuk uji terisolasi; pemakaian normal selalu folder data/.
const DATA_DIR = process.env.CHATGENZ_DATA_DIR || path.join(BASE_DIR, "data");
const AUTH_ROOT = path.join(DATA_DIR, "wa-auth");
const HISTORY_FILE = path.join(DATA_DIR, "wa-history.json");
const ACCOUNTS_FILE = path.join(DATA_DIR, "wa-accounts.json");
const LOG_FILE = path.join(DATA_DIR, "wa-bridge.log");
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
      stats: { received: 0, imported: 0, skipped: 0, lastMessageAt: null, lastEventAt: null },
      contactNames: {}, // jid -> nama dari kontak/history sync
      lidToPn: {}, // jid @lid -> jid nomor telepon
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
const seenIds = new Map(); // "accountId:id" -> pesan tersimpan
function recordMessage(msg) {
  const key = msg.accountId + ":" + msg.id;
  const existing = seenIds.get(key);
  if (existing) {
    // Gabungkan alias alamat (LID <-> nomor) agar guard balas-saja
    // mengenali percakapan yang sama dari alamat mana pun.
    const aliases = new Set([existing.jid, ...(existing.aliases || []),
      msg.jid, ...(msg.aliases || [])].map(normalizeJid).filter(Boolean));
    const aliasChanged = aliases.size !== (existing.aliases || []).length ||
      [...aliases].some(a => !(existing.aliases || []).includes(a));
    existing.aliases = [...aliases];
    // Alamat lama @lid naik kelas ke JID nomor telepon bila kini dikenal.
    let upgraded = false;
    if (existing.jid && existing.jid.endsWith("@lid") &&
        msg.jid && msg.jid.endsWith("@s.whatsapp.net")) {
      existing.jid = msg.jid;
      upgraded = true;
    }
    if (aliasChanged || upgraded) saveHistory();
    if (upgraded) existing.seq = ++history.seq;
    // Alamat lawan bicara (peerJid) hanya boleh ditetapkan pesan MASUK,
    // atau pesan keluar bila belum ada alamat lawan yang dikenal.
    // Pesan keluar dari HP tidak boleh menimpa alamat tujuan dengan
    // alamat akun sendiri — itulah bug pesan terkirim ke nomor pribadi.
    const acc = state[msg.accountId];
    const peerIsOwn = j => !!(acc && j && isOwnJid(acc, j));
    if (msg.peerJid && (!msg.fromMe || !existing.peerJid ||
        (peerIsOwn(existing.peerJid) && !peerIsOwn(msg.peerJid)))) {
      if (existing.peerJid !== msg.peerJid) {
        existing.peerJid = msg.peerJid;
        existing.seq = ++history.seq;
        saveHistory();
      }
    }
    if (existing.peerJid && !peerIsOwn(existing.peerJid)) existing.selfChat = false;
    else if (msg.selfChat && !existing.peerJid) existing.selfChat = true;
    // Alamat asli percakapan (remoteJid) dan status pengiriman ikut
    // digabung, tetapi remoteJid pesan keluar tidak menimpa alamat
    // lawan bicara yang sudah ditetapkan pesan masuk.
    if (msg.remoteJid && existing.remoteJid !== msg.remoteJid &&
        (!msg.fromMe || !existing.remoteJid)) {
      existing.remoteJid = msg.remoteJid;
    }
    if (msg.deliveryStatus &&
        deliveryRank(msg.deliveryStatus) > deliveryRank(existing.deliveryStatus)) {
      existing.deliveryStatus = msg.deliveryStatus;
      existing.seq = ++history.seq;
      saveHistory();
      return existing;
    }
    // Placeholder dekripsi yang kemudian terbaca: perbarui isinya dan
    // naikkan seq agar polling dashboard mengambil versi aslinya.
    if (existing.text === PLACEHOLDER_TEXT && msg.text !== PLACEHOLDER_TEXT) {
      existing.text = msg.text;
      if (msg.pushName) existing.pushName = msg.pushName;
      existing.seq = ++history.seq;
      saveHistory();
      return existing;
    }
    return null;
  }
  msg.seq = ++history.seq;
  history.messages.push(msg);
  seenIds.set(key, msg);
  if (history.messages.length > MAX_HISTORY) {
    const dropped = history.messages.splice(0, history.messages.length - MAX_HISTORY);
    dropped.forEach(m => seenIds.delete(m.accountId + ":" + m.id));
  }
  saveHistory();
  return msg;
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
  const aliases = new Set(
    [m.jid, m.remoteJid, m.peerJid, ...(m.aliases || [])]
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
history.messages.forEach(m => seenIds.set(m.accountId + ":" + m.id, m));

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
  for (let depth = 0; m && depth < 6; depth++) {
    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message ||
      m.deviceSentMessage?.message ||
      m.protocolMessage?.editedMessage ||
      m.editedMessage?.message ||
      null;
    if (!inner) break;
    m = inner;
  }
  return m || {};
}

function extractText(message) {
  if (!message) return "";
  const m = unwrapMessage(message);
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.templateButtonReplyMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    m.interactiveResponseMessage?.body?.text ||
    (m.pollCreationMessage?.name ? "[Polling] " + m.pollCreationMessage.name : "") ||
    (m.reactionMessage?.text ? "[Reaksi] " + m.reactionMessage.text : "") ||
    (m.imageMessage ? "[Foto]" : "") ||
    (m.videoMessage ? "[Video]" : "") ||
    (m.audioMessage ? "[Pesan suara]" : "") ||
    (m.ptvMessage ? "[Video]" : "") ||
    (m.documentMessage ? "[Dokumen]" : "") ||
    (m.stickerMessage ? "[Stiker]" : "") ||
    (m.locationMessage || m.liveLocationMessage ? "[Lokasi]" : "") ||
    (m.contactMessage || m.contactsArrayMessage ? "[Kontak]" : "") ||
    ""
  );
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
// Alamat lawan bicara dari satu key pesan. Kandidat: remoteJid,
// remoteJidAlt, participant, participantAlt. Alamat akun sendiri
// disaring keluar; yang tersisa adalah lawan bicara. Bila semua
// kandidat alamat sendiri, ini chat ke diri sendiri (selfChat).
// peerJid = alamat pengalamatan percakapan (remoteJid lawan bicara,
// bisa @lid); canonical = JID nomor bila dikenal, untuk nama/identitas.
function peerAddress(acc, key) {
  if (!key) return null;
  learnKeyPairs(acc, key);
  const raw = [key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt]
    .map(normalizeJid).filter(j => j && isPersonalJid(j));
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
    aliases: [...aliases].filter(Boolean), selfChat: false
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
  [key && key.remoteJid, key && key.remoteJidAlt,
   key && key.participant, key && key.participantAlt, jid].forEach(v => {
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
  return [...set].filter(Boolean);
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
    [m.jid, m.peerJid, ...(m.aliases || [])].map(normalizeJid)
      .some(a => a && candidates.has(a)));
  if (!matched.length) return null;
  const all = new Set(candidates);
  matched.forEach(m => [m.jid, m.peerJid, ...(m.aliases || [])].forEach(a => {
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
  const selfConversation = !!(opts && opts.selfChat) ||
    (sorted.length > 0 && sorted.every(m => m.selfChat));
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
// Satu-satunya jalur kirim. Mengembalikan pesan tersimpan berstatus
// "sent" hanya bila Baileys mengembalikan message id; semua kegagalan
// dilempar sebagai SendError agar bubble tampil ⚠, bukan centang.
async function sendWaMessage(acc, rawJid, text, opts) {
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
  const jid = chooseSendJid(acc, known, known.matched, { selfChat });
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

  let sent;
  try {
    sent = await Promise.race([
      acc.sock.sendMessage(jid, { text }),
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
    deliveryStatus: "sent"
  }) || seenIds.get(acc.id + ":" + sentId);
  if (recorded && !recorded.deliveryStatus) recorded.deliveryStatus = "sent";
  logDiag("send-ok", { account: acc.id, destType, jid: maskJid(jid) });
  return recorded;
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
      const existing = seenIds.get(accountId + ":" + u.key.id);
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
function handleWaMessage(accountId, msg, source) {
  const acc = state[accountId];
  if (!acc || !msg || !msg.key) return null;
  acc.stats.lastEventAt = Date.now();
  const peer = peerAddress(acc, msg.key);
  const jid = peer ? peer.canonical : canonicalJid(acc, msg.key);
  if (!jid || jid === "status@broadcast") {
    acc.stats.skipped++;
    return null;
  }
  // Personal satu lawan satu saja: abaikan grup dan saluran.
  if (!isPersonalJid(jid)) {
    acc.stats.skipped++;
    logDiag("skip-nonpersonal", { account: accountId, source, jid: maskJid(jid) });
    return null;
  }
  let text = extractText(msg.message);
  if (!text) {
    // Dekripsi gagal / format masa depan: tetap tampilkan placeholder
    // agar percakapannya terlihat, bukan hilang tanpa jejak.
    const stub = msg.messageStubType;
    if (stub === 2 || stub === 3) text = PLACEHOLDER_TEXT;
    else {
      acc.stats.skipped++;
      logDiag("skip-empty", {
        account: accountId, source, jid: maskJid(jid),
        keys: msg.message ? Object.keys(msg.message).slice(0, 6) : []
      });
      return null;
    }
  }
  const ts = timestampMs(msg.messageTimestamp);
  const pushName = msg.pushName || acc.contactNames[jid] ||
    (peer && acc.contactNames[peer.peerJid]) || null;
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
    pushName: msg.key.fromMe ? null : pushName,
    deliveryStatus: msg.key.fromMe ? deliveryStatusOf(msg.status) : null
  });
  if (recorded) {
    if (source === "history") acc.stats.imported++;
    else acc.stats.received++;
    acc.stats.lastMessageAt = Date.now();
    logDiag("message", {
      account: accountId, source, jid: maskJid(jid),
      fromMe: !!msg.key.fromMe, seq: recorded.seq
    });
  }
  return recorded;
}

// Nama kontak dari history sync / event kontak, agar pengirim yang
// belum pernah chat live tetap tampil dengan nama, bukan nomor.
function rememberContacts(acc, contacts) {
  (contacts || []).forEach(c => {
    if (!c || !c.id) return;
    const jid = normalizeJid(c.id);
    if (!jid) return;
    if (c.lid && jid.endsWith("@s.whatsapp.net")) {
      learnLidPn(acc, c.lid, jid);
    }
    const name = c.name || c.notify || c.verifiedName;
    if (name) acc.contactNames[jid] = name;
  });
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
    auth: authState,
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

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    // notify = live, append = offline/dari HP sendiri. Keduanya masuk.
    for (const msg of messages || []) {
      try {
        handleWaMessage(accountId, msg, type || "notify");
      } catch (e) {
        acc.stats.skipped++;
        logDiag("message-error", { account: accountId, error: String(e && e.message || e) });
      }
    }
  });

  // Percakapan yang sudah ada sebelum pairing / saat bridge mati
  // tiba lewat history sync, BUKAN messages.upsert. Tanpa handler ini
  // Inbox tetap kosong meski akun terhubung dan chat sudah dibalas.
  sock.ev.on("messaging-history.set", ({ messages, contacts, lidPnMappings, syncType }) => {
    try {
      (lidPnMappings || []).forEach(m => {
        if (m && m.lid && m.pn) learnLidPn(acc, m.lid, m.pn);
      });
      rememberContacts(acc, contacts);
      const sorted = (messages || []).slice().sort(
        (a, b) => timestampMs(b.messageTimestamp) - timestampMs(a.messageTimestamp)
      );
      let imported = 0;
      for (const msg of sorted.slice(0, MAX_HISTORY_IMPORT)) {
        try {
          if (handleWaMessage(accountId, msg, "history")) imported++;
        } catch (e) { acc.stats.skipped++; }
      }
      logDiag("history-sync", {
        account: accountId, syncType, offered: (messages || []).length, imported
      });
    } catch (e) {
      logDiag("history-error", { account: accountId, error: String(e && e.message || e) });
    }
  });

  // Status centang pesan keluar: terkirim/diterima/dibaca/gagal.
  sock.ev.on("messages.update", updates => {
    try { applyMessageUpdates(accountId, updates); } catch (e) { /* abaikan */ }
  });

  sock.ev.on("contacts.upsert", contacts => rememberContacts(acc, contacts));
  sock.ev.on("contacts.update", contacts => rememberContacts(acc, contacts));
  sock.ev.on("lid-mapping.update", mapping => {
    if (mapping && mapping.lid && mapping.pn) learnLidPn(acc, mapping.lid, mapping.pn);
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
    hasSession: hasSavedSession(acc.id),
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
      return sendJson(res, 200, {
        ok: true, app: "ChatgenZ WA bridge", depsReady: !!baileys,
        version: BRIDGE_VERSION, seq: history.seq,
        storedMessages: history.messages.length
      });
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
      try {
        const recorded = await sendWaMessage(acc, body.jid, text,
          { selfChat: body.selfChat === true });
        return sendJson(res, 200, { ok: true, message: recorded, seq: history.seq });
      } catch (e) {
        return sendJson(res, e.httpCode || 502, {
          ok: false, error: String(e && e.message || e), code: e.code || "send-failed"
        });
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
  handleWaMessage, rememberContacts, recordMessage, publicAccount,
  sendWaMessage, chooseSendJid, plausiblePnJid, socketReady,
  isOwnJid, rememberOwnIdentity, peerAddress, learnLidPn, distinctPeerGroups,
  deliveryStatusOf, applyMessageUpdates, SendError,
  state, history, server, PLACEHOLDER_TEXT, BRIDGE_VERSION
};
