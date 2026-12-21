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

  // Salinan data awal untuk "Reset data contoh".
  const INITIAL_CONTACTS = JSON.parse(JSON.stringify(CONTACTS));

  let activeId = null;
  let editingMsg = null;
  const replyIndex = {};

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
    if (!msg) return "";
    if (msg.deleted) return "🚫 Pesan ini telah dihapus";
    return (msg.from === "me" ? "✓✓ " : "") + msg.text;
  }

  function renderChatList(filter) {
    const q = (filter || "").trim().toLowerCase();
    chatList.innerHTML = "";
    const visible = CONTACTS.filter(c =>
      !q || c.name.toLowerCase().includes(q) ||
      previewText(lastMessage(c)).toLowerCase().includes(q));

    if (!visible.length) {
      chatList.innerHTML = CONTACTS.length
        ? '<div class="empty-list">Tidak ada chat yang cocok.</div>'
        : '<div class="empty-list">Semua percakapan terhapus.<br>Buka menu ⋮ lalu pilih "Reset data contoh" untuk memunculkannya lagi.</div>';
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
      time.textContent = last.time;
      top.append(name, time);

      const bottom = document.createElement("div");
      bottom.className = "chat-item-bottom";
      const preview = document.createElement("span");
      preview.className = "chat-item-preview" + (last.deleted ? " deleted-preview" : "");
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

      body.append(top, bottom);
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
  function deleteMessage(msg, contact) {
    if (msg.deleted) return;
    if (!window.confirm("Hapus pesan ini?")) return;
    msg.deleted = true;
    msg.text = "";
    msg.edited = false;
    if (editingMsg === msg) cancelEdit();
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
    chatStatus.classList.remove("typing");
    messagesEl.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "empty-chat";
    empty.textContent = "Pilih percakapan di sebelah kiri untuk mulai chat.";
    messagesEl.appendChild(empty);
    app.classList.remove("chat-open");
  }

  function deleteConversation(contact) {
    if (!window.confirm('Hapus seluruh percakapan dengan "' + contact.name + '"?')) return;
    const idx = CONTACTS.indexOf(contact);
    if (idx !== -1) CONTACTS.splice(idx, 1);
    if (activeId === contact.id) clearChatArea();
    renderChatList(searchInput.value);
  }

  function resetData() {
    if (!window.confirm("Reset data contoh? Semua perubahan dan penghapusan akan dikembalikan seperti awal.")) return;
    CONTACTS.length = 0;
    JSON.parse(JSON.stringify(INITIAL_CONTACTS)).forEach(c => CONTACTS.push(c));
    Object.keys(replyIndex).forEach(k => delete replyIndex[k]);
    clearChatArea();
    renderChatList(searchInput.value);
    if (window.innerWidth > 900 && CONTACTS.length) openChat(CONTACTS[0].id);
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
    if (!msg.deleted) {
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
    chatStatus.classList.remove("typing");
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
      renderMessages(contact);
      renderChatList(searchInput.value);
      return;
    }

    const msg = { from: "me", text, time: nowTime(), date: "Hari ini", read: false };
    contact.messages.push(msg);
    renderMessages(contact);
    renderChatList(searchInput.value);

    // Centang berubah jadi biru (dibaca) setelah jeda singkat.
    setTimeout(() => {
      msg.read = true;
      if (activeId === contact.id && CONTACTS.includes(contact)) renderMessages(contact);
    }, 1200);

    // Simulasi balasan otomatis dengan indikator mengetik.
    const typingDelay = 1400 + Math.random() * 900;
    setTimeout(() => {
      if (activeId === contact.id && CONTACTS.includes(contact)) {
        chatStatus.textContent = "mengetik…";
        chatStatus.classList.add("typing");
        const typing = document.createElement("div");
        typing.className = "bubble in typing-bubble";
        typing.id = "typingBubble";
        typing.innerHTML = "<span></span><span></span><span></span>";
        messagesEl.appendChild(typing);
        scrollToBottom();
      }
    }, typingDelay);

    setTimeout(() => {
      if (!CONTACTS.includes(contact)) return; // percakapan sudah dihapus
      const replies = contact.replies;
      const idx = replyIndex[contact.id] || 0;
      replyIndex[contact.id] = idx + 1;
      contact.messages.push({
        from: "them",
        text: replies[idx % replies.length],
        time: nowTime(),
        date: "Hari ini"
      });
      if (activeId === contact.id) {
        chatStatus.textContent = contact.status;
        chatStatus.classList.remove("typing");
        renderMessages(contact);
      } else {
        contact.unread += 1;
      }
      renderChatList(searchInput.value);
    }, typingDelay + 1600 + Math.random() * 1200);
  }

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
      { label: "↺ Reset data contoh", action: resetData }
    ]);
  });
  chatMenuBtn.addEventListener("click", () => {
    const contact = activeContact();
    if (!contact) return;
    showMenu(chatMenuBtn, [
      { label: "🗑️ Hapus percakapan ini", danger: true, action: () => deleteConversation(contact) },
      { label: "↺ Reset data contoh", action: resetData }
    ]);
  });

  // ---------- Tombol Update ----------
  // Abu-abu = versi terbaru. Kuning cerah = ada commit baru di GitHub.
  const updateBtn = document.getElementById("updateBtn");
  const UPDATE_API = "https://api.github.com/repos/boyptr46-cyber/ChatgenZ/commits/main";
  let runningSha = null;   // commit saat halaman dimuat
  let latestSha = null;    // commit terbaru yang diketahui
  try { runningSha = localStorage.getItem("chatgenz_sha") || null; } catch (e) { /* abaikan */ }

  function markUpdate(available) {
    updateBtn.classList.toggle("has-update", available);
    updateBtn.title = available
      ? "Ada versi baru! Klik untuk update"
      : "Sudah versi terbaru";
  }

  function checkUpdate() {
    fetch(UPDATE_API, { headers: { "Accept": "application/vnd.github+json" }, cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(data => {
        if (!data || !data.sha) return;
        latestSha = data.sha;
        if (!runningSha) {
          runningSha = latestSha;
          try { localStorage.setItem("chatgenz_sha", runningSha); } catch (e) { /* abaikan */ }
          markUpdate(false);
        } else {
          markUpdate(latestSha !== runningSha);
        }
      })
      .catch(() => { /* gagal jaringan: tombol tetap abu-abu, tenang */ });
  }

  updateBtn.addEventListener("click", () => {
    if (latestSha && runningSha && latestSha !== runningSha) {
      try { localStorage.setItem("chatgenz_sha", latestSha); } catch (e) { /* abaikan */ }
      const url = new URL(window.location.href);
      url.searchParams.set("v", latestSha.slice(0, 8) + "-" + Date.now());
      window.location.replace(url.toString());
    } else {
      checkUpdate();
      const old = updateBtn.textContent;
      updateBtn.textContent = "✓ Terbaru";
      setTimeout(() => { updateBtn.textContent = old; }, 1800);
    }
  });

  checkUpdate();
  setInterval(checkUpdate, 60000);

  // ---------- Mulai ----------
  renderChatList("");
  if (window.innerWidth > 900 && CONTACTS.length) openChat(CONTACTS[0].id);
})();
