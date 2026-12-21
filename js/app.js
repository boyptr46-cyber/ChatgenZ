// ChatgenZ — aplikasi chat statis mirip WhatsApp (simulasi, tanpa server).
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
  const attachBtn = document.getElementById("attachBtn");
  const editBanner = document.getElementById("editBanner");
  const cancelEditBtn = document.getElementById("cancelEditBtn");
  const sidebarMenuBtn = document.getElementById("sidebarMenuBtn");
  const chatMenuBtn = document.getElementById("chatMenuBtn");
  const newChatBtn = document.getElementById("newChatBtn");
  const modalOverlay = document.getElementById("modalOverlay");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");

  let activeId = null;
  let editingMsg = null;
  // Percakapan yang dihapus menunggu di sini, bisa dipulihkan satu per satu.
  const deletedChats = [];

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
        deletedChats: deletedChats
      }));
    } catch (e) { /* penyimpanan penuh/diblokir: aplikasi tetap jalan */ }
  }
  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (Array.isArray(data.contacts)) {
        CONTACTS.length = 0;
        data.contacts.forEach(c => { if (c && c.name) CONTACTS.push(c); });
      }
      if (Array.isArray(data.deletedChats)) {
        deletedChats.length = 0;
        data.deletedChats.forEach(c => { if (c && c.name) deletedChats.push(c); });
      }
    } catch (e) { /* data rusak: mulai dari keadaan awal */ }
    // Kontak lama yang belum punya UA diberi profil berbeda, lalu disimpan.
    let changed = false;
    CONTACTS.concat(deletedChats).forEach(c => {
      if (!Array.isArray(c.messages)) c.messages = [];
      if (!c.userAgent) { ensureUA(c); changed = true; }
      else if (!c.uaLabel) { ensureUA(c); changed = true; }
    });
    if (changed) saveData();
  }

  function initials(name) {
    return name.replace(/[^\p{L}\s]/gu, "").trim().split(/\s+/)
      .slice(0, 2).map(w => w[0].toUpperCase()).join("") || "?";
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
    return (msg.from === "me" ? "✓✓ " : "") + msg.text;
  }

  function renderChatList(filter) {
    const q = (filter || "").trim().toLowerCase();
    chatList.innerHTML = "";
    const visible = CONTACTS.filter(c =>
      !q || c.name.toLowerCase().includes(q) ||
      previewText(lastMessage(c)).toLowerCase().includes(q) ||
      uaLabel(c).toLowerCase().includes(q));

    if (!visible.length) {
      chatList.innerHTML = CONTACTS.length
        ? '<div class="empty-list">Tidak ada chat yang cocok.</div>'
        : '<div class="empty-list">Belum ada chat.<br>Tekan tombol hijau <strong>＋ Tambah</strong> di atas untuk menambah kontak, atau buka menu ⋮ → "Chat terhapus" untuk memulihkan.</div>';
      return;
    }

    visible.forEach(contact => {
      const last = lastMessage(contact);
      const item = document.createElement("div");
      item.className = "chat-item" + (contact.id === activeId ? " active" : "");
      item.setAttribute("role", "button");
      item.tabIndex = 0;

      const avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.style.background = contact.color;
      avatar.textContent = initials(contact.name);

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

      const uaLine = document.createElement("div");
      uaLine.className = "chat-item-ua";
      uaLine.textContent = "🌐 " + uaLabel(contact);
      uaLine.title = contact.userAgent || "";
      body.append(top, bottom, uaLine);
      item.append(avatar, body, delChatBtn);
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

  function clearChatArea() {
    activeId = null;
    cancelEdit();
    chatAvatar.textContent = "?";
    chatAvatar.style.background = "";
    chatName.textContent = "Pilih chat";
    chatStatus.textContent = "";
    chatUA.textContent = "";
    chatUA.title = "";
    messagesEl.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "empty-chat";
    empty.textContent = CONTACTS.length
      ? "Pilih percakapan di sebelah kiri untuk mulai chat."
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
    saveData();
    clearChatArea();
    renderChatList(searchInput.value);
  }

  function bubbleEl(msg, contact) {
    const bubble = document.createElement("div");
    bubble.className = "bubble " + (msg.from === "me" ? "out" : "in") + (msg.deleted ? " deleted" : "");
    const text = document.createElement("span");
    if (msg.deleted) {
      text.className = "deleted-text";
      text.textContent = "🚫 Pesan ini telah dihapus";
    } else {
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
      ticks.className = "ticks" + (msg.read ? " read" : "");
      ticks.textContent = "✓✓";
      ticks.title = msg.read ? "Dibaca" : "Terkirim";
      meta.appendChild(ticks);
    }
    bubble.append(text, meta);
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
    } else {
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
    return bubble;
  }

  function renderMessages(contact) {
    messagesEl.innerHTML = "";
    const note = document.createElement("div");
    note.className = "encryption-note";
    note.textContent = "🔒 Pesan di ChatgenZ hanya simulasi lokal di browser kamu. Tidak ada data yang dikirim ke server mana pun.";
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
    scrollToBottom();
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function activeContact() {
    return CONTACTS.find(c => c.id === activeId);
  }

  function openChat(id) {
    cancelEdit();
    activeId = id;
    const contact = activeContact();
    if (!contact) { clearChatArea(); renderChatList(searchInput.value); return; }
    contact.unread = 0;
    chatAvatar.textContent = initials(contact.name);
    chatAvatar.style.background = contact.color;
    chatName.textContent = contact.name;
    chatStatus.textContent = contact.status;
    ensureUA(contact);
    chatUA.textContent = "🌐 " + uaLabel(contact);
    chatUA.title = contact.userAgent;
    saveData();
    renderMessages(contact);
    renderChatList(searchInput.value);
    app.classList.add("chat-open");
    messageInput.focus();
  }

  function sendMessage() {
    const contact = activeContact();
    const text = messageInput.value.trim();
    if (!contact || !text) return;
    messageInput.value = "";
    emojiPicker.hidden = true;

    // Mode edit: simpan perubahan ke pesan lama, tandai (diedit).
    if (editingMsg) {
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

    const msg = { from: "me", text, time: nowTime(), date: "Hari ini", read: false };
    contact.messages.push(msg);
    saveData();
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

    form.append(nameLabel, row, uaLabelEl, uaPreview, actions);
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
      const ua = document.createElement("div");
      ua.className = "trash-ua";
      ua.textContent = "🌐 " + uaLabel(contact);
      ua.title = contact.userAgent || "";
      info.append(name, preview, ua);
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
    box.append(name, status, uaTitle, uaText, copyBtn, note);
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
  backBtn.addEventListener("click", () => app.classList.remove("chat-open"));
  cancelEditBtn.addEventListener("click", () => { cancelEdit(); messageInput.focus(); });
  messageInput.addEventListener("keydown", e => {
    if (e.key === "Escape" && editingMsg) cancelEdit();
  });
  attachBtn.addEventListener("click", () => {
    messageInput.value += "📎 ";
    messageInput.focus();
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
  const RAW_BASE = "https://raw.githubusercontent.com/boyptr46-cyber/ChatgenZ/main/";
  const UPDATE_FILES = ["index.html", "css/style.css", "js/data.js", "js/app.js"];
  let updateAvailable = false;
  let updateChecked = false;

  function normalize(text) {
    return text.replace(/\r\n/g, "\n").replace(/\s+$/, "");
  }

  function markUpdate(available) {
    updateAvailable = available;
    updateBtn.classList.toggle("has-update", available);
    updateBtn.title = available
      ? "Ada versi baru di GitHub! Klik untuk update: server ditutup otomatis, update ditarik, server menyala lagi, halaman memuat ulang"
      : "Sudah versi terbaru, sama dengan GitHub";
  }

  function fetchText(url) {
    return fetch(url, { cache: "no-store" }).then(r => {
      if (!r.ok) throw new Error(r.status);
      return r.text();
    });
  }

  function checkUpdate() {
    const stamp = Date.now();
    const jobs = UPDATE_FILES.map(file =>
      Promise.all([
        fetchText(file + "?check=" + stamp),
        fetchText(RAW_BASE + file + "?check=" + stamp)
      ]).then(pair => normalize(pair[0]) !== normalize(pair[1]))
    );
    return Promise.all(jobs)
      .then(results => {
        updateChecked = true;
        const available = results.some(Boolean);
        markUpdate(available);
        if (!available) {
          try { sessionStorage.removeItem("chatgenz_update_clicked"); } catch (e) { /* abaikan */ }
        }
        return available;
      })
      .catch(() => {
        // Gagal jaringan: jangan mengaku terbaru, biarkan keadaan terakhir.
        if (!updateChecked) updateBtn.title = "Gagal memeriksa update, periksa koneksi internet";
        return updateAvailable;
      });
  }

  function reloadFresh() {
    const url = new URL(window.location.href);
    url.searchParams.set("v", String(Date.now()));
    window.location.replace(url.toString());
  }

  // Tombol Update benar-benar memperbarui: server lokal menutup dirinya
  // sendiri (tanpa Ctrl+C), menarik versi terbaru dari GitHub, menyala
  // lagi tersembunyi, lalu halaman ini memuat ulang otomatis.
  function applyUpdate() {
    const old = updateBtn.textContent;
    updateBtn.disabled = true;
    updateBtn.textContent = "⏳ Update…";
    fetch("__chatgenz/update", {
      method: "POST",
      headers: { "X-ChatgenZ-Update": "1" },
      cache: "no-store"
    }).then(r => {
      if (!r.ok) throw new Error(r.status);
      updateBtn.textContent = "⏳ Menunggu server…";
      let sawDown = false;
      let tries = 0;
      const poll = () => {
        tries += 1;
        fetch("__chatgenz/ping?check=" + Date.now(), { cache: "no-store" })
          .then(r => {
            if (!r.ok) throw new Error(r.status);
            if (sawDown || tries > 25) reloadFresh();
            else setTimeout(poll, 1000);
          })
          .catch(() => {
            sawDown = true;
            if (tries > 90) {
              updateBtn.disabled = false;
              updateBtn.textContent = old;
              window.alert("Server belum menyala lagi setelah update.\n\nJalankan run.bat lagi, server lama di port 1878 akan ditutup otomatis tanpa Ctrl+C.");
            } else {
              setTimeout(poll, 1000);
            }
          });
      };
      setTimeout(poll, 1500);
    }).catch(() => {
      // Server lama belum mendukung update otomatis (misalnya masih
      // http.server biasa): muat ulang sekali, bila tetap kuning
      // arahkan ke run.bat yang menutup server lama otomatis.
      updateBtn.disabled = false;
      updateBtn.textContent = old;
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

  updateBtn.addEventListener("click", () => {
    if (updateAvailable) {
      applyUpdate();
    } else {
      checkUpdate().then(available => {
        if (available) return;
        const old = updateBtn.textContent;
        updateBtn.textContent = "✓ Terbaru";
        setTimeout(() => { updateBtn.textContent = old; }, 1800);
      });
    }
  });

  checkUpdate();
  setInterval(checkUpdate, 60000);

  // ---------- Mulai ----------
  loadData();
  renderChatList("");
  if (window.innerWidth > 900 && CONTACTS.length) openChat(CONTACTS[0].id);
  else clearChatArea();
})();
