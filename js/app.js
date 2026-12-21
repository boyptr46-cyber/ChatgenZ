// ChatgenZ Omnichannel — dashboard inbox banyak saluran.
// WhatsApp tersambung asli ke akun pribadi lewat jembatan lokal
// (wa/bridge.js); saluran lain masih tampilan contoh.
(function () {
  "use strict";

  const app = document.getElementById("app");
  const chatList = document.getElementById("chatList");
  const searchInput = document.getElementById("searchInput");
  const messagesEl = document.getElementById("messages");
  const chatAvatar = document.getElementById("chatAvatar");
  const chatName = document.getElementById("chatName");
  const chatStatus = document.getElementById("chatStatus");
  const chatUA = document.getElementById("chatUA");
  const messageInput = document.getElementById("messageInput");
  const sendBtn = document.getElementById("sendBtn");
  const backBtn = document.getElementById("backBtn");
  const emojiBtn = document.getElementById("emojiBtn");
  const emojiPicker = document.getElementById("emojiPicker");
  const editBanner = document.getElementById("editBanner");
  const cancelEditBtn = document.getElementById("cancelEditBtn");
  const sidebarMenuBtn = document.getElementById("sidebarMenuBtn");
  const chatMenuBtn = document.getElementById("chatMenuBtn");
  const newChatBtn = document.getElementById("newChatBtn");
  const modalOverlay = document.getElementById("modalOverlay");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const channelFiltersEl = document.getElementById("channelFilters");
  const inboxStats = document.getElementById("inboxStats");
  const chatChannel = document.getElementById("chatChannel");
  const infoBody = document.getElementById("infoBody");
  const accountFiltersEl = document.getElementById("accountFilters");
  const waAccountsBtn = document.getElementById("waAccountsBtn");
  const waAccountsStatus = document.getElementById("waAccountsStatus");
  const phoneAccessBtn = document.getElementById("phoneAccessBtn");
  const manageChannelsBtn = document.getElementById("manageChannelsBtn");
  const aiChatBtn = document.getElementById("aiChatBtn");
  const aiSettingsBtn = document.getElementById("aiSettingsBtn");
  const desktopModeBtn = document.getElementById("desktopModeBtn");
  const viewportMeta = document.getElementById("viewportMeta");
  const waWebBtn = document.getElementById("waWebBtn");
  const waWebHome = document.getElementById("waWebHome");
  const waWebHomeTitle = document.getElementById("waWebHomeTitle");
  const waWebHomeText = document.getElementById("waWebHomeText");
  const waWebHomeStatus = document.getElementById("waWebHomeStatus");
  const waWebWindowBtn = document.getElementById("waWebWindowBtn");
  const waWebBackBtn = document.getElementById("waWebBackBtn");
  const attachBtn = document.getElementById("attachBtn");
  const fileInput = document.getElementById("fileInput");
  const voiceBtn = document.getElementById("voiceBtn");
  const aiDraftBtn = document.getElementById("aiDraftBtn");
  const quoteBanner = document.getElementById("quoteBanner");
  const quoteBannerText = document.getElementById("quoteBannerText");
  const cancelQuoteBtn = document.getElementById("cancelQuoteBtn");

  let activeId = null;
  let activeChannel = "all"; // filter saluran: all/whatsapp/instagram/facebook/telegram/email/livechat
  let activeAccount = "all"; // filter akun WhatsApp: all atau id akun
  let omniSeeded = false;
  let editingMsg = null;
  let quotingMsg = null;
  const waPresences = new Map(); // accountId:jid -> presence, tidak disimpan
  let typingTimer = null;
  let lastTypingSentAt = 0;
  // Percakapan yang dihapus menunggu di sini, bisa dipulihkan satu per satu.
  const deletedChats = [];

  // ---------- Mode desktop (tampilan lebar seperti PC di HP) ----------
  const DESKTOP_MODE_KEY = "chatgenz_desktop_mode_v1";
  function desktopModeOn() {
    try { return localStorage.getItem(DESKTOP_MODE_KEY) === "1"; }
    catch (e) { return document.documentElement.classList.contains("desktop-mode"); }
  }
  function applyDesktopMode(on) {
    if (viewportMeta) {
      viewportMeta.setAttribute("content",
        on ? "width=1280" : "width=device-width, initial-scale=1.0");
    }
    document.documentElement.classList.toggle("desktop-mode", on);
    if (desktopModeBtn) {
      desktopModeBtn.textContent = "🖥️ Mode desktop: " + (on ? "Nyala" : "Mati");
      desktopModeBtn.setAttribute("aria-pressed", on ? "true" : "false");
      desktopModeBtn.classList.toggle("on", on);
    }
  }
  applyDesktopMode(desktopModeOn());
  if (desktopModeBtn) desktopModeBtn.addEventListener("click", () => {
    const on = !desktopModeOn();
    try { localStorage.setItem(DESKTOP_MODE_KEY, on ? "1" : "0"); } catch (e) { /* abaikan */ }
    applyDesktopMode(on);
  });

  // ---------- WhatsApp Web resmi berdampingan ----------
  // WhatsApp memblokir penempelan iframe sehingga panel di dalam
  // dashboard selalu kosong. Cara yang benar-benar bekerja: klik
  // nama akun / tombol WhatsApp Web resmi langsung membuka
  // WhatsApp Web resmi di jendela separuh layar kanan, dashboard
  // tetap di kiri. Jendela diberi nama tetap agar login yang
  // tersimpan di browser ini dipakai lagi (satu akun saja; klik
  // nama akun lain tidak mengganti akun WhatsApp Web-nya).
  // Tab/jendela yang sudah terbuka dipakai ulang: referensinya
  // disimpan dan klik berikutnya hanya memfokuskan tab yang sama,
  // tidak memanggil window.open lagi yang menumpuk tab baru.
  // Nama tetap "chatgenzWaWeb" jadi cadangan setelah dashboard
  // dimuat ulang (referensi hilang) agar browser memakai tab sama.
  // Jangan pakai noopener: itu memutus hubungan dan memaksa tab baru.
  let waWebAccount = null;
  let waWebWindow = null;
  function showWaWebHome(accountName) {
    app.classList.remove("ai-open", "chat-open");
    if (waWebHome) waWebHome.hidden = false;
    if (accountName) waWebAccount = accountName;
    if (waWebHomeTitle) {
      waWebHomeTitle.textContent = "WhatsApp Web resmi" +
        (waWebAccount ? " — " + waWebAccount : "");
    }
    if (waWebHomeText) {
      waWebHomeText.textContent = waWebAccount
        ? "WhatsApp Web resmi dibuka berdampingan untuk akun " +
          waWebAccount + ". Bila belum login, scan QR nomor " +
          waWebAccount + " di sana. Login tersimpan di browser ini, " +
          "satu akun saja."
        : "Klik nama akun WhatsApp di kiri atau tombol di bawah: " +
          "WhatsApp Web resmi terbuka berdampingan separuh layar " +
          "kanan, dashboard tetap di kiri.";
    }
  }
  function waWebStatus(text) {
    if (waWebHomeStatus) waWebHomeStatus.textContent = text;
  }
  function openWaWebSideBySide(accountName) {
    showWaWebHome(accountName || null);
    const isAndroid = /Android/i.test(navigator.userAgent || "");
    // Sudah terbuka: fokuskan tab/jendela yang sama, jangan buka baru.
    if (waWebWindow && !waWebWindow.closed) {
      try { waWebWindow.focus(); } catch (e) { /* abaikan */ }
      waWebStatus(isAndroid
        ? "✓ WhatsApp Web resmi sudah terbuka di tab yang sama. Balik ke dashboard: tekan ikon tab (kotak berisi angka) di Chrome, lalu pilih tab ChatgenZ."
        : "✓ WhatsApp Web resmi sudah terbuka di jendela yang sama di kanan. Dashboard tetap di kiri.");
      return;
    }
    waWebWindow = null;
    const availW = (window.screen && window.screen.availWidth) || window.innerWidth || 1200;
    const availH = (window.screen && window.screen.availHeight) || window.innerHeight || 800;
    let win = null;
    if (isAndroid) {
      // Android: browser tidak mengizinkan jendela separuh layar
      // dari halaman web; cara terbaik yang tersedia adalah satu
      // tab bernama tetap di sebelah tab dashboard ini.
      win = window.open("https://web.whatsapp.com", "chatgenzWaWeb");
    } else {
      const w = Math.max(420, Math.floor(availW / 2));
      win = window.open("https://web.whatsapp.com", "chatgenzWaWeb",
        "popup=yes,width=" + w + ",height=" + availH +
        ",left=" + Math.max(0, availW - w) + ",top=0");
    }
    if (win) {
      waWebWindow = win;
      try { win.focus(); } catch (e) { /* abaikan */ }
      if (waWebWindowBtn) {
        waWebWindowBtn.textContent = "Fokus ke tab WhatsApp Web yang sama ↗";
      }
      waWebStatus(isAndroid
        ? "✓ WhatsApp Web resmi terbuka di satu tab sebelah. Klik lagi tidak membuka tab baru. Balik ke dashboard: tekan ikon tab (kotak berisi angka) di Chrome, lalu pilih tab ChatgenZ. Bila Chrome tetap membuat tab baru, tutup tab WhatsApp Web yang berlebih dan sisakan satu."
        : "✓ WhatsApp Web resmi terbuka berdampingan di kanan. Klik lagi hanya memfokuskan jendela yang sama, tidak membuka yang baru. Dashboard tetap di kiri.");
    } else {
      waWebStatus(
        "⚠ Jendela diblokir browser. Izinkan pop-up untuk halaman ini, lalu klik lagi.");
    }
  }
  function backToDashboard() {
    showWaWebHome(null);
    try { window.focus(); } catch (e) { /* abaikan */ }
    const isAndroid = /Android/i.test(navigator.userAgent || "");
    waWebStatus(isAndroid
      ? "✓ Ini dashboard ChatgenZ. WhatsApp Web resmi ada di tab sebelah: tekan ikon tab (kotak berisi angka) di Chrome untuk pindah, dan pilih tab ChatgenZ untuk balik ke sini."
      : "✓ Ini dashboard ChatgenZ. WhatsApp Web resmi tetap di jendela kanan; klik nama akun untuk memfokuskannya lagi.");
    if (waWebHome) {
      try { waWebHome.scrollIntoView({ block: "start" }); } catch (e) { /* abaikan */ }
    }
  }
  if (waWebBtn) waWebBtn.addEventListener("click", () => openWaWebSideBySide(null));
  if (waWebWindowBtn) waWebWindowBtn.addEventListener("click", () => openWaWebSideBySide(null));
  if (waWebBackBtn) waWebBackBtn.addEventListener("click", backToDashboard);
  // ---------- Akun WhatsApp asli ----------
  // Bawaan Marketing/Desain/Toko/Engineer, bisa diedit namanya,
  // ditambah, dan dihapus dari panel Akun WhatsApp. Daftar resmi
  // tersimpan persisten di bridge lokal (data/wa-accounts.json);
  // salinan di localStorage agar filter tetap tampil saat bridge mati.
  const WA_ACCOUNTS_KEY = "chatgenz_wa_accounts_v1";
  let WA_ACCOUNTS = loadWaAccountsCache();
  function loadWaAccountsCache() {
    try {
      const parsed = JSON.parse(localStorage.getItem(WA_ACCOUNTS_KEY) || "null");
      if (Array.isArray(parsed) && parsed.length &&
          parsed.every(a => a && a.id && a.name)) {
        return parsed.map(a => ({ id: String(a.id), name: String(a.name),
          phone: a.phone ? String(a.phone) : null,
          ownJids: Array.isArray(a.ownJids) ? a.ownJids.map(String) : [],
          manualPeer: a.manualPeer || null }));
      }
    } catch (e) { /* pakai bawaan */ }
    return [
      { id: "marketing", name: "Marketing" },
      { id: "desain", name: "Desain" },
      { id: "toko", name: "Toko" },
      { id: "engineer", name: "Engineer" }
    ];
  }
  // Samakan daftar akun + label chat dengan nama terbaru dari bridge.
  function syncWaAccounts(accounts) {
    if (!Array.isArray(accounts) || !accounts.length) return;
    const next = accounts.map(a => ({
      id: a.id, name: a.name, phone: a.phone || null,
      ownJids: Array.isArray(a.ownJids) ? a.ownJids : [],
      manualPeer: a.manualPeer || null
    }));
    const listChanged = JSON.stringify(next) !== JSON.stringify(WA_ACCOUNTS);
    WA_ACCOUNTS = next;
    try { localStorage.setItem(WA_ACCOUNTS_KEY, JSON.stringify(WA_ACCOUNTS)); } catch (e) { /* abaikan */ }
    if (activeAccount !== "all" && !WA_ACCOUNTS.some(a => a.id === activeAccount)) {
      activeAccount = "all";
    }
    let changed = false;
    CONTACTS.concat(deletedChats).forEach(c => {
      if (!c.waAccountId) return;
      const def = WA_ACCOUNTS.find(a => a.id === c.waAccountId);
      if (def && c.waAccountName !== def.name) {
        c.waAccountName = def.name;
        c.status = "WhatsApp · " + def.name;
        c.tag = def.name;
        changed = true;
      }
      // Perbaikan identitas: alias alamat sendiri dibuang dari chat
      // lawan bicara, dan waPeerJid yang menunjuk nomor sendiri
      // diganti alias lawan bicara bila ada. Tanpa ini kontak lama
      // di localStorage tetap salah alamat walau bridge sudah benar.
      if (c.waJid && !c.waSelfChat) {
        const own = ownWaJids(c.waAccountId);
        if (own.size) {
          const before = JSON.stringify(c.waAliases || []);
          c.waAliases = (c.waAliases || []).filter(a => !own.has(normalizeWaJid(a)));
          if (JSON.stringify(c.waAliases) !== before) changed = true;
          if (c.waPeerJid && own.has(normalizeWaJid(c.waPeerJid))) {
            c.waPeerJid = c.waAliases[0] || null;
            changed = true;
          }
          if (c.waJid && own.has(normalizeWaJid(c.waJid)) && c.waAliases.length) {
            c.waJid = c.waAliases.find(a => a.endsWith("@s.whatsapp.net")) || c.waAliases[0];
            changed = true;
          }
        }
      }
    });
    if (changed) {
      saveData();
      const contact = activeContact();
      if (contact) { renderInfo(contact); }
    }
    if (listChanged || changed) renderChatList(searchInput.value);
  }
  const WA_STATUS_LABEL = {
    "belum-login": "Belum login",
    "menunggu-qr": "Menunggu scan QR",
    "menghubungkan": "Menghubungkan…",
    "terhubung": "Terhubung",
    "terputus": "Terputus"
  };
  let waAccountsState = [];
  let waLastSeq = 0;
  let waPollStarted = false;

  function waFetch(path, options) {
    options = options || {};
    options.headers = Object.assign({ "X-ChatgenZ-WA": "1" }, options.headers || {});
    options.cache = "no-store";
    return fetch("__chatgenz/wa" + path, options).then(r =>
      r.json().catch(() => ({})).then(data => {
        if (!r.ok || data.ok === false) {
          throw new Error(data.error || ("HTTP " + r.status));
        }
        return data;
      })
    );
  }


  // ---------- Saluran omnichannel ----------
  // Ikon SVG kecil buatan sendiri (konstan aman), warna khas tiap saluran.
  const CHANNELS = {
    whatsapp:  { label: "WhatsApp", color: "#25d366",
      icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>' },
    instagram: { label: "Instagram", color: "#e1306c",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none"/></svg>' },
    facebook:  { label: "Facebook Messenger", short: "Messenger", color: "#0084ff",
      icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/></svg>' },
    telegram:  { label: "Telegram", color: "#229ed9",
      icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.4 18.8 19.1c-.23 1.03-.85 1.28-1.72.8l-4.76-3.51-2.3 2.21c-.25.26-.47.47-.96.47l.35-4.97 9.05-8.18c.39-.35-.09-.54-.61-.19L7.6 12.95l-4.82-1.51c-1.05-.33-1.07-1.05.22-1.55L21.01 2.6c.87-.32 1.63.2 1.35 1.54z"/></svg>' },
    email:     { label: "Email", color: "#ea4335",
      icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>' },
    livechat:  { label: "Live Chat", color: "#7c3aed",
      icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" opacity=".28"/><circle cx="7.5" cy="10.5" r="1.6"/><circle cx="12" cy="10.5" r="1.6"/><circle cx="16.5" cy="10.5" r="1.6"/></svg>' }
    ,
    ai:        { label: "AI", color: "#7c3aed",
      icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2zm7 11l.9 2.6L22.5 16.5l-2.6.9L19 20l-.9-2.6-2.6-.9 2.6-.9L19 13zM5 15l.7 2L7.7 17.7 5.7 18.4 5 20.4l-.7-2-2-.7 2-.7L5 15z"/></svg>' }
  };
  // Saluran yang tampil di rail bisa ditambah/dihapus Noah seperlunya.
  // Menyembunyikan saluran hanya mengubah tampilan; akun dan chat
  // WhatsApp tidak pernah ikut terhapus. Pilihan tersimpan lokal.
  const CHANNELS_KEY = "chatgenz_channels_v1";
  let visibleChannels = ["whatsapp"];
  let customChannels = {};
  function loadChannelPrefs() {
    try {
      const data = JSON.parse(localStorage.getItem(CHANNELS_KEY) || "null");
      if (data && Array.isArray(data.visible)) {
        visibleChannels = data.visible.filter(k => typeof k === "string");
      }
      if (data && data.custom && typeof data.custom === "object") {
        customChannels = data.custom;
        Object.entries(customChannels).forEach(([key, def]) => {
          if (def && def.label) {
            CHANNELS[key] = {
              label: String(def.label).slice(0, 40),
              color: String(def.color || "#607d8b"),
              emoji: String(def.emoji || "💬").slice(0, 8),
              icon: ""
            };
          }
        });
      }
    } catch (e) { /* pakai bawaan */ }
    visibleChannels = visibleChannels.filter(k => CHANNELS[k] && k !== "ai");
    if (!visibleChannels.length) visibleChannels = ["whatsapp"];
  }
  function saveChannelPrefs() {
    try {
      localStorage.setItem(CHANNELS_KEY, JSON.stringify({
        visible: visibleChannels, custom: customChannels
      }));
    } catch (e) { /* abaikan */ }
  }
  loadChannelPrefs();
  const CHANNEL_KEYS = Object.keys(CHANNELS).filter(k => k !== "ai");
  function visibleChannelKeys() {
    return visibleChannels.filter(k => CHANNELS[k]);
  }
  function channelOf(contact) {
    return CHANNELS[contact && contact.channel] ? contact.channel : "whatsapp";
  }
  function channelLabel(contact) { return CHANNELS[channelOf(contact)].label; }
  function channelIconEl(key, className) {
    const span = document.createElement("span");
    span.className = className || "channel-icon";
    span.style.background = CHANNELS[key].color;
    if (CHANNELS[key].icon) span.innerHTML = CHANNELS[key].icon;
    else span.textContent = CHANNELS[key].emoji || "💬";
    span.title = CHANNELS[key].label;
    return span;
  }
  function channelChipEl(contact) {
    const key = channelOf(contact);
    const chip = document.createElement("span");
    chip.className = "channel-chip";
    chip.style.background = CHANNELS[key].color;
    const icon = document.createElement("span");
    icon.className = "channel-chip-icon";
    if (CHANNELS[key].icon) icon.innerHTML = CHANNELS[key].icon;
    else icon.textContent = CHANNELS[key].emoji || "💬";
    chip.append(icon, document.createTextNode(CHANNELS[key].short || CHANNELS[key].label));
    return chip;
  }
  function unreadOf(key) {
    return CONTACTS.filter(c => key === "all" || channelOf(c) === key)
      .reduce((sum, c) => sum + (c.unread || 0), 0);
  }
  function renderChannelFilters() {
    if (!channelFiltersEl) return;
    channelFiltersEl.innerHTML = "";
    if (activeChannel !== "all" && !visibleChannelKeys().includes(activeChannel)) {
      activeChannel = "all";
    }
    const items = [{ key: "all", label: "Semua saluran" }]
      .concat(visibleChannelKeys().map(k => ({ key: k, label: CHANNELS[k].label })));
    items.forEach(it => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "channel-filter" + (activeChannel === it.key ? " active" : "");
      btn.setAttribute("aria-pressed", activeChannel === it.key ? "true" : "false");
      if (it.key === "all") {
        const icon = document.createElement("span");
        icon.className = "channel-icon channel-icon-all";
        icon.textContent = "🗂️";
        btn.appendChild(icon);
      } else {
        btn.appendChild(channelIconEl(it.key));
      }
      const label = document.createElement("span");
      label.className = "channel-filter-label";
      label.textContent = it.label;
      btn.appendChild(label);
      const count = it.key === "all"
        ? CONTACTS.filter(c => c.aiChat || c.waJid ||
            visibleChannelKeys().includes(channelOf(c))).length
        : CONTACTS.filter(c => channelOf(c) === it.key).length;
      const countEl = document.createElement("span");
      countEl.className = "channel-filter-count";
      countEl.textContent = count;
      btn.appendChild(countEl);
      const unread = unreadOf(it.key);
      if (unread) {
        const badge = document.createElement("span");
        badge.className = "badge channel-filter-badge";
        badge.textContent = unread;
        btn.appendChild(badge);
      }
      btn.addEventListener("click", () => {
        activeChannel = it.key;
        renderChatList(searchInput.value);
      });
      channelFiltersEl.appendChild(btn);
    });
    if (inboxStats) {
      const shown = activeChannel === "all"
        ? CONTACTS.filter(c => c.aiChat || c.waJid ||
            visibleChannelKeys().includes(channelOf(c)))
        : CONTACTS.filter(c => channelOf(c) === activeChannel);
      const label = activeChannel === "all" ? "Semua saluran" : CHANNELS[activeChannel].label;
      inboxStats.textContent = label + " · " + shown.length + " percakapan · " +
        unreadOf(activeChannel) + " belum dibaca";
    }
    renderAccountFilters();
  }

  // Filter per akun WhatsApp, terpisah
  // dari filter saluran. Chat non-WhatsApp hanya tampil di "Semua akun".
  function renderAccountFilters() {
    if (!accountFiltersEl) return;
    accountFiltersEl.innerHTML = "";
    const items = [{ id: "all", name: "Semua akun WA" }].concat(WA_ACCOUNTS);
    items.forEach(it => {
      // Baris akun: ikon filter akun itu; nama akun langsung
      // membuka WhatsApp Web resmi berdampingan.
      const row = document.createElement("div");
      row.className = "channel-filter account-filter-row" +
        (activeAccount === it.id ? " active" : "");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "account-filter-btn";
      btn.setAttribute("aria-pressed", activeAccount === it.id ? "true" : "false");
      btn.title = "Tampilkan chat akun " + it.name + " di Inbox";
      btn.setAttribute("aria-label", "Filter chat akun " + it.name);
      const icon = document.createElement("span");
      icon.className = "channel-icon";
      icon.style.background = "#128c7e";
      icon.textContent = it.id === "all" ? "📱" : it.name[0];
      btn.appendChild(icon);
      btn.addEventListener("click", () => {
        activeAccount = it.id;
        if (it.id !== "all") activeChannel = "whatsapp";
        renderChatList(searchInput.value);
      });
      row.appendChild(btn);
      const label = document.createElement("button");
      label.type = "button";
      label.className = "channel-filter-label account-filter-label-btn";
      label.textContent = it.name;
      label.title = it.id === "all"
        ? "Buka WhatsApp Web resmi berdampingan"
        : "Buka WhatsApp Web resmi akun " + it.name + " berdampingan";
      label.setAttribute("aria-pressed", activeAccount === it.id ? "true" : "false");
      label.addEventListener("click", () => {
        activeAccount = it.id;
        if (it.id !== "all") activeChannel = "whatsapp";
        renderChatList(searchInput.value);
        openWaWebSideBySide(it.id === "all" ? null : it.name);
      });
      row.appendChild(label);
      const chats = CONTACTS.filter(c => c.waAccountId && (it.id === "all" || c.waAccountId === it.id));
      const countEl = document.createElement("span");
      countEl.className = "channel-filter-count";
      countEl.textContent = chats.length;
      row.appendChild(countEl);
      const unread = chats.reduce((sum, c) => sum + (c.unread || 0), 0);
      if (unread) {
        const badge = document.createElement("span");
        badge.className = "badge channel-filter-badge";
        badge.textContent = unread;
        row.appendChild(badge);
      }
      accountFiltersEl.appendChild(row);
    });
  }

  // ---------- Profil User Agent Chrome ----------
  // Tiap kontak/chat mendapat profil UA Chrome sendiri yang berbeda,
  // tersimpan bersama data chat (localStorage) dan tidak berubah-ubah.
  const UA_PROFILES = [
    { label: "Chrome 131 · Windows", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" },
    { label: "Chrome 130 · Windows", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" },
    { label: "Chrome 129 · Windows", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36" },
    { label: "Chrome 131 · macOS", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" },
    { label: "Chrome 128 · macOS", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36" },
    { label: "Chrome 130 · Linux", ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" },
    { label: "Chrome 131 · Android", ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36" },
    { label: "Chrome 130 · Android", ua: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.86 Mobile Safari/537.36" },
    { label: "Chrome 129 · Android", ua: "Mozilla/5.0 (Linux; Android 13; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.6668.100 Mobile Safari/537.36" },
    { label: "Chrome 131 · iPhone", ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1" },
    { label: "Chrome 128 · iPhone", ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0.6613.92 Mobile/15E148 Safari/604.1" },
    { label: "Chrome 130 · ChromeOS", ua: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" }
  ];

  function uaProfileByUa(ua) {
    return UA_PROFILES.find(p => p.ua === ua) || null;
  }
  function uaLabel(contact) {
    if (!contact) return "";
    if (contact.uaLabel) return contact.uaLabel;
    const p = uaProfileByUa(contact.userAgent);
    return p ? p.label : "";
  }
  // Otomatis: pilih profil yang belum dipakai kontak lain; bila semua
  // sudah dipakai, pilih yang paling jarang dipakai agar tetap menyebar.
  function nextAutoUA() {
    const used = {};
    CONTACTS.concat(deletedChats).forEach(c => {
      if (c.userAgent) used[c.userAgent] = (used[c.userAgent] || 0) + 1;
    });
    let best = UA_PROFILES[0];
    UA_PROFILES.forEach(p => {
      if ((used[p.ua] || 0) < (used[best.ua] || 0)) best = p;
    });
    return best;
  }
  function ensureUA(contact) {
    if (!contact.userAgent) {
      const p = nextAutoUA();
      contact.userAgent = p.ua;
      contact.uaLabel = p.label;
    } else if (!contact.uaLabel) {
      const p = uaProfileByUa(contact.userAgent);
      contact.uaLabel = p ? p.label : "Chrome · profil khusus";
    }
    return contact;
  }

  // ---------- Penyimpanan persisten (localStorage) ----------
  // Kontak, pesan, chat terhapus, dan User Agent tiap chat tersimpan di
  // browser, jadi tetap ada dan sama setelah refresh / dibuka lagi.
  const STORAGE_KEY = "chatgenz_data_v1";
  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        contacts: CONTACTS,
        deletedChats: deletedChats,
        omniSeeded: omniSeeded
      }));
    } catch (e) { /* penyimpanan penuh/diblokir: aplikasi tetap jalan */ }
  }
  function loadData() {
    // Data contoh omnichannel dari data.js, sebelum ditimpa data tersimpan.
    const seedContacts = CONTACTS.slice();
    let hadSaved = false;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        hadSaved = true;
        const data = JSON.parse(raw);
        omniSeeded = !!data.omniSeeded;
        if (Array.isArray(data.contacts)) {
          CONTACTS.length = 0;
          data.contacts.forEach(c => { if (c && c.name) CONTACTS.push(c); });
        }
        if (Array.isArray(data.deletedChats)) {
          deletedChats.length = 0;
          data.deletedChats.forEach(c => { if (c && c.name) deletedChats.push(c); });
        }
      }
    } catch (e) { /* data rusak: mulai dari keadaan awal */ }
    if (!omniSeeded) {
      // Pertama kali versi omnichannel dibuka: gabungkan data contoh
      // tanpa menghapus kontak lama buatan pengguna.
      const known = new Set(CONTACTS.concat(deletedChats).map(c => c.id));
      const fresh = seedContacts.filter(c => !known.has(c.id));
      if (hadSaved && fresh.length) CONTACTS.unshift.apply(CONTACTS, fresh);
      omniSeeded = true;
    }
    // Kontak lama yang belum punya UA diberi profil berbeda, lalu disimpan.
    let changed = false;
    CONTACTS.concat(deletedChats).forEach(c => {
      if (!Array.isArray(c.messages)) c.messages = [];
      if (!CHANNELS[c.channel]) { c.channel = "whatsapp"; changed = true; }
      if (!c.userAgent) { ensureUA(c); changed = true; }
      else if (!c.uaLabel) { ensureUA(c); changed = true; }
    });
    ensureAiContact();
    saveData();
  }


  // Chat AI khusus seperti Meta AI di WhatsApp Web tampilannya, tetapi
  // isinya asisten AI pilihan Noah sendiri (kunci API di Pengaturan AI).
  function ensureAiContact() {
    let contact = CONTACTS.find(c => c.aiChat) ||
      deletedChats.find(c => c.aiChat);
    if (contact) {
      const di = deletedChats.indexOf(contact);
      if (di !== -1) { deletedChats.splice(di, 1); CONTACTS.unshift(contact); }
      contact.channel = "ai";
      return contact;
    }
    contact = {
      id: "ai-assistant",
      name: "Chat AI",
      color: "#7c3aed",
      status: "Asisten AI · tanya apa saja",
      channel: "ai",
      tag: "AI",
      aiChat: true,
      unread: 0,
      messages: [{
        from: "them",
        text: "Halo Noah, aku asisten AI di dashboard ini. Tanya apa saja. " +
          "Kalau kunci AI belum diisi, buka ⚙️ Pengaturan AI di kiri, " +
          "isi kunci API penyedia AI kamu, lalu simpan.",
        time: nowTime(), date: "Hari ini", read: true
      }]
    };
    ensureUA(contact);
    CONTACTS.unshift(contact);
    return contact;
  }
  function initials(name) {
    // Nama kontak WhatsApp bisa hanya nomor telepon (tanpa huruf).
    // Dulu itu membuat render daftar chat berhenti di tengah: hitungan
    // percakapan tampil, tetapi daftarnya kosong sama sekali.
    const text = String(name || "");
    const words = text.replace(/[^\p{L}\s]/gu, "").trim().split(/\s+/)
      .filter(Boolean);
    if (words.length) {
      return words.slice(0, 2).map(w => w[0].toUpperCase()).join("");
    }
    const digit = text.replace(/\D/g, "");
    return digit ? digit.slice(-2) : "?";
  }

  function nowTime() {
    const d = new Date();
    return String(d.getHours()).padStart(2, "0") + "." + String(d.getMinutes()).padStart(2, "0");
  }

  function lastMessage(contact) {
    return contact.messages[contact.messages.length - 1];
  }

  function previewText(msg) {
    if (!msg) return "Mulai chat baru…";
    if (msg.deleted) return "🚫 Pesan ini telah dihapus";
    if (msg.failed) return "⚠ Gagal terkirim: " + msg.text;
    if (msg.pending) return "🕐 Mengirim: " + msg.text;
    const mediaLabel = msg.media && msg.media.label;
    const body = mediaLabel && (!msg.text || msg.text === mediaLabel)
      ? mediaLabel : msg.text;
    return (msg.from === "me" ? "✓✓ " : "") + body;
  }

  function renderChatList(filter) {
    renderChannelFilters();
    const q = (filter || "").trim().toLowerCase();
    chatList.innerHTML = "";
    const visible = CONTACTS.filter(c =>
      (activeChannel === "all"
        ? (c.aiChat || c.waJid || visibleChannelKeys().includes(channelOf(c)))
        : channelOf(c) === activeChannel) &&
      (activeAccount === "all" || c.waAccountId === activeAccount) &&
      (!q || c.name.toLowerCase().includes(q) ||
      (c.waAccountName || "").toLowerCase().includes(q) ||
      previewText(lastMessage(c)).toLowerCase().includes(q) ||
      channelLabel(c).toLowerCase().includes(q) ||
      uaLabel(c).toLowerCase().includes(q)));

    if (!visible.length) {
      chatList.innerHTML = CONTACTS.length
        ? '<div class="empty-list">Tidak ada chat yang cocok di saluran ini.</div>'
        : '<div class="empty-list">Belum ada chat.<br>Tekan tombol hijau <strong>＋ Tambah</strong> di atas untuk menambah kontak, atau buka menu ⋮ → "Chat terhapus" untuk memulihkan.</div>';
      return;
    }

    visible.forEach(contact => {
      const last = lastMessage(contact);
      const item = document.createElement("div");
      item.className = "chat-item" + (contact.id === activeId ? " active" : "");
      item.setAttribute("role", "button");
      item.tabIndex = 0;

      const avatarWrap = document.createElement("div");
      avatarWrap.className = "avatar-wrap";
      const avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.style.background = contact.color;
      avatar.textContent = initials(contact.name);
      avatarWrap.append(avatar, channelIconEl(channelOf(contact), "channel-icon channel-badge"));

      const body = document.createElement("div");
      body.className = "chat-item-body";

      const top = document.createElement("div");
      top.className = "chat-item-top";
      const name = document.createElement("span");
      name.className = "chat-item-name";
      name.textContent = contact.name;
      const time = document.createElement("span");
      time.className = "chat-item-time" + (contact.unread ? " unread" : "");
      time.textContent = last ? last.time : "";
      top.append(name, time);

      const bottom = document.createElement("div");
      bottom.className = "chat-item-bottom";
      const preview = document.createElement("span");
      preview.className = "chat-item-preview" + (last && last.deleted ? " deleted-preview" : "");
      preview.textContent = previewText(last);
      bottom.appendChild(preview);
      if (contact.unread) {
        const badge = document.createElement("span");
        badge.className = "badge";
        badge.textContent = contact.unread;
        bottom.appendChild(badge);
      }

      const delChatBtn = document.createElement("button");
      delChatBtn.type = "button";
      delChatBtn.className = "delete-chat-btn";
      delChatBtn.textContent = "🗑️";
      delChatBtn.title = "Hapus percakapan";
      delChatBtn.setAttribute("aria-label", "Hapus percakapan dengan " + contact.name);
      delChatBtn.addEventListener("click", e => {
        e.stopPropagation();
        deleteConversation(contact);
      });

      const metaLine = document.createElement("div");
      metaLine.className = "chat-item-meta";
      metaLine.appendChild(channelChipEl(contact));
      if (contact.waAccountName) {
        const accChip = document.createElement("span");
        accChip.className = "account-chip";
        accChip.textContent = "📱 " + contact.waAccountName;
        metaLine.appendChild(accChip);
      }
      if (contact.tag) {
        const tag = document.createElement("span");
        tag.className = "chat-tag";
        tag.textContent = contact.tag;
        metaLine.appendChild(tag);
      }
      const uaLine = document.createElement("span");
      uaLine.className = "chat-item-ua";
      uaLine.textContent = "🌐 " + uaLabel(contact);
      uaLine.title = contact.userAgent || "";
      metaLine.appendChild(uaLine);
      body.append(top, bottom, metaLine);
      if (contact.aiChat) delChatBtn.hidden = true;
      item.append(avatarWrap, body, delChatBtn);
      item.addEventListener("click", () => openChat(contact.id));
      item.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openChat(contact.id); }
      });
      chatList.appendChild(item);
    });
  }

  // Linkifikasi aman: teks pengguna selalu masuk lewat textContent,
  // hanya URL http/https/www yang menjadi elemen <a>. Tidak ada innerHTML
  // dari teks pengguna, jadi tidak ada celah XSS.
  function linkifiedText(text) {
    const frag = document.createDocumentFragment();
    const urlRe = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
    let last = 0;
    let match;
    while ((match = urlRe.exec(text)) !== null) {
      let url = match[0];
      // Tanda baca penutup kalimat bukan bagian URL.
      const trail = url.match(/[.,;:!?)\]]+$/);
      if (trail) url = url.slice(0, url.length - trail[0].length);
      if (!url) continue;
      if (match.index > last) {
        frag.appendChild(document.createTextNode(text.slice(last, match.index)));
      }
      const a = document.createElement("a");
      a.href = /^www\./i.test(url) ? "https://" + url : url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = url;
      frag.appendChild(a);
      last = match.index + url.length;
      urlRe.lastIndex = last;
    }
    if (last < text.length) {
      frag.appendChild(document.createTextNode(text.slice(last)));
    }
    return frag;
  }

  function startEdit(msg) {
    editingMsg = msg;
    messageInput.value = msg.text;
    editBanner.hidden = false;
    sendBtn.title = "Simpan edit";
    messageInput.focus();
  }

  function cancelEdit() {
    editingMsg = null;
    messageInput.value = "";
    editBanner.hidden = true;
    sendBtn.title = "Kirim";
  }

  // Hapus pesan gaya WhatsApp: isi diganti penanda "Pesan ini telah dihapus".
  // Teks asli disimpan agar pesan bisa dipulihkan dengan tombol ↩️.
  function deleteMessage(msg, contact) {
    if (msg.deleted) return;
    if (!window.confirm("Hapus pesan ini? Pesan masih bisa dipulihkan dengan tombol ↩️ pada bubble-nya.")) return;
    msg.deletedText = msg.text;
    msg.deletedEdited = !!msg.edited;
    msg.deleted = true;
    msg.text = "";
    msg.edited = false;
    if (editingMsg === msg) cancelEdit();
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
  }

  function restoreMessage(msg, contact) {
    if (!msg.deleted) return;
    msg.text = msg.deletedText || "";
    msg.edited = !!msg.deletedEdited;
    msg.deleted = false;
    delete msg.deletedText;
    delete msg.deletedEdited;
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
  }


  function renderInfo(contact) {
    if (!infoBody) return;
    infoBody.innerHTML = "";
    if (!contact) {
      const empty = document.createElement("div");
      empty.className = "info-empty";
      empty.textContent = "Pilih percakapan untuk melihat detail pelanggan, saluran asal, dan profil User Agent-nya.";
      infoBody.appendChild(empty);
      return;
    }
    const avatar = document.createElement("div");
    avatar.className = "avatar info-avatar";
    avatar.style.background = contact.color;
    avatar.textContent = initials(contact.name);
    const name = document.createElement("div");
    name.className = "info-name";
    name.textContent = contact.name;
    const status = document.createElement("div");
    status.className = "info-status";
    status.textContent = contact.status || "";
    infoBody.append(avatar, name, status);
    const waIn = contact.messages.filter(m => m.from !== "me").length;
    const waOut = contact.messages.filter(m => m.from === "me").length;
    const rows = [
      ["Saluran asal", null],
      ...(contact.waAccountName ? [["Akun WhatsApp", "📱 " + contact.waAccountName]] : []),
      ...(contact.waJid ? [
        ["Jenis chat", contact.waSelfChat ? "⚠ Chat ke diri sendiri" : "Lawan bicara"],
        ["Nomor tujuan", maskedWaDestination(contact)],
        ["Alamat percakapan", maskedWaJid(contact.waJid)],
        ["Alamat lawan bicara", contact.waPeerJid ? maskedWaJid(contact.waPeerJid) : "— belum dikenal"],
        ["Alamat akun sendiri", maskedOwnWa(contact.waAccountId)],
        ["Pesan masuk / keluar", waIn + " / " + waOut],
        ["Sumber pesan terakhir", contact.waLastSource || "—"],
        ["Versi terpasang", installedVersion ? "Versi " + installedVersion +
          (updateAvailable ? " ⚠ ada versi baru" : " ✓") : "⚠ tidak diketahui"]
      ] : []),
      ["Label", contact.tag || "—"],
      ["Jumlah pesan", String(contact.messages.length)],
      ["User Agent", "🌐 " + uaLabel(contact)]
    ];
    rows.forEach(([label, value]) => {
      const row = document.createElement("div");
      row.className = "info-row";
      const l = document.createElement("span");
      l.className = "info-row-label";
      l.textContent = label;
      row.appendChild(l);
      if (value === null) row.appendChild(channelChipEl(contact));
      else {
        const v = document.createElement("span");
        v.className = "info-row-value";
        v.textContent = value;
        if (label === "User Agent") v.title = contact.userAgent || "";
        row.appendChild(v);
      }
      infoBody.appendChild(row);
    });
    const note = document.createElement("div");
    note.className = "info-note";
    note.textContent = contact.waJid
      ? "📱 Chat WhatsApp asli lewat akun " + contact.waAccountName +
        ". Balasan dikirim ke " + maskedWaDestination(contact) +
        (waDestinationIsOwn(contact) && !contact.waSelfChat
          ? " — ⚠ itu nomor sendiri, minta dia kirim pesan baru dulu sebelum membalas."
          : ".") +
        " Riwayat tersimpan lokal di PC ini."
      : "🧪 Data contoh tampilan omnichannel — belum tersambung akun " +
        channelLabel(contact) + " asli, balasan hanya tersimpan lokal.";
    infoBody.appendChild(note);
  }

  function clearChatArea() {
    activeId = null;
    cancelEdit();
    cancelQuote();
    chatAvatar.textContent = "?";
    chatAvatar.style.background = "";
    chatName.textContent = "Pilih chat";
    chatStatus.textContent = "";
    chatUA.textContent = "";
    chatUA.title = "";
    chatChannel.hidden = true;
    chatChannel.innerHTML = "";
    messageInput.placeholder = "Ketik pesan";
    sendBtn.style.background = "";
    renderInfo(null);
    messagesEl.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "empty-chat";
    empty.textContent = CONTACTS.length
      ? "Pilih percakapan di sebelah kiri untuk mulai membalas. Saring per saluran lewat panel saluran."
      : "Belum ada chat. Tekan tombol hijau ＋ Tambah di atas daftar chat untuk menambah kontak.";
    messagesEl.appendChild(empty);
    app.classList.remove("chat-open");
  }

  function deleteConversation(contact) {
    if (!window.confirm('Hapus percakapan dengan "' + contact.name + '"? Percakapan pindah ke "Chat terhapus" dan bisa dipulihkan dari menu ⋮.')) return;
    const idx = CONTACTS.indexOf(contact);
    if (idx !== -1) CONTACTS.splice(idx, 1);
    if (!deletedChats.includes(contact)) deletedChats.unshift(contact);
    if (activeId === contact.id) clearChatArea();
    saveData();
    renderChatList(searchInput.value);
  }

  // Kosongkan semua chat: kembali ke keadaan awal tanpa kontak.
  function resetData() {
    if (!window.confirm("Kosongkan semua chat? Semua kontak, percakapan, dan chat terhapus akan dihilangkan.")) return;
    CONTACTS.length = 0;
    deletedChats.length = 0;
    omniSeeded = true; // data contoh tidak dimunculkan lagi setelah dikosongkan
    activeChannel = "all";
    ensureAiContact();
    saveData();
    clearChatArea();
    renderChatList(searchInput.value);
  }

  function bubbleEl(msg, contact) {
    const bubble = document.createElement("div");
    bubble.className = "bubble " + (msg.from === "me" ? "out" : "in") + (msg.deleted ? " deleted" : "");
    if (!msg.deleted && msg.quoted) {
      const quote = document.createElement("div");
      quote.className = "quoted-block";
      const qName = document.createElement("div");
      qName.className = "quoted-name";
      qName.textContent = msg.quoted.fromMe ? "Kamu" : contact.name;
      const qText = document.createElement("div");
      qText.className = "quoted-text";
      qText.textContent = msg.quoted.text || "[Pesan]";
      quote.append(qName, qText);
      bubble.appendChild(quote);
    }
    if (!msg.deleted && msg.forwarded) {
      const fwd = document.createElement("div");
      fwd.className = "forwarded-label";
      fwd.textContent = "↪ Diteruskan";
      bubble.appendChild(fwd);
    }
    if (!msg.deleted && msg.media) bubble.appendChild(mediaEl(msg));
    const text = document.createElement("span");
    if (msg.deleted) {
      text.className = "deleted-text";
      text.textContent = "🚫 Pesan ini telah dihapus";
    } else if (!(msg.media && msg.text === msg.media.label)) {
      text.appendChild(linkifiedText(msg.text));
    }
    const meta = document.createElement("span");
    meta.className = "meta";
    if (msg.edited) {
      const edited = document.createElement("span");
      edited.className = "edited-label";
      edited.textContent = "(diedit) ";
      meta.appendChild(edited);
    }
    meta.appendChild(document.createTextNode(msg.time));
    if (msg.from === "me" && !msg.deleted) {
      const ticks = document.createElement("span");
      if (msg.failed) {
        // Gagal kirim tidak boleh tampil seolah terkirim.
        ticks.className = "ticks failed";
        ticks.textContent = " ⚠ Gagal terkirim";
        ticks.title = msg.failReason || "Pesan gagal terkirim";
        bubble.classList.add("failed");
      } else if (msg.pending) {
        ticks.className = "ticks pending";
        ticks.textContent = " 🕐 Mengirim…";
        ticks.title = "Sedang mengirim";
      } else if (contact.waJid) {
        // Centang jujur mengikuti status WhatsApp: ✓ terkirim ke
        // server, ✓✓ abu diterima HP orangnya, ✓✓ biru dibaca.
        // Pesan lama tanpa status hanya ✓, tidak mengaku diterima.
        const ds = msg.deliveryStatus;
        if (ds === "read") {
          ticks.className = "ticks read";
          ticks.textContent = "✓✓";
          ticks.title = "Dibaca";
        } else if (ds === "delivered") {
          ticks.className = "ticks";
          ticks.textContent = "✓✓";
          ticks.title = "Diterima";
        } else {
          ticks.className = "ticks";
          ticks.textContent = "✓";
          ticks.title = "Terkirim ke server WhatsApp, belum tentu diterima";
        }
      } else {
        ticks.className = "ticks" + (msg.read ? " read" : "");
        ticks.textContent = "✓✓";
        ticks.title = msg.read ? "Dibaca" : "Terkirim";
      }
      meta.appendChild(ticks);
    }
    bubble.append(text, meta);
    if (!msg.deleted && Array.isArray(msg.reactions) && msg.reactions.length) {
      const reactions = document.createElement("div");
      reactions.className = "reactions-row";
      msg.reactions.forEach(r => {
        const chip = document.createElement("span");
        chip.className = "reaction-chip";
        chip.textContent = r.emoji;
        chip.title = r.fromMe ? "Reaksimu" : "Reaksi " + contact.name;
        reactions.appendChild(chip);
      });
      bubble.appendChild(reactions);
    }
    if (msg.deleted) {
      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "restore-btn";
      restoreBtn.textContent = "↩️";
      restoreBtn.title = "Pulihkan pesan";
      restoreBtn.setAttribute("aria-label", "Pulihkan pesan");
      restoreBtn.addEventListener("click", e => {
        e.stopPropagation();
        restoreMessage(msg, contact);
      });
      bubble.appendChild(restoreBtn);
    } else if (!contact.waJid) {
      if (msg.from === "me") {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "edit-btn";
        editBtn.textContent = "✏️";
        editBtn.title = "Edit pesan";
        editBtn.setAttribute("aria-label", "Edit pesan");
        editBtn.addEventListener("click", e => {
          e.stopPropagation();
          startEdit(msg);
        });
        bubble.appendChild(editBtn);
      }
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "delete-btn";
      delBtn.textContent = "🗑️";
      delBtn.title = "Hapus pesan";
      delBtn.setAttribute("aria-label", "Hapus pesan");
      delBtn.addEventListener("click", e => {
        e.stopPropagation();
        deleteMessage(msg, contact);
      });
      bubble.appendChild(delBtn);
    }
    if (!msg.deleted && contact.waJid && (msg.waId || msg.waMessageId)) {
      const actions = document.createElement("span");
      actions.className = "bubble-actions";
      const mkBtn = (label, title, action) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bubble-action-btn";
        btn.textContent = label;
        btn.title = title;
        btn.setAttribute("aria-label", title);
        btn.addEventListener("click", e => { e.stopPropagation(); action(btn); });
        return btn;
      };
      actions.append(
        mkBtn("↩️", "Balas kutip", () => startQuote(msg, contact)),
        mkBtn("😊", "Beri reaksi", btn => showReactionPicker(btn, msg, contact)),
        mkBtn("↪️", "Teruskan", () => showForwardPicker(msg, contact))
      );
      bubble.appendChild(actions);
    }
    return bubble;
  }

  function mediaEl(msg) {
    const wrap = document.createElement("div");
    wrap.className = "bubble-media";
    const media = msg.media || {};
    const url = typeof media.url === "string" &&
      media.url.startsWith("/__chatgenz/media/") ? media.url : null;
    if (media.status === "too-large" || media.status === "failed" || media.status === "view-once") {
      const note = document.createElement("div");
      note.className = "media-note";
      note.textContent = (media.label || "[Media]") + " " +
        (media.error || "Media belum bisa ditampilkan.");
      wrap.appendChild(note);
      return wrap;
    }
    if (!url) {
      const note = document.createElement("div");
      note.className = "media-note";
      note.textContent = (media.label || "[Media]") + " ⏳ mengunduh…";
      wrap.appendChild(note);
      return wrap;
    }
    if (media.kind === "image" || media.kind === "sticker") {
      const img = document.createElement("img");
      img.src = url;
      img.alt = media.fileName || "Foto";
      img.loading = "lazy";
      img.addEventListener("click", () => window.open(url, "_blank", "noopener"));
      wrap.appendChild(img);
    } else if (media.kind === "audio") {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = url;
      wrap.appendChild(audio);
      if (media.seconds) {
        const dur = document.createElement("div");
        dur.className = "media-note";
        dur.textContent = "🎙️ " + media.seconds + " detik";
        wrap.appendChild(dur);
      }
    } else if (media.kind === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.preload = "metadata";
      video.src = url;
      wrap.appendChild(video);
    } else {
      const link = document.createElement("a");
      link.className = "media-file";
      link.href = url + "?download=1";
      link.download = media.fileName || "file";
      const sizeKb = media.size ? Math.max(1, Math.round(media.size / 1024)) : null;
      link.textContent = "📄 " + (media.fileName || "Dokumen") +
        (sizeKb ? " · " + sizeKb + " KB" : "") + " · Unduh";
      wrap.appendChild(link);
    }
    return wrap;
  }

  function renderMessages(contact) {
    const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop -
      messagesEl.clientHeight < 160;
    const oldScroll = messagesEl.scrollTop;
    messagesEl.innerHTML = "";
    const note = document.createElement("div");
    note.className = "encryption-note";
    note.textContent = contact.waJid
      ? "📱 WhatsApp asli — akun " + contact.waAccountName +
        ". Hanya membalas percakapan yang masuk, tidak ada kirim massal."
      : "🧪 Tampilan contoh omnichannel via " + channelLabel(contact) +
        " — belum tersambung akun asli. Pesan hanya simulasi lokal di browser kamu.";
    messagesEl.appendChild(note);

    if (!contact.messages.length) {
      const empty = document.createElement("div");
      empty.className = "empty-chat";
      empty.textContent = "Belum ada pesan dengan " + contact.name + ". Ketik pesan pertamamu di bawah.";
      messagesEl.appendChild(empty);
    }

    let lastDate = null;
    contact.messages.forEach(msg => {
      if (msg.date !== lastDate) {
        const divider = document.createElement("div");
        divider.className = "date-divider";
        divider.textContent = msg.date;
        messagesEl.appendChild(divider);
        lastDate = msg.date;
      }
      messagesEl.appendChild(bubbleEl(msg, contact));
    });
    if (nearBottom) scrollToBottom();
    else messagesEl.scrollTop = oldScroll;
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function activeContact() {
    return CONTACTS.find(c => c.id === activeId);
  }

  function openChat(id) {
    cancelEdit();
    cancelQuote();
    activeId = id;
    const contact = activeContact();
    if (!contact) { clearChatArea(); renderChatList(searchInput.value); return; }
    contact.unread = 0;
    chatAvatar.textContent = initials(contact.name);
    chatAvatar.style.background = contact.color;
    chatName.textContent = contact.name;
    chatStatus.textContent = contact.status;
    chatChannel.innerHTML = "";
    chatChannel.appendChild(channelChipEl(contact).firstChild);
    chatChannel.appendChild(document.createTextNode(channelLabel(contact)));
    chatChannel.style.background = CHANNELS[channelOf(contact)].color;
    chatChannel.hidden = false;
    messageInput.placeholder = contact.waJid
      ? "Balas via WhatsApp " + contact.waAccountName + "…"
      : "Balas via " + channelLabel(contact) + "…";
    sendBtn.style.background = CHANNELS[channelOf(contact)].color;
    ensureUA(contact);
    renderPresence(contact);
    if (contact.waJid) {
      waFetch("/presence/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: contact.waAccountId,
          jid: contact.waPeerJid || contact.waJid,
          selfChat: contact.waSelfChat === true
        })
      }).then(data => {
        mergePresences(data.presences);
        renderPresence(contact);
      }).catch(() => { /* presence hanya pelengkap */ });
    }
    renderInfo(contact);
    chatUA.textContent = "🌐 " + uaLabel(contact);
    chatUA.title = contact.userAgent;
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
    app.classList.add("chat-open");
    messageInput.focus();
  }


  function startQuote(msg, contact) {
    quotingMsg = msg;
    if (quoteBanner && quoteBannerText) {
      quoteBannerText.textContent = "↩ Membalas " +
        (msg.from === "me" ? "pesanmu" : contact.name) + ": " +
        String(msg.text || (msg.media && msg.media.label) || "[Pesan]").slice(0, 120);
      quoteBanner.hidden = false;
    }
    messageInput.focus();
  }
  function cancelQuote() {
    quotingMsg = null;
    if (quoteBanner) quoteBanner.hidden = true;
  }
  if (cancelQuoteBtn) cancelQuoteBtn.addEventListener("click", cancelQuote);

  function showReactionPicker(anchorBtn, msg, contact) {
    const emojis = ["❤️", "👍", "😂", "😮", "😢", "🙏"];
    showMenu(anchorBtn, emojis.map(emoji => ({
      label: emoji,
      action: () => sendReaction(msg, contact, emoji)
    })).concat([{
      label: "Hapus reaksi",
      action: () => sendReaction(msg, contact, "")
    }]));
  }
  function sendReaction(msg, contact, emoji) {
    waFetch("/react", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: contact.waAccountId,
        jid: contact.waPeerJid || contact.waJid,
        selfChat: contact.waSelfChat === true,
        messageId: msg.waMessageId || msg.waId,
        emoji
      })
    }).then(data => {
      if (data.message) mergeWaMessages([data.message], true);
      if (data.seq) waLastSeq = Math.max(waLastSeq, data.seq);
    }).catch(err => window.alert("Gagal memberi reaksi:\n" + err.message));
  }

  function showForwardPicker(msg, contact) {
    openModal("Teruskan ke…");
    const intro = document.createElement("div");
    intro.className = "wa-account-phone";
    intro.textContent = "Pilih percakapan tujuan di akun WhatsApp " +
      contact.waAccountName + " yang sama.";
    modalBody.appendChild(intro);
    const targets = CONTACTS.filter(c =>
      c.waJid && c.waAccountId === contact.waAccountId && c.id !== contact.id);
    if (!targets.length) {
      const empty = document.createElement("div");
      empty.className = "trash-empty";
      empty.textContent = "Belum ada percakapan lain di akun ini untuk diteruskan.";
      modalBody.appendChild(empty);
      return;
    }
    targets.forEach(target => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-ghost forward-target";
      btn.textContent = target.name + " · " + target.waAccountName;
      btn.addEventListener("click", () => {
        btn.disabled = true;
        waFetch("/forward", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: contact.waAccountId,
            fromJid: contact.waPeerJid || contact.waJid,
            messageId: msg.waMessageId || msg.waId,
            toJid: target.waPeerJid || target.waJid,
            selfChat: target.waSelfChat === true
          })
        }).then(data => {
          if (data.message) mergeWaMessages([data.message], true);
          if (data.seq) waLastSeq = Math.max(waLastSeq, data.seq);
          closeModal();
          openChat(target.id);
        }).catch(err => {
          btn.disabled = false;
          window.alert("Gagal meneruskan:\n" + err.message);
        });
      });
      modalBody.appendChild(btn);
    });
  }

  function aiFetch(path, body) {
    return fetch("__chatgenz/ai" + path, {
      method: body ? "POST" : "GET",
      headers: Object.assign({ "X-ChatgenZ-AI": "1" },
        body ? { "Content-Type": "application/json" } : {}),
      cache: "no-store",
      body: body ? JSON.stringify(body) : undefined
    }).then(r => r.json().catch(() => ({})).then(data => {
      if (!r.ok || data.ok === false) {
        throw new Error(data.error || ("HTTP " + r.status));
      }
      return data;
    }));
  }

  function sendAiMessage(contact, text) {
    contact.messages.push({
      from: "me", text, time: nowTime(), date: "Hari ini", read: true,
      ts: Date.now()
    });
    const pending = {
      from: "them", text: "🤖 Sedang berpikir…", time: nowTime(),
      date: "Hari ini", read: true, ts: Date.now(), aiPending: true
    };
    contact.messages.push(pending);
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
    const history = contact.messages
      .filter(m => !m.aiPending && !m.deleted)
      .slice(-20)
      .map(m => ({
        role: m.from === "me" ? "user" : "assistant",
        content: m.text
      }));
    aiFetch("/chat", { messages: history }).then(data => {
      pending.text = data.reply || "(AI tidak memberi jawaban)";
      pending.aiPending = false;
      pending.time = nowTime();
      pending.ts = Date.now();
      saveData();
      renderMessages(contact);
      renderChatList(searchInput.value);
    }).catch(err => {
      pending.text = "⚠ " + err.message;
      pending.aiPending = false;
      saveData();
      renderMessages(contact);
      renderChatList(searchInput.value);
    });
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.onerror = () => reject(new Error("File tidak bisa dibaca."));
      reader.readAsDataURL(file);
    });
  }
  function mediaKindOf(file) {
    const type = file.type || "";
    if (type.startsWith("image/")) return "image";
    if (type.startsWith("video/")) return "video";
    if (type.startsWith("audio/")) return "audio";
    return "document";
  }
  async function sendMediaFile(file, opts) {
    const contact = activeContact();
    if (!contact || !file) return;
    if (!contact.waJid) {
      window.alert("Media hanya bisa dikirim ke chat WhatsApp asli.");
      return;
    }
    if (file.size > 16 * 1024 * 1024) {
      window.alert("File lebih dari batas 16 MB.");
      return;
    }
    const kind = (opts && opts.kind) || mediaKindOf(file);
    const labels = { image: "[Foto]", video: "[Video]", audio: "[Pesan suara]", document: "[Dokumen]" };
    const caption = messageInput.value.trim();
    messageInput.value = "";
    const pending = {
      waId: "pending-" + Date.now() + "-" + Math.random().toString(36).slice(2),
      from: "me", text: caption || labels[kind], time: nowTime(),
      date: "Hari ini", ts: Date.now(), read: false, pending: true,
      media: {
        kind, label: labels[kind], mime: file.type || "application/octet-stream",
        fileName: file.name || "file", size: file.size, status: "pending",
        seconds: opts && opts.seconds, ptt: !!(opts && opts.ptt)
      },
      quoted: quotingMsg ? {
        waId: quotingMsg.waMessageId || quotingMsg.waId,
        fromMe: quotingMsg.from === "me",
        text: quotingMsg.text
      } : null
    };
    const quotedId = quotingMsg
      ? (quotingMsg.waMessageId || quotingMsg.waId) : null;
    cancelQuote();
    contact.messages.push(pending);
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
    try {
      const dataBase64 = await fileToBase64(file);
      const data = await waFetch("/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: contact.waAccountId,
          jid: contact.waPeerJid || contact.waJid,
          selfChat: contact.waSelfChat === true,
          text: caption,
          quotedId,
          media: {
            kind, mime: file.type || "application/octet-stream",
            fileName: file.name || "file", caption,
            seconds: opts && opts.seconds,
            ptt: !!(opts && opts.ptt),
            dataBase64
          }
        })
      });
      const idx = contact.messages.indexOf(pending);
      if (idx !== -1) contact.messages.splice(idx, 1);
      if (data.message) mergeWaMessages([data.message], true);
      if (data.seq) waLastSeq = Math.max(waLastSeq, data.seq);
    } catch (err) {
      pending.pending = false;
      pending.failed = true;
      pending.failReason = err.message;
      window.alert("Gagal mengirim media:\n" + err.message);
    }
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
  }

  function sendMessage() {
    const contact = activeContact();
    const text = messageInput.value.trim();
    if (!contact || !text) return;
    messageInput.value = "";
    emojiPicker.hidden = true;
    if (contact.aiChat) { sendAiMessage(contact, text); return; }

    // Mode edit: simpan perubahan ke pesan lama, tandai (diedit).
    if (editingMsg && !contact.waJid) {
      if (text !== editingMsg.text) {
        editingMsg.text = text;
        editingMsg.edited = true;
      }
      cancelEdit();
      saveData();
      renderMessages(contact);
      renderChatList(searchInput.value);
      return;
    }

    // Chat WhatsApp asli: kirim lewat akun asal percakapan ini.
    // Bubble tampil "Mengirim…" dulu; bila bridge menolak, bubble
    // yang sama ditandai ⚠ Gagal terkirim, bukan centang terkirim.
    if (contact.waJid) {
      sendBtn.disabled = true;
      const pending = {
        waId: "pending-" + Date.now() + "-" + Math.random().toString(36).slice(2),
        from: "me", text, time: nowTime(), date: "Hari ini",
        ts: Date.now(), read: false, pending: true,
        quoted: quotingMsg ? {
          waId: quotingMsg.waMessageId || quotingMsg.waId,
          fromMe: quotingMsg.from === "me",
          text: quotingMsg.text
        } : null
      };
      const quotedId = quotingMsg
        ? (quotingMsg.waMessageId || quotingMsg.waId) : null;
      cancelQuote();
      contact.messages.push(pending);
      saveData();
      renderMessages(contact);
      renderChatList(searchInput.value);
      waFetch("/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: contact.waAccountId,
          jid: contact.waPeerJid || contact.waJid,
          selfChat: contact.waSelfChat === true,
          text,
          quotedId
        })
      }).then(data => {
        const idx = contact.messages.indexOf(pending);
        if (idx !== -1) contact.messages.splice(idx, 1);
        if (data.message) mergeWaMessages([data.message], true);
        if (data.seq) waLastSeq = Math.max(waLastSeq, data.seq);
        saveData();
        renderMessages(contact);
        renderChatList(searchInput.value);
      }).catch(err => {
        pending.pending = false;
        pending.failed = true;
        pending.failReason = err.message;
        saveData();
        renderMessages(contact);
        renderChatList(searchInput.value);
        window.alert("Gagal mengirim via WhatsApp " + contact.waAccountName + ":\n" + err.message);
      }).finally(() => { sendBtn.disabled = false; messageInput.focus(); });
      return;
    }

    const msg = { from: "me", text, time: nowTime(), date: "Hari ini", read: false };
    contact.messages.push(msg);
    saveData();
    renderInfo(contact);
    renderMessages(contact);
    renderChatList(searchInput.value);
  }

  // ---------- Modal: tambah kontak & chat terhapus ----------
  function openModal(title) {
    modalTitle.textContent = title;
    modalBody.innerHTML = "";
    modalOverlay.hidden = false;
  }
  function closeModal() {
    modalOverlay.hidden = true;
    modalBody.innerHTML = "";
  }
  modalCloseBtn.addEventListener("click", closeModal);
  modalOverlay.addEventListener("click", e => {
    if (e.target === modalOverlay) closeModal();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !modalOverlay.hidden) closeModal();
  });

  const AVATAR_COLORS = ["#e65100", "#7b1fa2", "#2e7d32", "#1565c0", "#00838f", "#c2185b", "#6d4c41", "#4527a0"];

  function showAddContact() {
    openModal("Tambah kontak baru");
    const form = document.createElement("form");
    form.className = "contact-form";

    const nameLabel = document.createElement("label");
    nameLabel.textContent = "Nama kontak";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.placeholder = "Contoh: Budi Santoso";
    nameInput.maxLength = 60;
    nameInput.required = true;
    nameLabel.appendChild(nameInput);

    const row = document.createElement("div");
    row.className = "form-row";
    const statusLabel = document.createElement("label");
    statusLabel.textContent = "Status (opsional)";
    const statusInput = document.createElement("input");
    statusInput.type = "text";
    statusInput.placeholder = "online";
    statusInput.maxLength = 60;
    statusLabel.appendChild(statusInput);
    const emojiLabel = document.createElement("label");
    emojiLabel.textContent = "Emoji (opsional)";
    const emojiInput = document.createElement("input");
    emojiInput.type = "text";
    emojiInput.placeholder = "😊";
    emojiInput.maxLength = 8;
    emojiLabel.appendChild(emojiInput);
    row.append(statusLabel, emojiLabel);

    // Pilihan saluran asal kontak baru.
    const channelLabelEl = document.createElement("label");
    channelLabelEl.textContent = "Saluran";
    const channelSelect = document.createElement("select");
    channelSelect.id = "channelSelect";
    visibleChannelKeys().forEach(k => {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = CHANNELS[k].label;
      channelSelect.appendChild(opt);
    });
    if (activeChannel !== "all") channelSelect.value = activeChannel;
    channelLabelEl.appendChild(channelSelect);

    // Pilihan User Agent profil Chrome, jelas terlihat di form Tambah.
    const uaLabelEl = document.createElement("label");
    uaLabelEl.textContent = "User Agent profil Chrome";
    const uaSelect = document.createElement("select");
    uaSelect.id = "uaSelect";
    const autoProfile = nextAutoUA();
    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = "Otomatis — beda tiap kontak (berikutnya: " + autoProfile.label + ")";
    uaSelect.appendChild(autoOpt);
    UA_PROFILES.forEach((p, i) => {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = p.label;
      uaSelect.appendChild(opt);
    });
    uaLabelEl.appendChild(uaSelect);
    const uaPreview = document.createElement("div");
    uaPreview.className = "ua-preview";
    function refreshUaPreview() {
      const p = uaSelect.value === "auto" ? nextAutoUA() : UA_PROFILES[Number(uaSelect.value)];
      uaPreview.textContent = p.label + " — " + p.ua;
    }
    uaSelect.addEventListener("change", refreshUaPreview);
    refreshUaPreview();

    const actions = document.createElement("div");
    actions.className = "form-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost";
    cancelBtn.textContent = "Batal";
    cancelBtn.addEventListener("click", closeModal);
    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "＋ Tambah kontak";
    actions.append(cancelBtn, saveBtn);

    form.append(nameLabel, row, channelLabelEl, uaLabelEl, uaPreview, actions);
    form.addEventListener("submit", e => {
      e.preventDefault();
      const baseName = nameInput.value.trim();
      if (!baseName) { nameInput.focus(); return; }
      const emoji = emojiInput.value.trim();
      const uaProfile = uaSelect.value === "auto" ? nextAutoUA() : UA_PROFILES[Number(uaSelect.value)];
      const contact = {
        id: "kontak-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
        name: emoji ? baseName + " " + emoji : baseName,
        color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
        status: statusInput.value.trim() || "online",
        channel: channelSelect.value,
        unread: 0,
        userAgent: uaProfile.ua,
        uaLabel: uaProfile.label,
        messages: []
      };
      CONTACTS.unshift(contact);
      saveData();
      closeModal();
      renderChatList(searchInput.value);
      openChat(contact.id);
    });
    modalBody.appendChild(form);
    nameInput.focus();
  }

  function restoreConversation(contact) {
    const idx = deletedChats.indexOf(contact);
    if (idx !== -1) deletedChats.splice(idx, 1);
    if (!CONTACTS.includes(contact)) CONTACTS.unshift(contact);
    saveData();
    closeModal();
    renderChatList(searchInput.value);
    openChat(contact.id);
  }

  function deleteConversationPermanently(contact) {
    if (!window.confirm('Hapus permanen percakapan dengan "' + contact.name + '"? Ini tidak bisa dikembalikan.')) return;
    const idx = deletedChats.indexOf(contact);
    if (idx !== -1) deletedChats.splice(idx, 1);
    saveData();
    showDeletedChats();
  }

  function showDeletedChats() {
    openModal("Chat terhapus");
    if (!deletedChats.length) {
      const empty = document.createElement("div");
      empty.className = "trash-empty";
      empty.textContent = "Tidak ada chat terhapus. Percakapan yang kamu hapus akan menunggu di sini dan bisa dipulihkan satu per satu.";
      modalBody.appendChild(empty);
      return;
    }
    deletedChats.slice().forEach(contact => {
      const item = document.createElement("div");
      item.className = "trash-item";
      const avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.style.background = contact.color;
      avatar.textContent = initials(contact.name);
      const info = document.createElement("div");
      info.className = "trash-info";
      const name = document.createElement("div");
      name.className = "trash-name";
      name.textContent = contact.name;
      const preview = document.createElement("div");
      preview.className = "trash-preview";
      preview.textContent = previewText(lastMessage(contact));
      const ch = document.createElement("div");
      ch.className = "trash-channel";
      ch.appendChild(channelChipEl(contact));
      const ua = document.createElement("div");
      ua.className = "trash-ua";
      ua.textContent = "🌐 " + uaLabel(contact);
      ua.title = contact.userAgent || "";
      info.append(name, preview, ch, ua);
      const actions = document.createElement("div");
      actions.className = "trash-actions";
      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "btn btn-primary";
      restoreBtn.textContent = "↩️ Pulihkan";
      restoreBtn.addEventListener("click", () => restoreConversation(contact));
      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn-danger";
      deleteBtn.textContent = "Hapus permanen";
      deleteBtn.addEventListener("click", () => deleteConversationPermanently(contact));
      actions.append(restoreBtn, deleteBtn);
      item.append(avatar, info, actions);
      modalBody.appendChild(item);
    });
  }


  // Info kontak: nama, status, dan User Agent lengkap yang tersimpan di chat.
  function showContactInfo() {
    const contact = activeContact();
    if (!contact) return;
    ensureUA(contact);
    openModal("Info kontak");
    const box = document.createElement("div");
    box.className = "contact-info";
    const name = document.createElement("div");
    name.className = "contact-info-name";
    name.textContent = contact.name;
    const status = document.createElement("div");
    status.className = "contact-info-status";
    status.textContent = contact.status;
    const channelLine = document.createElement("div");
    channelLine.className = "contact-info-channel";
    channelLine.appendChild(channelChipEl(contact));
    const uaTitle = document.createElement("div");
    uaTitle.className = "contact-info-ua-title";
    uaTitle.textContent = "🌐 User Agent profil Chrome — " + uaLabel(contact);
    const uaText = document.createElement("div");
    uaText.className = "contact-info-ua";
    uaText.textContent = contact.userAgent;
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "Salin User Agent";
    copyBtn.addEventListener("click", () => {
      const done = () => { copyBtn.textContent = "✓ Tersalin"; setTimeout(() => { copyBtn.textContent = "Salin User Agent"; }, 1600); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(contact.userAgent).then(done).catch(() => {});
      }
    });
    const note = document.createElement("div");
    note.className = "contact-info-note";
    note.textContent = "User Agent ini melekat dan tersimpan pada chat ini, tidak berubah tiap dibuka.";
    box.append(name, status, channelLine, uaTitle, uaText, copyBtn, note);
    modalBody.appendChild(box);
  }
  [chatAvatar, chatName, chatStatus, chatUA].forEach(el => {
    el.style.cursor = "pointer";
    el.title = el === chatUA ? el.title : "Lihat info kontak";
    el.addEventListener("click", showContactInfo);
  });

  newChatBtn.addEventListener("click", showAddContact);

  // ---------- Event ----------
  sendBtn.addEventListener("click", sendMessage);
  messageInput.addEventListener("keydown", e => {
    if (e.key === "Enter") sendMessage();
  });
  searchInput.addEventListener("input", () => renderChatList(searchInput.value));
  backBtn.addEventListener("click", () => {
    app.classList.remove("chat-open", "ai-open");
    if (waWebHome) waWebHome.hidden = false;
  });
  cancelEditBtn.addEventListener("click", () => { cancelEdit(); messageInput.focus(); });
  messageInput.addEventListener("keydown", e => {
    if (e.key === "Escape" && editingMsg) cancelEdit();
  });
  const EMOJIS = ["😀","😂","🥰","😎","🤔","😅","🙏","🔥","👍","❤️","🎉","😴","🤣","😍","👏","💪"];
  EMOJIS.forEach(e => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = e;
    btn.addEventListener("click", () => {
      messageInput.value += e;
      messageInput.focus();
    });
    emojiPicker.appendChild(btn);
  });
  emojiBtn.addEventListener("click", () => {
    emojiPicker.hidden = !emojiPicker.hidden;
  });
  document.addEventListener("click", e => {
    if (!emojiPicker.hidden && !emojiPicker.contains(e.target) && e.target !== emojiBtn) {
      emojiPicker.hidden = true;
    }
  });


  // ---------- Composer: lampiran, voice note, Bantu balas AI ----------
  if (attachBtn && fileInput) {
    attachBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (file) sendMediaFile(file);
    });
  }
  let voiceRecorder = null;
  let voiceChunks = [];
  let voiceStartedAt = 0;
  if (voiceBtn) {
    voiceBtn.addEventListener("click", async () => {
      const contact = activeContact();
      if (!contact || !contact.waJid) {
        window.alert("Voice note hanya untuk chat WhatsApp asli.");
        return;
      }
      if (voiceRecorder && voiceRecorder.state === "recording") {
        voiceRecorder.stop();
        return;
      }
      if (!navigator.mediaDevices || !window.MediaRecorder) {
        window.alert("Browser ini tidak mendukung rekam suara.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus",
          "audio/webm", "audio/mp4"].find(t =>
            window.MediaRecorder.isTypeSupported &&
            window.MediaRecorder.isTypeSupported(t)) || "";
        voiceRecorder = new MediaRecorder(stream,
          mime ? { mimeType: mime } : undefined);
        voiceChunks = [];
        voiceStartedAt = Date.now();
        voiceRecorder.addEventListener("dataavailable", e => {
          if (e.data && e.data.size) voiceChunks.push(e.data);
        });
        voiceRecorder.addEventListener("stop", () => {
          stream.getTracks().forEach(t => t.stop());
          voiceBtn.textContent = "🎙️";
          voiceBtn.classList.remove("recording");
          sendTypingState(contact, "paused");
          const type = voiceRecorder.mimeType || mime || "audio/webm";
          const ext = type.includes("ogg") ? "ogg" :
            type.includes("mp4") ? "m4a" : "webm";
          const blob = new Blob(voiceChunks, { type });
          const file = new File([blob], "voice-note." + ext, { type });
          sendMediaFile(file, {
            kind: "audio", ptt: true,
            seconds: Math.max(1, Math.round((Date.now() - voiceStartedAt) / 1000))
          });
        });
        voiceRecorder.start();
        voiceBtn.textContent = "⏹️";
        voiceBtn.classList.add("recording");
        sendTypingState(contact, "recording");
      } catch (err) {
        window.alert("Mikrofon tidak bisa dipakai: " + err.message);
      }
    });
  }
  if (aiDraftBtn) {
    aiDraftBtn.addEventListener("click", () => {
      const contact = activeContact();
      if (!contact || contact.aiChat) {
        window.alert("Buka chat WhatsApp dulu, lalu tekan Bantu balas.");
        return;
      }
      aiDraftBtn.disabled = true;
      aiDraftBtn.textContent = "⏳";
      // Isi chat HANYA dikirim ke AI karena Noah menekan tombol ini.
      const context = contact.messages
        .filter(m => !m.deleted && m.text)
        .slice(-12)
        .map(m => ({
          role: m.from === "me" ? "assistant" : "user",
          content: (m.from === "me" ? "Noah: " : contact.name + ": ") + m.text
        }));
      aiFetch("/draft", {
        messages: context,
        instruction: messageInput.value.trim()
      }).then(data => {
        messageInput.value = data.draft || "";
        messageInput.focus();
      }).catch(err => {
        window.alert(err.message);
        if (/Kunci AI belum/.test(err.message)) showAiSettings();
      }).finally(() => {
        aiDraftBtn.disabled = false;
        aiDraftBtn.textContent = "🤖";
      });
    });
  }
  messageInput.addEventListener("input", () => {
    const contact = activeContact();
    if (!contact || !contact.waJid) return;
    const now = Date.now();
    if (messageInput.value.trim() && now - lastTypingSentAt > 4000) {
      lastTypingSentAt = now;
      sendTypingState(contact, "composing");
    }
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => sendTypingState(contact, "paused"), 3500);
  });

  // ---------- Pengaturan AI & Atur Saluran ----------
  function showAiSettings() {
    openModal("⚙️ Pengaturan AI");
    const intro = document.createElement("div");
    intro.className = "wa-account-phone";
    intro.textContent = "Isi kunci API penyedia AI kamu sendiri. Kunci " +
      "tersimpan lokal di data/ perangkat ini (tidak masuk GitHub, tidak " +
      "tampil lagi setelah disimpan). Endpoint harus OpenAI-compatible.";
    modalBody.appendChild(intro);
    const form = document.createElement("form");
    form.className = "contact-form";
    const mkField = (label, type, placeholder) => {
      const wrap = document.createElement("label");
      wrap.textContent = label;
      const input = document.createElement("input");
      input.type = type;
      input.placeholder = placeholder;
      input.autocomplete = "off";
      wrap.appendChild(input);
      form.appendChild(wrap);
      return input;
    };
    const baseInput = mkField("Alamat endpoint", "url",
      "https://api.openai.com/v1");
    const modelInput = mkField("Model", "text", "gpt-4o-mini");
    const keyInput = mkField("Kunci API", "password",
      "Tempel kunci API di sini");
    const status = document.createElement("div");
    status.className = "wa-account-phone";
    status.textContent = "Memuat pengaturan…";
    form.appendChild(status);
    const actions = document.createElement("div");
    actions.className = "form-actions";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "btn btn-danger";
    clearBtn.textContent = "Hapus kunci";
    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "Simpan";
    actions.append(clearBtn, saveBtn);
    form.appendChild(actions);
    modalBody.appendChild(form);
    aiFetch("/settings").then(data => {
      baseInput.value = data.baseUrl || "";
      modelInput.value = data.model || "";
      status.textContent = data.configured
        ? "✓ Kunci AI sudah tersimpan. Kosongkan kolom kunci bila tidak diganti."
        : "Kunci AI belum diisi.";
      keyInput.placeholder = data.configured
        ? "•••••••• (sudah tersimpan)" : "Tempel kunci API di sini";
    }).catch(err => { status.textContent = "⚠ " + err.message; });
    form.addEventListener("submit", e => {
      e.preventDefault();
      saveBtn.disabled = true;
      aiFetch("/settings", {
        baseUrl: baseInput.value.trim(),
        model: modelInput.value.trim(),
        apiKey: keyInput.value.trim()
      }).then(data => {
        keyInput.value = "";
        status.textContent = data.configured
          ? "✓ Tersimpan. Chat AI dan Bantu balas siap dipakai."
          : "Tersimpan, tetapi kunci masih kosong.";
      }).catch(err => { status.textContent = "⚠ " + err.message; })
        .finally(() => { saveBtn.disabled = false; });
    });
    clearBtn.addEventListener("click", () => {
      if (!window.confirm("Hapus kunci AI tersimpan?")) return;
      aiFetch("/settings", {
        baseUrl: baseInput.value.trim(),
        model: modelInput.value.trim(),
        apiKey: "", clearKey: true
      }).then(() => {
        keyInput.value = "";
        status.textContent = "Kunci AI dihapus.";
      }).catch(err => { status.textContent = "⚠ " + err.message; });
    });
  }
  if (aiSettingsBtn) aiSettingsBtn.addEventListener("click", showAiSettings);
  if (aiChatBtn) aiChatBtn.addEventListener("click", () => {
    const contact = ensureAiContact();
    activeChannel = "all";
    activeAccount = "all";
    saveData();
    renderChatList(searchInput.value);
    // Chat AI satu-satunya yang membuka area chat; tampilan utama
    // tetap rail kiri + area WhatsApp Web resmi berdampingan.
    app.classList.add("ai-open");
    openChat(contact.id);
  });

  function showManageChannels() {
    openModal("⚙️ Atur Saluran");
    const intro = document.createElement("div");
    intro.className = "wa-account-phone";
    intro.textContent = "Pilih saluran yang tampil di kiri. Saluran yang " +
      "dihapus dari tampilan tidak menghapus akun atau chat apa pun; " +
      "centang lagi untuk menampilkannya kembali.";
    modalBody.appendChild(intro);
    const list = document.createElement("div");
    list.className = "channel-manage-list";
    modalBody.appendChild(list);
    const renderList = () => {
      list.innerHTML = "";
      Object.keys(CHANNELS).filter(k => k !== "ai").forEach(key => {
        const row = document.createElement("label");
        row.className = "channel-manage-row";
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = visibleChannels.includes(key);
        check.addEventListener("change", () => {
          if (check.checked) {
            if (!visibleChannels.includes(key)) visibleChannels.push(key);
          } else {
            visibleChannels = visibleChannels.filter(k => k !== key);
            if (!visibleChannels.length) visibleChannels = ["whatsapp"];
            if (activeChannel === key) activeChannel = "all";
          }
          saveChannelPrefs();
          renderList();
          renderChatList(searchInput.value);
        });
        const icon = channelIconEl(key);
        const label = document.createElement("span");
        label.textContent = CHANNELS[key].label;
        row.append(check, icon, label);
        if (customChannels[key]) {
          const del = document.createElement("button");
          del.type = "button";
          del.className = "btn btn-danger";
          del.textContent = "Hapus";
          del.addEventListener("click", e => {
            e.preventDefault();
            const used = CONTACTS.concat(deletedChats)
              .some(c => channelOf(c) === key);
            if (used) {
              visibleChannels = visibleChannels.filter(k => k !== key);
              if (!visibleChannels.length) visibleChannels = ["whatsapp"];
              saveChannelPrefs();
              window.alert("Saluran ini masih punya chat, jadi hanya " +
                "disembunyikan dari tampilan, datanya tidak dihapus.");
            } else {
              delete customChannels[key];
              delete CHANNELS[key];
              visibleChannels = visibleChannels.filter(k => k !== key);
              if (!visibleChannels.length) visibleChannels = ["whatsapp"];
              saveChannelPrefs();
            }
            renderList();
            renderChatList(searchInput.value);
          });
          row.appendChild(del);
        }
        list.appendChild(row);
      });
    };
    renderList();
    const form = document.createElement("form");
    form.className = "contact-form";
    const title = document.createElement("div");
    title.className = "contact-info-ua-title";
    title.textContent = "＋ Tambah saluran lain";
    const nameLabel = document.createElement("label");
    nameLabel.textContent = "Nama saluran";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.placeholder = "Contoh: TikTok Shop";
    nameInput.maxLength = 40;
    nameInput.required = true;
    nameLabel.appendChild(nameInput);
    const emojiLabel = document.createElement("label");
    emojiLabel.textContent = "Emoji ikon";
    const emojiInput = document.createElement("input");
    emojiInput.type = "text";
    emojiInput.placeholder = "🛍️";
    emojiInput.maxLength = 8;
    emojiLabel.appendChild(emojiInput);
    const addBtn = document.createElement("button");
    addBtn.type = "submit";
    addBtn.className = "btn btn-primary";
    addBtn.textContent = "＋ Tambah saluran";
    form.append(title, nameLabel, emojiLabel, addBtn);
    form.addEventListener("submit", e => {
      e.preventDefault();
      const label = nameInput.value.trim();
      if (!label) return;
      const key = "custom-" + label.toLowerCase()
        .normalize("NFKD").replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "").slice(0, 30) + "-" +
        Date.now().toString(36);
      customChannels[key] = {
        label, emoji: emojiInput.value.trim() || "💬", color: "#607d8b"
      };
      CHANNELS[key] = {
        label, emoji: customChannels[key].emoji,
        color: "#607d8b", icon: ""
      };
      visibleChannels.push(key);
      saveChannelPrefs();
      nameInput.value = "";
      emojiInput.value = "";
      renderList();
      renderChatList(searchInput.value);
    });
    modalBody.appendChild(form);
  }
  if (manageChannelsBtn) {
    manageChannelsBtn.addEventListener("click", showManageChannels);
  }

  // ---------- Menu dropdown (reset & hapus percakapan) ----------
  let openMenu = null;
  function closeMenu() {
    if (openMenu) { openMenu.remove(); openMenu = null; }
  }
  function showMenu(anchorBtn, items) {
    const wasOpen = openMenu && openMenu.dataset.anchor === anchorBtn.id;
    closeMenu();
    if (wasOpen) return;
    const menu = document.createElement("div");
    menu.className = "dropdown-menu";
    menu.setAttribute("role", "menu");
    menu.dataset.anchor = anchorBtn.id;
    items.forEach(it => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dropdown-item" + (it.danger ? " danger" : "");
      btn.textContent = it.label;
      btn.addEventListener("click", () => { closeMenu(); it.action(); });
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);
    const r = anchorBtn.getBoundingClientRect();
    menu.style.top = (r.bottom + 4) + "px";
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)) + "px";
    openMenu = menu;
  }
  document.addEventListener("click", e => {
    if (openMenu && !openMenu.contains(e.target) &&
        e.target !== sidebarMenuBtn && e.target !== chatMenuBtn) closeMenu();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });

  sidebarMenuBtn.addEventListener("click", () => {
    showMenu(sidebarMenuBtn, [
      { label: "＋ Tambah kontak baru", action: showAddContact },
      { label: "🗑️ Chat terhapus" + (deletedChats.length ? " (" + deletedChats.length + ")" : ""), action: showDeletedChats },
      { label: "↺ Kosongkan semua chat", action: resetData }
    ]);
  });
  chatMenuBtn.addEventListener("click", () => {
    const contact = activeContact();
    const items = [];
    if (contact) {
      items.push({ label: "🗑️ Hapus percakapan ini", danger: true, action: () => deleteConversation(contact) });
    }
    items.push(
      { label: "＋ Tambah kontak baru", action: showAddContact },
      { label: "🗑️ Chat terhapus" + (deletedChats.length ? " (" + deletedChats.length + ")" : ""), action: showDeletedChats },
      { label: "↺ Kosongkan semua chat", action: resetData }
    );
    showMenu(chatMenuBtn, items);
  });

  // ---------- Tombol Update ----------
  // Abu-abu = file yang sedang berjalan sama persis dengan GitHub.
  // Kuning cerah = ada file di GitHub yang berbeda dari yang berjalan.
  // Perbandingan isi file (bukan penanda versi tersimpan) supaya tombol
  // tidak pernah mengaku "terbaru" padahal file lokal masih lama.
  const updateBtn = document.getElementById("updateBtn");
  const versionLabel = document.getElementById("versionLabel");
  const RAW_BASE = "https://raw.githubusercontent.com/boyptr46-cyber/ChatgenZ/main/";
  // Cadangan untuk server lama yang belum punya endpoint status:
  // bandingkan juga file backend, bukan hanya tampilan, supaya
  // perbaikan server/bridge tetap terdeteksi sebagai update.
  const UPDATE_FILES = ["index.html", "css/style.css", "js/data.js", "js/app.js",
    "server.py", "wa/bridge.js", "run.bat", "stop.bat", "package.json",
    "manifest.webmanifest", "sw.js"];
  // Cek otomatis tiap 15 detik tanpa klik, dan langsung saat tab
  // kembali terlihat/fokus. Sumber utama: endpoint server lokal yang
  // membandingkan commit Git lokal vs main di GitHub (semua file
  // terdeteksi). File lokal TIDAK di-cache seumur halaman: snapshot
  // lama membuat tombol kuning selamanya walau update sudah terpasang.
  const UPDATE_CHECK_MS = 15000;
  let updateAvailable = false;
  let updateFailed = false;
  let updateBusy = false;       // sedang mengecek manual / mengupdate
  let updateCheckPromise = null;
  let lastUpdateCheckAt = 0;
  let updateLabelTimer = null;
  let installedVersion = null;

  function normalize(text) {
    return text.replace(/\r\n/g, "\n").replace(/\s+$/, "");
  }

  function stateLabel() {
    if (updateFailed && updateAvailable) return "⚠ Gagal update — coba lagi";
    return updateAvailable ? "⬆️ Update sekarang" : "🔄 Cek update";
  }

  function setUpdateLabel(text) {
    if (updateLabelTimer) { clearTimeout(updateLabelTimer); updateLabelTimer = null; }
    updateBtn.textContent = text;
  }

  function flashUpdateLabel(text) {
    setUpdateLabel(text);
    updateLabelTimer = setTimeout(() => {
      updateLabelTimer = null;
      if (!updateBusy) updateBtn.textContent = stateLabel();
    }, 1800);
  }

  function setVersionLabel(localShort, remoteShort) {
    if (!versionLabel) return;
    if (localShort) installedVersion = localShort;
    if (!installedVersion) {
      versionLabel.textContent = "⚠ Versi terpasang tidak diketahui";
      versionLabel.classList.add("has-update");
      return;
    }
    const outdated = !!(remoteShort && remoteShort !== installedVersion);
    versionLabel.classList.toggle("has-update", outdated);
    versionLabel.textContent = "Versi " + installedVersion +
      (outdated ? " → " + remoteShort + " ⚠ belum terpasang" : " ✓");
    versionLabel.title = "Commit yang terpasang di PC ini" +
      (remoteShort && remoteShort !== installedVersion ? "; versi baru di GitHub: " + remoteShort : "; sudah sama dengan GitHub");
  }

  function markUpdate(available) {
    updateAvailable = available;
    if (!available) updateFailed = false;
    updateBtn.classList.toggle("has-update", available);
    updateBtn.title = available
      ? "Ada versi baru di GitHub! Klik untuk update sekarang: server ditutup otomatis, update ditarik, server menyala lagi, halaman memuat ulang"
      : "Klik untuk cek update sekarang ke GitHub; bila ada versi baru langsung diupdate";
    if (!updateBusy) setUpdateLabel(stateLabel());
  }

  function fetchText(url) {
    return fetch(url, { cache: "no-store" }).then(r => {
      if (!r.ok) throw new Error(r.status);
      return r.text();
    });
  }

  function checkViaFiles() {
    const stamp = Date.now();
    return Promise.all(UPDATE_FILES.map(file =>
      Promise.all([
        fetchText(file + "?check=" + stamp).then(normalize),
        fetchText(RAW_BASE + file + "?check=" + stamp).then(normalize)
      ]).then(pair => pair[0] !== pair[1])
    )).then(results => results.some(Boolean));
  }

  // Mengembalikan true (ada update), false (terbaru), atau null (gagal
  // cek). Cek yang tumpang tindih digabung jadi satu permintaan.
  function checkUpdate() {
    if (updateCheckPromise) return updateCheckPromise;
    lastUpdateCheckAt = Date.now();
    updateCheckPromise = fetch("__chatgenz/update-status?check=" + Date.now(), {
      headers: { "X-ChatgenZ-Update": "1" }, cache: "no-store"
    }).then(r => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(status => {
      setVersionLabel(status.localShort, status.remoteShort);
      if (status.lastUpdate && status.lastUpdate.ok === false && status.updateAvailable) {
        updateFailed = true;
      }
      if (status.updateAvailable === null || status.updateAvailable === undefined) {
        updateBtn.title = "Gagal memeriksa update: " + (status.error || "tidak diketahui");
        return null;
      }
      markUpdate(Boolean(status.updateAvailable));
      if (!status.updateAvailable) {
        try { sessionStorage.removeItem("chatgenz_update_clicked"); } catch (e) { /* abaikan */ }
      }
      return Boolean(status.updateAvailable);
    }).catch(() => checkViaFiles().then(available => {
      // Server lama tanpa endpoint status: hasil perbandingan file.
      markUpdate(available);
      return available;
    })).catch(() => {
      // Gagal jaringan: jangan mengaku terbaru, biarkan keadaan terakhir.
      updateBtn.title = "Gagal memeriksa update, periksa koneksi internet";
      return null;
    }).then(result => { updateCheckPromise = null; return result; });
    return updateCheckPromise;
  }

  function reloadFresh() {
    const url = new URL(window.location.href);
    url.searchParams.set("v", String(Date.now()));
    window.location.replace(url.toString());
  }

  function fetchPing() {
    return fetch("__chatgenz/ping?check=" + Date.now(), { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  }

  // Tombol Update benar-benar memperbarui: server lokal menutup dirinya
  // sendiri (tanpa Ctrl+C), menarik versi terbaru dari GitHub, menyala
  // lagi tersembunyi, lalu halaman ini memuat ulang otomatis. Restart
  // dipastikan dari bootId server yang berubah, bukan tebakan waktu.
  function applyUpdate() {
    updateBusy = true;
    updateBtn.disabled = true;
    setUpdateLabel("⏳ Mengupdate…");
    fetchPing().catch(() => null).then(before => {
      const oldBoot = before && before.bootId;
      return fetch("__chatgenz/update", {
        method: "POST",
        headers: { "X-ChatgenZ-Update": "1" },
        cache: "no-store"
      }).then(r => {
        if (!r.ok) throw new Error(r.status);
        setUpdateLabel("⏳ Menunggu server…");
        let sawDown = false;
        let tries = 0;
        const poll = () => {
          tries += 1;
          fetchPing().then(ping => {
            if (sawDown || (oldBoot && ping.bootId && ping.bootId !== oldBoot)) {
              reloadFresh();
            } else if (tries > 90) {
              updateBusy = false;
              updateBtn.disabled = false;
              updateFailed = true;
              setUpdateLabel(stateLabel());
              window.alert("Update belum selesai: server belum restart dengan versi baru.\n\nKlik tombol update untuk coba lagi, atau jalankan run.bat (server lama ditutup otomatis tanpa Ctrl+C).");
            } else {
              setTimeout(poll, 1000);
            }
          }).catch(() => {
            sawDown = true;
            if (tries > 90) {
              updateBusy = false;
              updateBtn.disabled = false;
              updateFailed = true;
              setUpdateLabel(stateLabel());
              window.alert("Server belum menyala lagi setelah update.\n\nJalankan run.bat lagi, server lama di port 1878 akan ditutup otomatis tanpa Ctrl+C.");
            } else {
              setTimeout(poll, 1000);
            }
          });
        };
        setTimeout(poll, 1000);
      });
    }).catch(() => {
      // Server lama belum mendukung update otomatis (misalnya masih
      // http.server biasa): muat ulang sekali, bila tetap kuning
      // arahkan ke run.bat yang menutup server lama otomatis.
      updateBusy = false;
      updateBtn.disabled = false;
      setUpdateLabel(stateLabel());
      let alreadyTried = false;
      try { alreadyTried = sessionStorage.getItem("chatgenz_update_clicked") === "1"; } catch (e) { /* abaikan */ }
      if (alreadyTried) {
        window.alert("File lokal masih versi lama.\n\nJalankan run.bat lagi: server lama di port 1878 ditutup otomatis tanpa Ctrl+C, update ditarik dari GitHub, lalu refresh halaman ini.");
        return;
      }
      try { sessionStorage.setItem("chatgenz_update_clicked", "1"); } catch (e) { /* abaikan */ }
      reloadFresh();
    });
  }

  // Satu klik, tanpa menunggu siklus berikutnya:
  // - tombol kuning "Update sekarang" -> langsung update;
  // - tombol abu-abu "Cek update" -> cek ke GitHub saat itu juga,
  //   bila ada versi baru langsung update, bila tidak tampil "Terbaru".
  updateBtn.addEventListener("click", () => {
    if (updateBusy) return;
    if (updateAvailable) { applyUpdate(); return; }
    updateBusy = true;
    updateBtn.disabled = true;
    setUpdateLabel("⏳ Mengecek…");
    checkUpdate().then(available => {
      updateBusy = false;
      if (available === true) { applyUpdate(); return; }
      updateBtn.disabled = false;
      flashUpdateLabel(available === false ? "✓ Terbaru" : "⚠ Gagal cek — coba lagi");
    });
  });

  checkUpdate();
  setInterval(() => {
    if (updateBusy) return;
    checkUpdate();
  }, UPDATE_CHECK_MS);
  // Kembali ke tab ini: cek lagi sekarang juga, jangan menunggu interval.
  function checkUpdateOnReturn() {
    if (updateBusy || document.hidden) return;
    if (Date.now() - lastUpdateCheckAt < 5000) return;
    checkUpdate();
  }
  document.addEventListener("visibilitychange", checkUpdateOnReturn);
  window.addEventListener("focus", checkUpdateOnReturn);


  // ---------- Sinkronisasi pesan WhatsApp asli ----------
  function normalizeWaJid(jid) {
    const value = String(jid || "").trim();
    const at = value.lastIndexOf("@");
    if (at < 1) return value;
    let domain = value.slice(at + 1).toLowerCase();
    if (domain === "c.us") domain = "s.whatsapp.net";
    return value.slice(0, at).split(":")[0] + "@" + domain;
  }
  function waPhoneOf(jid) {
    const value = String(jid || "");
    // Alamat @lid bukan nomor telepon; jangan tampilkan sebagai nomor.
    if (value.endsWith("@lid")) return "Kontak WhatsApp";
    return "+" + value.split("@")[0].split(":")[0];
  }
  function waDateLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    const yesterday = new Date(today.getTime() - 86400000);
    if (d.toDateString() === today.toDateString()) return "Hari ini";
    if (d.toDateString() === yesterday.toDateString()) return "Kemarin";
    return d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  }
  function waTimeLabel(ts) {
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + "." + String(d.getMinutes()).padStart(2, "0");
  }

  // JID nomor akun WhatsApp sendiri, untuk menyaring alamat sendiri
  // dari alias percakapan orang lain. Alamat sendiri yang ikut
  // tersimpan adalah penyebab balasan terkirim ke nomor pribadi.
  function ownWaJids(accountId) {
    const defs = [
      WA_ACCOUNTS.find(a => a.id === accountId),
      waAccountsState.find(a => a.id === accountId)
    ].filter(Boolean);
    const out = new Set();
    defs.forEach(def => {
      const digits = def.phone ? String(def.phone).replace(/\D/g, "") : "";
      if (digits) out.add(digits + "@s.whatsapp.net");
      (def.ownJids || []).forEach(jid => out.add(normalizeWaJid(jid)));
    });
    return out;
  }
  function ownWaJid(accountId) {
    return [...ownWaJids(accountId)]
      .find(jid => jid.endsWith("@s.whatsapp.net")) || null;
  }
  function waDestinationJid(contact) {
    return normalizeWaJid(contact.waPeerJid || contact.waJid || "");
  }
  function waDestinationIsOwn(contact) {
    return ownWaJids(contact.waAccountId).has(waDestinationJid(contact));
  }
  // Nomor tujuan ringkas tersamar: cukup dikenali Noah sebagai nomor
  // dia, bukan nomor sendiri, tanpa menampilkan nomor penuh.
  function maskedWaDestination(contact) {
    const jid = waDestinationJid(contact);
    const user = jid.split("@")[0] || "";
    if (jid.endsWith("@lid")) {
      return "Alamat tersembunyi WhatsApp •••" + user.slice(-4);
    }
    if (!user) return "—";
    return "+" + user.slice(0, 2) + "•••" + user.slice(-4);
  }

  function maskedWaJid(jid) {
    const value = normalizeWaJid(jid || "");
    const user = value.split("@")[0] || "";
    if (!user) return "—";
    return (value.endsWith("@lid") ? "lid " : "nomor ") +
      "+" + user.slice(0, 2) + "•••" + user.slice(-4);
  }
  function maskedOwnWa(accountId) {
    const own = [...ownWaJids(accountId)];
    return own.length ? own.map(maskedWaJid).join(", ") : "⚠ belum dikenal";
  }

  // Gabungkan pesan dari jembatan WA ke daftar chat. Tiap percakapan
  // melekat pada akun asalnya, jadi topik tiap akun tidak tercampur.
  // baselineSeq: pesan dengan seq <= baseline adalah riwayat lama
  // (history sync / muatan pertama), tidak dihitung belum dibaca.
  let waBaselineSeq = null;
  let waBootId = null;
  let waPollInFlight = false;
  function waContactAliases(contact) {
    return [contact.waJid, contact.waPeerJid, ...(contact.waAliases || [])]
      .map(normalizeWaJid).filter(Boolean);
  }

  function mergePresences(list) {
    (list || []).forEach(item => {
      if (!item || !item.accountId || !item.jid) return;
      waPresences.set(item.accountId + ":" + normalizeWaJid(item.jid), item);
    });
  }
  function presenceOf(contact) {
    if (!contact || !contact.waJid) return null;
    const aliases = [contact.waPeerJid, contact.waJid, ...(contact.waAliases || [])]
      .map(normalizeWaJid).filter(Boolean);
    for (const alias of aliases) {
      const found = waPresences.get(contact.waAccountId + ":" + alias);
      if (found) return found;
    }
    return null;
  }
  function renderPresence(contact) {
    if (!contact || contact.id !== activeId) return;
    if (contact.aiChat) {
      chatStatus.textContent = "Asisten AI · tanya apa saja";
      return;
    }
    const presence = presenceOf(contact);
    if (!presence) {
      chatStatus.textContent = contact.status || "";
      return;
    }
    const fresh = Date.now() - (presence.updatedAt || 0) < 15000;
    if (presence.status === "composing" && fresh) {
      chatStatus.textContent = "sedang mengetik…";
    } else if (presence.status === "recording" && fresh) {
      chatStatus.textContent = "sedang merekam suara…";
    } else if (presence.status === "available") {
      chatStatus.textContent = "online";
    } else if (presence.lastSeen) {
      const d = new Date(presence.lastSeen);
      chatStatus.textContent = "terakhir dilihat " +
        waDateLabel(presence.lastSeen).toLowerCase() + " " +
        String(d.getHours()).padStart(2, "0") + "." +
        String(d.getMinutes()).padStart(2, "0");
    } else {
      chatStatus.textContent = contact.status || "";
    }
  }
  function sendTypingState(contact, state) {
    if (!contact || !contact.waJid) return;
    waFetch("/presence/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: contact.waAccountId,
        jid: contact.waPeerJid || contact.waJid,
        selfChat: contact.waSelfChat === true,
        state
      })
    }).catch(() => { /* mengetik hanya pelengkap */ });
  }

  function mergeWaMessages(messages, isOwnSend, baselineSeq, initialLoad) {
    let changed = false;
    let activeChanged = false;
    (messages || []).forEach(m => {
      try {
        if (!m || !m.accountId || !m.jid || typeof m.text !== "string") return;
        m.jid = normalizeWaJid(m.jid);
        // Semua percakapan personal otomatis tampil di Inbox, terpisah
        // per akun. Pilihan manual hanya penanda nama/alamat yang benar
        // untuk percakapan itu; ia TIDAK menyembunyikan percakapan lain.
        const manualDef = WA_ACCOUNTS.find(a => a.id === m.accountId);
        const manual = manualDef && manualDef.manualPeer;
        if (manual && manual.name && !m.fromMe) {
          const manualAddrs = new Set([manual.remoteJid, manual.peerJid,
            ...(manual.aliases || [])].map(normalizeWaJid).filter(Boolean));
          const msgAddrs = [m.jid, m.peerJid, m.remoteJid, ...(m.aliases || [])]
            .map(normalizeWaJid).filter(Boolean);
          if (msgAddrs.some(a => manualAddrs.has(a))) {
            m.pushName = m.pushName || manual.name;
          }
        }
        // Percakapan yang sama bisa dikenal sebagai @lid di kontak lama
        // dan nomor telepon di pesan baru (atau sebaliknya): cocokkan
        // lewat semua alias yang pernah tersimpan di kontak, bukan
        // hanya waJid/waPeerJid terakhir. Alamat akun sendiri (nomor
        // DAN LID) disaring agar tidak menggabungkan chat orang lain
        // ke chat sendiri.
        const ownJids = ownWaJids(m.accountId);
        const ownJid = ownWaJid(m.accountId);
        const aliasSet = new Set(
          [m.jid, m.peerJid, m.remoteJid, ...(m.aliases || [])]
            .map(normalizeWaJid)
            .filter(a => a && (m.selfChat || !ownJids.has(a))));
        // Chat ke diri sendiri TIDAK PERNAH digabung ke kontak lawan
        // bicara dan sebaliknya, walau aliasnya bertabrakan. Ini akar
        // bersama: chat sendiri menyamar sebagai kontak membuat pesan
        // dia masuk percakapan lain, chat kedua tertelan, dan balasan
        // pergi ke nomor pribadi.
        const sameWa = c => c.waAccountId === m.accountId && c.waJid &&
          !!c.waSelfChat === (m.selfChat === true) &&
          waContactAliases(c).filter(a => m.selfChat || !ownJids.has(a))
            .some(a => aliasSet.has(a));
        const contactJid = [...aliasSet].find(a => a.endsWith("@s.whatsapp.net")) ||
          normalizeWaJid(m.peerJid || "") || m.jid;
        const contactId = "wa:" + m.accountId + ":" + contactJid;
        let contact = CONTACTS.find(c => c.id === contactId) || CONTACTS.find(sameWa);
        let inDeleted = !contact &&
          (deletedChats.find(c => c.id === contactId) || deletedChats.find(sameWa));
        if (inDeleted) contact = inDeleted;
        const accountName = (WA_ACCOUNTS.find(a => a.id === m.accountId) || {}).name ||
          m.accountName || m.accountId;
        if (!contact) {
          contact = {
            id: contactId,
            name: m.selfChat ? "Chat ke diri sendiri (" + accountName + ")"
              : (!m.fromMe && m.pushName) || waPhoneOf(m.jid),
            color: AVATAR_COLORS[Math.abs(String(m.jid).split("").reduce((a, ch) => a + ch.charCodeAt(0), 0)) % AVATAR_COLORS.length],
            status: "WhatsApp · " + accountName,
            channel: "whatsapp",
            tag: accountName,
            waAccountId: m.accountId,
            waAccountName: accountName,
            waJid: m.jid,
            waPeerJid: m.peerJid || null,
            waAliases: [...aliasSet],
            waSelfChat: m.selfChat === true,
            unread: 0,
            messages: []
          };
          ensureUA(contact);
          CONTACTS.unshift(contact);
          changed = true;
        }
        if (!Array.isArray(contact.messages)) contact.messages = [];
        contact.channel = "whatsapp";
        contact.waAccountId = m.accountId;
        contact.waAccountName = accountName;
        contact.waAliases = [...new Set([
          ...waContactAliases(contact), ...aliasSet
        ].filter(a => m.selfChat || contact.waSelfChat || !ownJids.has(a)))];
        // Alamat lawan bicara ditetapkan pesan MASUK; pesan keluar
        // dari HP tidak menimpanya. Nomor akun sendiri tidak pernah
        // dipilih sebagai alamat chat orang lain.
        if (m.peerJid && (!m.fromMe || !contact.waPeerJid ||
            ownJids.has(normalizeWaJid(contact.waPeerJid)))) {
          contact.waPeerJid = normalizeWaJid(m.peerJid);
        }
        if (m.selfChat) contact.waSelfChat = true;
        else if (contact.waPeerJid && !ownJids.has(normalizeWaJid(contact.waPeerJid))) {
          contact.waSelfChat = false;
        }
        const pnAlias = [...aliasSet].find(a =>
          a.endsWith("@s.whatsapp.net") && !ownJids.has(a));
        contact.waJid = pnAlias ||
          (!ownJids.has(m.jid) ? m.jid : contact.waPeerJid) || m.jid;
        if (!m.fromMe && m.pushName &&
            (contact.name === waPhoneOf(m.jid) || contact.name === "Kontak WhatsApp")) {
          contact.name = m.pushName;
        }
        // Gabungkan chat duplikat yang terlanjur terpisah karena alamat
        // berubah LID<->nomor. Tanpa ini pesan kedua tampak membuat
        // chat pertama hilang: isinya pindah ke kontak lain.
        const duplicates = CONTACTS.concat(deletedChats).filter(c =>
          c !== contact && c.waAccountId === m.accountId && c.waJid &&
          !!c.waSelfChat === !!contact.waSelfChat &&
          waContactAliases(c).filter(a => contact.waSelfChat || !ownJids.has(a))
            .some(a => contact.waAliases.includes(a)));
        duplicates.forEach(other => {
          (other.messages || []).forEach(oldMsg => {
            if (!contact.messages.some(x => x.waId === oldMsg.waId)) {
              contact.messages.push(oldMsg);
            }
          });
          contact.unread = (contact.unread || 0) + (other.unread || 0);
          contact.waAliases = [...new Set([
            ...contact.waAliases, ...waContactAliases(other)
          ].filter(a => contact.waSelfChat || !ownJids.has(a)))];
          if (!contact.waPeerJid && other.waPeerJid) contact.waPeerJid = other.waPeerJid;
          const ci = CONTACTS.indexOf(other);
          if (ci !== -1) CONTACTS.splice(ci, 1);
          const di = deletedChats.indexOf(other);
          if (di !== -1) deletedChats.splice(di, 1);
          if (activeId === other.id) {
            activeId = contact.id;
            activeChanged = true;
          }
          if (inDeleted === other) inDeleted = null;
          changed = true;
        });
        contact.messages.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        if (m.source) contact.waLastSource = m.source;
        if (!m.fromMe && m.source) contact.waLastIncomingSource = m.source;

        const waId = m.waMessageId || m.id;
        let existing = contact.messages.find(x =>
          x.waId === m.id || (waId && x.waMessageId === waId &&
            (x.from === "me") === !!m.fromMe));
        let isNew = !existing;
        if (existing) {
          let touched = false;
          if (existing.text !== m.text) { existing.text = m.text; touched = true; }
          if ((existing.from === "me") !== !!m.fromMe) {
            // Tabrakan ID beda arah: jangan timpa pesan lama.
            existing = null;
            isNew = true;
          } else {
            existing.waId = m.id;
            existing.waMessageId = waId;
            if (m.timestamp && existing.ts !== m.timestamp) {
              existing.ts = m.timestamp;
              existing.time = waTimeLabel(m.timestamp);
              existing.date = waDateLabel(m.timestamp);
              touched = true;
            }
            ["media", "quoted", "reactions", "forwarded"].forEach(field => {
              if (m[field] !== undefined &&
                  JSON.stringify(m[field]) !== JSON.stringify(existing[field])) {
                existing[field] = m[field];
                touched = true;
              }
            });
            if (m.deliveryStatus && existing.deliveryStatus !== m.deliveryStatus) {
              existing.deliveryStatus = m.deliveryStatus;
              existing.read = m.deliveryStatus === "read";
              existing.failed = m.deliveryStatus === "failed";
              if (existing.failed) existing.failReason = "WhatsApp melaporkan pesan gagal terkirim.";
              touched = true;
            }
            if (touched) {
              changed = true;
              if (contact.id === activeId) activeChanged = true;
            }
          }
        }
        if (!existing) {
          const localId = contact.messages.some(x => x.waId === m.id)
            ? m.id + "#" + (m.fromMe ? "out" : "in") : m.id;
          contact.messages.push({
            waId: localId,
            waMessageId: waId,
            from: m.fromMe ? "me" : "them",
            text: m.text,
            time: waTimeLabel(m.timestamp),
            date: waDateLabel(m.timestamp),
            ts: m.timestamp,
            read: m.deliveryStatus === "read",
            deliveryStatus: m.deliveryStatus || null,
            failed: m.deliveryStatus === "failed",
            failReason: m.deliveryStatus === "failed"
              ? "WhatsApp melaporkan pesan gagal terkirim." : undefined,
            media: m.media || null,
            quoted: m.quoted || null,
            reactions: m.reactions || [],
            forwarded: !!m.forwarded
          });
          contact.messages.sort((a, b) => (a.ts || 0) - (b.ts || 0));
          changed = true;
        }
        const recent = (m.timestamp || 0) > Date.now() - 6 * 3600000;
        const isFresh = !initialLoad &&
          (baselineSeq === null || baselineSeq === undefined ||
           (m.seq || 0) > baselineSeq || recent);
        if (isNew && !m.fromMe && !isOwnSend && isFresh) {
          if (contact.id !== activeId && recent) {
            contact.unread = (contact.unread || 0) + 1;
          }
          // Chat terhapus yang menerima pesan baru hidup lagi di Inbox,
          // bukan tertelan diam-diam di tempat sampah.
          if (inDeleted) {
            deletedChats.splice(deletedChats.indexOf(contact), 1);
            CONTACTS.unshift(contact);
          }
          // Filter/pencarian aktif tidak boleh menyembunyikan pesan
          // yang baru masuk: pindah ke akun pengirim dan bersihkan
          // pencarian yang tidak cocok.
          if ((activeChannel !== "all" && activeChannel !== "whatsapp") ||
              (activeAccount !== "all" && activeAccount !== m.accountId)) {
            activeChannel = "whatsapp";
            activeAccount = m.accountId;
          }
          if (searchInput.value.trim()) searchInput.value = "";
        }
        // Percakapan aktif paling atas seperti WhatsApp.
        const idx = CONTACTS.indexOf(contact);
        if (idx > 0) { CONTACTS.splice(idx, 1); CONTACTS.unshift(contact); }
        if (contact.id === activeId) activeChanged = true;
      } catch (e) {
        // Satu pesan rusak tidak boleh menghentikan polling selamanya.
        if (window.console) console.warn("Pesan WA dilewati:", e);
      }
    });
    if (changed) {
      saveData();
      renderChatList(searchInput.value);
      const contact = activeContact();
      if (contact && activeChanged) { renderMessages(contact); renderInfo(contact); }
    }
    return changed;
  }

  let waAccountsReady = false;
  let waRebuildEpochs = {};
  function purgeWaAccountContacts(accountId) {
    for (let i = CONTACTS.length - 1; i >= 0; i--) {
      if (CONTACTS[i].waAccountId === accountId) CONTACTS.splice(i, 1);
    }
    for (let i = deletedChats.length - 1; i >= 0; i--) {
      if (deletedChats[i].waAccountId === accountId) deletedChats.splice(i, 1);
    }
    if (activeId && !activeContact()) clearChatArea();
    saveData();
    renderChatList(searchInput.value);
  }
  function pollWaMessages() {
    if (waPollInFlight) return Promise.resolve();
    if (!waAccountsReady) {
      // Identitas akun sendiri harus dikenal SEBELUM pesan pertama
      // digabung; merge yang balapan dengan /accounts membuat alias
      // alamat sendiri mencemari kontak lawan bicara.
      waAccountsReady = true;
      return refreshWaAccounts().then(() => pollWaMessages());
    }
    waPollInFlight = true;
    return waFetch("/messages?since=" + waLastSeq)
      .then(data => {
        // Inbox akun dibangun ulang (di tab ini atau tab lain):
        // buang kontak lokal akun itu dan ambil ulang dari nol.
        const epochs = data.rebuildEpochs || {};
        let rebuilt = false;
        Object.keys(epochs).forEach(accountId => {
          if (waRebuildEpochs[accountId] &&
              waRebuildEpochs[accountId] !== epochs[accountId]) {
            purgeWaAccountContacts(accountId);
            rebuilt = true;
          }
          waRebuildEpochs[accountId] = epochs[accountId];
        });
        if (rebuilt && waLastSeq !== 0) {
          waLastSeq = 0;
          waBaselineSeq = null;
          waPollInFlight = false;
          return pollWaMessages();
        }
        const first = waBaselineSeq === null;
        const bootChanged = !!(data.bootId && waBootId && data.bootId !== waBootId);
        if (data.bootId) waBootId = data.bootId;
        if (first) waBaselineSeq = data.seq || 0;
        mergePresences(data.presences);
        if (data.messages && data.messages.length) {
          mergeWaMessages(data.messages, false, waBaselineSeq, first);
        }
        const active = activeContact();
        if (active) renderPresence(active);
        if (data.reset || (typeof data.seq === "number" && data.seq < waLastSeq)) {
          // Seq server mundur: terima seq baru apa adanya. Math.max
          // lama membuat polling menunggu seq yang tak tercapai dan
          // pesan berikutnya tidak pernah tampil.
          waLastSeq = data.seq || 0;
          waBaselineSeq = Math.min(waBaselineSeq ?? waLastSeq, waLastSeq);
        } else if (data.seq) {
          waLastSeq = Math.max(waLastSeq, data.seq);
        }
        if (bootChanged && !data.reset) {
          // Bridge baru menyala: ambil ulang riwayat tersimpan sekali
          // agar pesan yang seq-nya terlewat saat bridge mati muncul.
          waLastSeq = 0;
          waPollInFlight = false;
          return pollWaMessages();
        }
        if (first) renderChatList(searchInput.value);
      })
      .catch(() => { /* bridge belum jalan: dashboard tetap berfungsi */ })
      .finally(() => { waPollInFlight = false; });
  }

  function refreshWaAccounts() {
    return waFetch("/accounts")
      .then(data => {
        waAccountsState = data.accounts || [];
        syncWaAccounts(waAccountsState);
        const connected = waAccountsState.filter(a => a.status === "terhubung").length;
        if (waAccountsStatus) {
          waAccountsStatus.textContent = connected
            ? "· " + connected + "/" + waAccountsState.length + " terhubung"
            : "· belum terhubung";
        }
        return waAccountsState;
      })
      .catch(() => {
        if (waAccountsStatus) waAccountsStatus.textContent = "· belum terhubung";
        return [];
      });
  }

  // ---------- Mode manual: tampilkan semua mentah ----------
  // Semua percakapan/pesan yang diterima bridge per akun, tanpa
  // penyaringan dan tanpa penggabungan. Noah melihat semuanya lalu
  // memilih manual mana percakapan yang benar; pilihan itu persisten
  // dan dipakai pesan masuk berikutnya serta tujuan balas.
  function showWaRaw(acc) {
    clearInterval(waModalTimer);
    openModal("Semua mentah — akun " + acc.name);
    const intro = document.createElement("div");
    intro.className = "wa-account-phone";
    intro.textContent = "Semua percakapan yang diterima bridge untuk akun " + acc.name +
      ", apa adanya tanpa digabung/dibuang. Semua percakapan personal " +
      "otomatis tampil di Inbox; pilihan manual hanya menandai nama/alamat yang benar.";
    modalBody.appendChild(intro);
    const wrap = document.createElement("div");
    wrap.textContent = "Memuat…";
    modalBody.appendChild(wrap);
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "btn btn-ghost";
    backBtn.textContent = "← Kembali ke Akun WhatsApp";
    backBtn.addEventListener("click", showWaAccounts);
    modalBody.appendChild(backBtn);

    waFetch("/accounts/" + acc.id + "/raw").then(data => {
      wrap.innerHTML = "";
      const convs = data.conversations || [];
      if (!convs.length) {
        wrap.textContent = "Belum ada pesan mentah yang diterima bridge untuk akun ini. " +
          "Minta dia kirim satu pesan baru, atau bangun ulang inbox, lalu buka mode manual ini lagi.";
        return;
      }
      convs.forEach(conv => {
        const card = document.createElement("div");
        card.className = "wa-account-card wa-raw-card" + (conv.chosen ? " chosen" : "");
        const title = document.createElement("div");
        title.className = "wa-account-name";
        title.textContent = (conv.chosen ? "✓ " : "") +
          (conv.name || "Tanpa nama") + " — " + conv.remoteJid +
          (conv.isOwn ? " ⚠ alamat akun sendiri" : "");
        card.appendChild(title);
        const meta = document.createElement("div");
        meta.className = "wa-account-phone";
        meta.textContent =
          (conv.remoteJidAlt ? "alamat lain: " + conv.remoteJidAlt + " · " : "") +
          (conv.participant ? "participant: " + conv.participant + " · " : "") +
          "masuk " + conv.incoming + " · keluar " + conv.outgoing +
          (conv.skipped ? " · dilewati " + conv.skipped : "") +
          (conv.lastAt ? " · terakhir " + waTimeLabel(conv.lastAt) +
            (conv.lastSource ? " (" + conv.lastSource + ")" : "") : "");
        card.appendChild(meta);
        if (conv.lastText) {
          const snippet = document.createElement("div");
          snippet.className = "wa-raw-snippet";
          snippet.textContent = (conv.lastFromMe ? "Kamu: " : "Dia: ") + conv.lastText;
          card.appendChild(snippet);
        }
        const chooseBtn = document.createElement("button");
        chooseBtn.type = "button";
        chooseBtn.className = "btn btn-primary";
        chooseBtn.textContent = conv.chosen
          ? "✓ Ini percakapan pilihanmu" : "✓ Pilih percakapan ini";
        chooseBtn.disabled = !!conv.chosen;
        chooseBtn.addEventListener("click", () => {
          const suggested = conv.name || "";
          const name = window.prompt(
            "Nama kontak untuk percakapan ini:", suggested);
          if (name === null) return;
          if (conv.isOwn && !window.confirm(
              "Alamat ini terdeteksi alamat akun sendiri. Memilihnya berarti " +
              "balasan terkirim ke nomor sendiri. Tetap pilih?")) return;
          chooseBtn.disabled = true;
          chooseBtn.textContent = "Menyimpan pilihan…";
          waFetch("/accounts/" + acc.id + "/manual-peer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              remoteJid: conv.remoteJid,
              remoteJidAlt: conv.remoteJidAlt,
              aliases: conv.aliases,
              name: name.trim() || suggested
            })
          }).then(() => refreshWaAccounts())
            .then(() => {
              // Bangun ulang kontak akun ini dari semua percakapan
              // tersimpan; pilihan manual hanya penanda nama/alamat.
              purgeWaAccountContacts(acc.id);
              waLastSeq = 0;
              waBaselineSeq = null;
              return pollWaMessages();
            })
            .then(() => {
              window.alert("Pilihan manual tersimpan untuk akun " + acc.name +
                ". Semua percakapan personal tetap tampil otomatis di Inbox.");
              closeModal();
            })
            .catch(err => {
              window.alert(err.message);
              chooseBtn.disabled = false;
              chooseBtn.textContent = "✓ Pilih percakapan ini";
            });
        });
        card.appendChild(chooseBtn);
        wrap.appendChild(card);
      });
      const rawTitle = document.createElement("div");
      rawTitle.className = "wa-account-name";
      rawTitle.textContent = "Pesan mentah terakhir (tanpa saring)";
      wrap.appendChild(rawTitle);
      (data.messages || []).slice(0, 100).forEach(e => {
        const row = document.createElement("div");
        row.className = "wa-raw-row";
        row.textContent =
          (e.timestamp ? waTimeLabel(e.timestamp) + " " : "") +
          (e.fromMe ? "keluar" : "masuk") + " · " + (e.remoteJid || "?") +
          (e.pushName ? " · " + e.pushName : "") +
          " · " + (e.source || "") + " · " + (e.decision || "") +
          (e.text ? " — " + e.text : " — (tanpa teks)");
        wrap.appendChild(row);
      });
    }).catch(err => { wrap.textContent = err.message; });
  }

  // ---------- Panel Akun WhatsApp ----------
  let waModalTimer = null;
  function showWaAccounts() {
    openModal("Akun WhatsApp");
    let editingId = null;

    // Form tambah akun baru (di luar daftar agar tidak terhapus refresh).
    const addForm = document.createElement("form");
    addForm.className = "wa-add-account";
    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.placeholder = "Nama akun baru, mis. Gudang";
    addInput.maxLength = 40;
    addInput.setAttribute("aria-label", "Nama akun WhatsApp baru");
    const addBtn = document.createElement("button");
    addBtn.type = "submit";
    addBtn.className = "btn btn-primary";
    addBtn.textContent = "＋ Tambah akun";
    addForm.append(addInput, addBtn);
    addForm.addEventListener("submit", e => {
      e.preventDefault();
      const name = addInput.value.trim();
      if (!name) { addInput.focus(); return; }
      addBtn.disabled = true;
      waFetch("/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name })
      }).then(data => {
        addInput.value = "";
        syncWaAccounts(data.accounts);
        return refresh();
      }).catch(err => window.alert(err.message))
        .finally(() => { addBtn.disabled = false; });
    });
    modalBody.appendChild(addForm);

    const list = document.createElement("div");
    list.id = "waAccountList";
    modalBody.appendChild(list);

    function renderAccounts(accounts, errorText) {
      list.innerHTML = "";
      if (errorText) {
        const err = document.createElement("div");
        err.className = "wa-account-error";
        err.textContent = errorText;
        list.appendChild(err);
      }
      const defs = accounts.length ? accounts : WA_ACCOUNTS;
      defs.forEach(def => {
        const acc = accounts.find(a => a.id === def.id) ||
          { id: def.id, name: def.name, status: "belum-login" };
        const card = document.createElement("div");
        card.className = "wa-account-card";
        const top = document.createElement("div");
        top.className = "wa-account-top";
        if (editingId === acc.id) {
          const editForm = document.createElement("form");
          editForm.className = "wa-edit-account";
          const editInput = document.createElement("input");
          editInput.type = "text";
          editInput.value = acc.name;
          editInput.maxLength = 40;
          editInput.setAttribute("aria-label", "Nama baru akun " + acc.name);
          const saveBtn = document.createElement("button");
          saveBtn.type = "submit";
          saveBtn.className = "btn btn-primary";
          saveBtn.textContent = "Simpan";
          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "btn btn-ghost";
          cancelBtn.textContent = "Batal";
          cancelBtn.addEventListener("click", () => { editingId = null; refresh(); });
          editForm.append(editInput, saveBtn, cancelBtn);
          editForm.addEventListener("submit", e => {
            e.preventDefault();
            const name = editInput.value.trim();
            if (!name) { editInput.focus(); return; }
            saveBtn.disabled = true;
            waFetch("/accounts/" + acc.id + "/rename", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name })
            }).then(data => {
              editingId = null;
              syncWaAccounts(data.accounts);
              return refresh();
            }).catch(err => { window.alert(err.message); saveBtn.disabled = false; });
          });
          top.appendChild(editForm);
          setTimeout(() => { editInput.focus(); editInput.select(); }, 0);
        } else {
          const name = document.createElement("div");
          name.className = "wa-account-name";
          name.textContent = "📱 " + acc.name;
          top.appendChild(name);
        }
        const badge = document.createElement("span");
        badge.className = "wa-status-badge " + acc.status;
        badge.textContent = WA_STATUS_LABEL[acc.status] || acc.status;
        top.appendChild(badge);
        card.appendChild(top);
        if (acc.phone) {
          const phone = document.createElement("div");
          phone.className = "wa-account-phone";
          phone.textContent = acc.phone;
          card.appendChild(phone);
        }
        if (acc.stats) {
          const diag = document.createElement("div");
          diag.className = "wa-account-phone";
          const st = acc.stats;
          const total = (st.received || 0) + (st.imported || 0);
          diag.textContent = "Pesan masuk: " + (st.incoming ?? total) +
            " · tersimpan " + (acc.storedMessages || 0) +
            (st.lastIncomingAt
              ? " · terakhir " + waTimeLabel(st.lastIncomingAt) +
                (st.lastIncomingSource ? " (" + st.lastIncomingSource + ")" : "")
              : " · belum ada pesan masuk terdeteksi") +
            (st.duplicates ? " · duplikat " + st.duplicates : "") +
            (st.skipped
              ? " · dilewati " + st.skipped +
                (st.lastSkipReason ? " (" + st.lastSkipReason + ")" : "")
              : "") +
            (st.lastHistoryAt
              ? " · history " + waTimeLabel(st.lastHistoryAt) +
                " " + (st.lastHistoryImported || 0) + "/" +
                (st.lastHistoryOffered || 0)
              : "");
          card.appendChild(diag);
        }
        if (acc.ownMasked && acc.ownMasked.length) {
          const own = document.createElement("div");
          own.className = "wa-account-phone";
          own.textContent = "Alamat akun sendiri: " + acc.ownMasked.join(", ") +
            (acc.bridgeVersion ? " · bridge v" + acc.bridgeVersion : "") +
            (installedVersion ? " · Versi " + installedVersion +
              (updateAvailable ? " ⚠ ada versi baru, klik Update" : " ✓") : "");
          card.appendChild(own);
        }
        if (acc.manualPeer) {
          const man = document.createElement("div");
          man.className = "wa-account-phone";
          man.textContent = "✓ Pilihan manual: " +
            (acc.manualPeer.name || "percakapan terpilih") + " · " +
            maskedWaJid(acc.manualPeer.peerJid) +
            " — penanda nama/alamat; semua percakapan personal akun " + acc.name +
            " tetap tampil otomatis di Inbox.";
          card.appendChild(man);
        }
        if (Array.isArray(acc.conversations) && acc.conversations.length) {
          const conv = document.createElement("div");
          conv.className = "wa-account-phone wa-diag-conversations";
          conv.textContent = "Percakapan tersimpan: " + acc.conversations.map(c =>
            (c.selfChat ? "⚠diri sendiri" : (c.name || c.peer)) +
            " masuk " + c.incoming + "/keluar " + c.outgoing +
            (c.lastSource ? " (" + c.lastSource + ")" : "")
          ).join(" · ");
          card.appendChild(conv);
        }
        if (acc.lastError) {
          const err = document.createElement("div");
          err.className = "wa-account-error";
          err.textContent = acc.lastError;
          card.appendChild(err);
        }
        if (acc.status === "menunggu-qr" && acc.qrDataUrl) {
          const wrap = document.createElement("div");
          wrap.className = "wa-qr-wrap";
          const img = document.createElement("img");
          img.src = acc.qrDataUrl;
          img.alt = "QR login WhatsApp akun " + acc.name;
          const hint = document.createElement("div");
          hint.className = "wa-qr-hint";
          hint.textContent = "Di HP nomor " + acc.name + ": WhatsApp → Perangkat tertaut → " +
            "Tautkan perangkat, lalu scan QR ini. QR berganti otomatis bila kedaluwarsa.";
          wrap.append(img, hint);
          card.appendChild(wrap);
        }
        const actions = document.createElement("div");
        actions.className = "wa-account-actions";
        if (acc.status === "terhubung" || acc.status === "menunggu-qr" || acc.status === "menghubungkan") {
          const disc = document.createElement("button");
          disc.type = "button";
          disc.className = "btn btn-danger";
          disc.textContent = "Putuskan";
          disc.addEventListener("click", () => {
            if (!window.confirm("Putuskan akun " + acc.name + "? Sesi login di PC ini dihapus, " +
              "untuk masuk lagi harus scan QR ulang. Riwayat chat lokal tetap ada.")) return;
            disc.disabled = true;
            waFetch("/accounts/" + acc.id + "/disconnect", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ logout: true })
            }).then(() => refresh()).catch(err => window.alert(err.message));
          });
          actions.appendChild(disc);
        } else {
          const conn = document.createElement("button");
          conn.type = "button";
          conn.className = "btn btn-primary";
          conn.textContent = acc.hasSession ? "Hubungkan lagi" : "Hubungkan (scan QR)";
          conn.addEventListener("click", () => {
            conn.disabled = true;
            conn.textContent = "Menghubungkan…";
            waFetch("/accounts/" + acc.id + "/connect", { method: "POST" })
              .then(() => refresh())
              .catch(err => { window.alert(err.message); refresh(); });
          });
          actions.appendChild(conn);
          if (acc.hasSession) {
            const disc = document.createElement("button");
            disc.type = "button";
            disc.className = "btn btn-danger";
            disc.textContent = "Putuskan";
            disc.addEventListener("click", () => {
              if (!window.confirm("Putuskan akun " + acc.name + " dan hapus sesi loginnya?")) return;
              waFetch("/accounts/" + acc.id + "/disconnect", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ logout: true })
              }).then(() => refresh()).catch(err => window.alert(err.message));
            });
            actions.appendChild(disc);
          }
        }
        const manualBtn = document.createElement("button");
        manualBtn.type = "button";
        manualBtn.className = "btn btn-primary";
        manualBtn.textContent = "👁 Tampilkan semua (manual)";
        manualBtn.addEventListener("click", () => showWaRaw(acc));
        actions.appendChild(manualBtn);
        const rebuildBtn = document.createElement("button");
        rebuildBtn.type = "button";
        rebuildBtn.className = "btn btn-ghost";
        rebuildBtn.textContent = "🧹 Bangun ulang inbox";
        rebuildBtn.addEventListener("click", () => {
          if (!window.confirm("Bangun ulang inbox akun " + acc.name + "?\n\n" +
            "Riwayat lokal akun ini di dashboard dibuang dan dibangun ulang dari sinkronisasi WhatsApp. " +
            "Sesi login TIDAK dihapus, tidak perlu scan QR ulang.\n\n" +
            "Risiko: pesan yang tidak dikirim ulang WhatsApp saat menyambung lagi tidak kembali ke dashboard " +
            "(tetap ada di HP). Pilihan manual tetap disimpan.")) return;
          rebuildBtn.disabled = true;
          rebuildBtn.textContent = "Membangun ulang…";
          waFetch("/accounts/" + acc.id + "/rebuild-inbox", { method: "POST" })
            .then(() => {
              purgeWaAccountContacts(acc.id);
              waLastSeq = 0;
              waBaselineSeq = null;
              return pollWaMessages();
            })
            .then(() => refresh())
            .catch(err => { window.alert(err.message); refresh(); });
        });
        actions.appendChild(rebuildBtn);
        if (acc.manualPeer) {
          const clearManualBtn = document.createElement("button");
          clearManualBtn.type = "button";
          clearManualBtn.className = "btn btn-ghost";
          clearManualBtn.textContent = "Hapus pilihan manual";
          clearManualBtn.addEventListener("click", () => {
            if (!window.confirm("Hapus pilihan manual akun " + acc.name +
              "? Semua percakapan personal tetap tampil di Inbox; hanya penanda nama/alamatnya yang dihapus.")) return;
            waFetch("/accounts/" + acc.id + "/manual-peer", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ clear: true })
            }).then(() => refreshWaAccounts())
              .then(() => { waLastSeq = 0; waBaselineSeq = null; return pollWaMessages(); })
              .then(() => refresh())
              .catch(err => window.alert(err.message));
          });
          actions.appendChild(clearManualBtn);
        }
        if (editingId !== acc.id) {
          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "btn btn-ghost";
          editBtn.textContent = "✏️ Edit nama";
          editBtn.addEventListener("click", () => {
            editingId = acc.id;
            renderAccounts(waAccountsState, null);
          });
          actions.appendChild(editBtn);
        }
        const connectedNow = acc.status === "terhubung" ||
          acc.status === "menunggu-qr" || acc.status === "menghubungkan";
        if (!connectedNow) {
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "btn btn-danger";
          delBtn.textContent = "🗑️ Hapus akun";
          delBtn.addEventListener("click", () => {
            if (!window.confirm("Hapus akun " + acc.name + " dari dashboard? " +
              "Sesi loginnya ikut dihapus. Chat lama tetap ada dengan label nama terakhir.")) return;
            delBtn.disabled = true;
            waFetch("/accounts/" + acc.id + "/delete", { method: "POST" })
              .then(data => { syncWaAccounts(data.accounts); return refresh(); })
              .catch(err => { window.alert(err.message); refresh(); });
          });
          actions.appendChild(delBtn);
        }
        card.appendChild(actions);
        list.appendChild(card);
      });
    }

    function refresh() {
      return waFetch("/accounts")
        .then(data => {
          waAccountsState = data.accounts || [];
          syncWaAccounts(waAccountsState);
          renderAccounts(waAccountsState, data.depsReady === false
            ? "Dependensi WhatsApp belum terpasang. Jalankan run.bat lagi agar npm install berjalan otomatis."
            : null);
        })
        .catch(err => renderAccounts([], err.message));
    }
    renderAccounts(waAccountsState, null);
    refresh();
    clearInterval(waModalTimer);
    waModalTimer = setInterval(() => {
      if (modalOverlay.hidden) { clearInterval(waModalTimer); return; }
      if (editingId) return; // jangan ganggu saat mengedit nama
      refresh();
    }, 2000);
  }
  if (waAccountsBtn) waAccountsBtn.addEventListener("click", showWaAccounts);

  // ---------- PWA: pasang di Android seperti aplikasi terpisah ----------
  // Service worker hanya jalan di konteks aman (HTTPS Tailscale Serve
  // atau localhost); di alamat HTTP LAN Chrome menolaknya dan yang bisa
  // hanya jalan pintas layar utama — itu batas Chrome, bukan error.
  let deferredInstallPrompt = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });
  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => { /* abaikan */ });
    });
  }

  // ---------- Buka di HP Android (LAN/Tailscale + QR + PIN) ----------
  function showPhoneAccess() {
    openModal("Buka di HP Android");
    const wrap = document.createElement("div");
    wrap.className = "phone-access";
    wrap.textContent = "Memuat alamat akses…";
    modalBody.appendChild(wrap);
    fetch("__chatgenz/access-info", {
      headers: { "X-ChatgenZ-Access": "1" }, cache: "no-store"
    }).then(r => r.json()).then(data => {
      wrap.innerHTML = "";
      if (!data.ok) throw new Error(data.error || "Gagal memuat alamat akses.");
      const intro = document.createElement("p");
      intro.className = "phone-access-intro";
      intro.textContent = "Scan barcode di bawah pakai kamera HP, dashboard langsung " +
        "terbuka di browser HP. Pertama kali HP meminta PIN dashboard" +
        (data.pin ? ": " + data.pin : " (lihat di PC)") +
        ". Setelah itu HP tetap masuk 30 hari.";
      wrap.appendChild(intro);
      const labels = {
        "tailscale-https": "🔒 Tailscale HTTPS — bisa dipasang jadi aplikasi",
        tailscale: "🌐 Tailscale — dari mana saja pakai data seluler",
        lan: "🏠 WiFi yang sama dengan PC",
        localhost: "💻 PC ini saja"
      };
      (data.addresses || []).filter(a => a.kind !== "localhost").forEach(addr => {
        const card = document.createElement("div");
        card.className = "phone-access-card";
        const title = document.createElement("div");
        title.className = "wa-account-name";
        title.textContent = labels[addr.kind] || addr.kind;
        const img = document.createElement("img");
        img.className = "phone-access-qr";
        img.alt = "QR alamat " + addr.url;
        // QR dibuat server lokal; bila gagal, alamat teks tetap bisa diketik.
        fetch("__chatgenz/access-qr?url=" + encodeURIComponent(addr.url), {
          headers: { "X-ChatgenZ-Access": "1" }, cache: "no-store"
        }).then(r => { if (!r.ok) throw new Error("qr"); return r.blob(); })
          .then(blob => { img.src = URL.createObjectURL(blob); })
          .catch(() => { img.remove(); });
        const url = document.createElement("div");
        url.className = "phone-access-url";
        url.textContent = addr.url;
        card.append(title, img, url);
        wrap.appendChild(card);
      });
      if (!(data.addresses || []).some(a => a.kind !== "localhost")) {
        const none = document.createElement("p");
        none.textContent = "Alamat jaringan belum terdeteksi. Pastikan PC tersambung " +
          "WiFi atau Tailscale aktif, lalu buka panel ini lagi.";
        wrap.appendChild(none);
      }
      const guide = document.createElement("div");
      guide.className = "phone-access-guide";
      guide.innerHTML =
        "<strong>Pasang jadi aplikasi di Android (seperti WhatsApp Web " +
        "ditambah ke layar utama):</strong>" +
        "<ol><li>Buka dashboard ini di <strong>Chrome Android</strong> " +
        "(scan QR di atas), masukkan PIN.</li>" +
        "<li>Tekan menu <strong>titik tiga ⋮</strong> di Chrome.</li>" +
        "<li>Pilih <strong>Pasang aplikasi</strong> atau " +
        "<strong>Tambahkan ke layar utama</strong>.</li>" +
        "<li>Ikon ChatgenZ berdiri sendiri di layar utama dan membuka " +
        "dashboard layar penuh seperti aplikasi biasa.</li></ol>" +
        "<p><strong>Jujur soal batasnya:</strong> alamat WiFi/Tailscale " +
        "biasa (http://…) dibatasi Chrome, jadi yang bisa hanya jalan " +
        "pintas layar utama. Pemasangan penuh sebagai aplikasi butuh " +
        "alamat HTTPS. Jalan amannya <strong>Tailscale Serve</strong> " +
        "(hanya di jaringan Tailscale-mu sendiri, tidak terbuka ke " +
        "publik): di PC jalankan sekali " +
        "<code>tailscale serve --bg 1878</code>, lalu QR " +
        "🔒 Tailscale HTTPS akan muncul di panel ini — scan itu dari HP " +
        "dan menu Pasang aplikasi akan tersedia.</p>" +
        "<strong>Cara pakai data seluler (Tailscale, gratis):</strong>" +
        "<ol><li>Pasang Tailscale di PC ini dan di HP Android.</li>" +
        "<li>Login keduanya dengan akun yang sama, nyalakan Tailscale.</li>" +
        "<li>Scan QR Tailscale di atas pakai HP, masukkan PIN.</li></ol>" +
        "<p>Satu WiFi di rumah tidak perlu Tailscale, cukup scan QR WiFi. " +
        "PC harus tetap menyala. Jangan forward port 1878 ke internet; " +
        "PIN jangan dibagikan ke orang lain.</p>" +
        "<strong>Jalan di HP sendiri lewat Termux (tanpa PC):</strong>" +
        "<ol><li>Pasang <strong>Termux dari F-Droid</strong> " +
        "(jangan versi Play Store).</li>" +
        "<li>Di Termux tempel satu baris ini lalu Enter:<br>" +
        "<code>curl -fsSL https://raw.githubusercontent.com/" +
        "boyptr46-cyber/ChatgenZ/main/install-termux.sh | bash</code></li>" +
        "<li>Buka <strong>Chrome Android</strong> ke " +
        "<strong>http://localhost:1878</strong> (bebas PIN di HP ini), " +
        "lalu menu titik tiga ⋮ → Pasang aplikasi / Tambahkan ke " +
        "layar utama.</li>" +
        "<li>Lain kali jalankan <code>bash ~/ChatgenZ/run-termux.sh</code> " +
        "di Termux; berhenti dengan " +
        "<code>bash ~/ChatgenZ/stop-termux.sh</code>.</li></ol>" +
        "<p>Data dan sesi WhatsApp versi Termux tersimpan di HP, " +
        "terpisah dari PC, dan PC tidak perlu menyala. Termux harus " +
        "tetap jalan di latar: izinkan latar dan matikan penghemat " +
        "baterai untuk Termux agar Android tidak menghentikannya.</p>";
      wrap.appendChild(guide);
      if (deferredInstallPrompt) {
        const installBtn = document.createElement("button");
        installBtn.type = "button";
        installBtn.className = "phone-access-install";
        installBtn.textContent = "⬇️ Pasang aplikasi ChatgenZ";
        installBtn.addEventListener("click", () => {
          deferredInstallPrompt.prompt();
          deferredInstallPrompt.userChoice.then(() => { deferredInstallPrompt = null; });
        });
        wrap.appendChild(installBtn);
      }
    }).catch(err => { wrap.textContent = err.message; });
  }
  if (phoneAccessBtn) phoneAccessBtn.addEventListener("click", showPhoneAccess);

  // Dua tab dashboard terbuka bersamaan tidak boleh saling menimpa:
  // tab yang menyimpan data terbaru memberi tahu tab lain lewat
  // event storage, lalu tab lain memuat ulang kontaknya.
  window.addEventListener("storage", e => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      const data = JSON.parse(e.newValue);
      if (Array.isArray(data.contacts)) {
        CONTACTS.length = 0;
        data.contacts.forEach(c => { if (c && c.name) CONTACTS.push(c); });
      }
      if (Array.isArray(data.deletedChats)) {
        deletedChats.length = 0;
        data.deletedChats.forEach(c => { if (c && c.name) deletedChats.push(c); });
      }
      renderChatList(searchInput.value);
      const contact = activeContact();
      if (contact) { renderMessages(contact); renderInfo(contact); }
    } catch (err) { /* abaikan data tab lain yang rusak */ }
  });

  function startWaPolling() {
    if (waPollStarted) return;
    waPollStarted = true;
    refreshWaAccounts();
    pollWaMessages();
    setInterval(pollWaMessages, 3000);
    setInterval(refreshWaAccounts, 5000);
  }

  // ---------- Mulai ----------
  loadData();
  renderChatList("");
  startWaPolling();
  if (window.innerWidth > 900 && CONTACTS.length) openChat(CONTACTS[0].id);
  else clearChatArea();
})();
