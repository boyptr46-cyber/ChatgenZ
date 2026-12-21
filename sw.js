/* Service worker ChatgenZ (PWA Android).
 *
 * Aman: hanya cangkang aplikasi (shell) yang di-cache — halaman, CSS, JS,
 * manifest, ikon. Data WhatsApp, PIN, dan semua endpoint /__chatgenz/
 * TIDAK PERNAH di-cache; selalu langsung ke server PC.
 *
 * Strategi network-first untuk shell: versi baru dari tombol Update
 * selalu menang, cache hanya cadangan bila PC sedang tidak terjangkau.
 * Cache lama dibersihkan tiap versi service worker ini berubah.
 */
"use strict";

const CACHE = "chatgenz-shell-v1";
const SHELL = [
  "./",
  "./index.html",
  "./css/style.css",
  "./js/data.js",
  "./js/app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL.map(url => new Request(url, { cache: "reload" }))))
      .catch(() => { /* shell belum lengkap (mis. belum login PIN) — abaikan */ })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isShellRequest(url) {
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  if (path.startsWith("/__chatgenz/")) return false; // data/PIN/endpoint: jangan cache
  return path === "/" || path === "/index.html" || path === "/manifest.webmanifest" ||
    path.startsWith("/css/") || path.startsWith("/js/") || path.startsWith("/icons/");
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return; // kirim pesan/login/update: langsung ke server
  const url = new URL(req.url);
  if (!isShellRequest(url)) return; // endpoint sensitif & lain-lain: langsung ke server
  event.respondWith(
    fetch(req).then(res => {
      // Hanya simpan shell yang benar-benar berhasil (bukan halaman PIN 401).
      if (res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() =>
      caches.match(req, { ignoreSearch: true })
        .then(hit => hit || caches.match("./index.html"))
        .then(hit => hit || Response.error())
    )
  );
});
