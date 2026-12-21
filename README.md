# ChatgenZ

Aplikasi chat web dengan tampilan mirip WhatsApp, dibangun dengan HTML, CSS, dan JavaScript murni — tanpa framework dan tanpa build step.

> Catatan: ini simulasi tampilan dan interaksi di sisi browser. Pesan tidak dikirim ke server mana pun; balasan kontak adalah simulasi otomatis lokal. Semua nama dan percakapan contoh bersifat fiktif.

## Fitur

- Sidebar daftar chat: avatar inisial berwarna, nama, pratinjau pesan terakhir, jam, dan badge jumlah pesan belum dibaca
- Pencarian chat yang memfilter daftar secara langsung
- Area chat dengan header kontak (nama + status online/terakhir dilihat), latar pola chat, dan pemisah tanggal
- Bubble pesan masuk/keluar dengan ekor, jam kirim, dan centang dua (abu = terkirim, biru = dibaca)
- Kirim pesan berfungsi (tombol kirim atau Enter), lalu kontak membalas otomatis setelah jeda dengan indikator "mengetik…"
- Edit pesan terkirim (tombol ✏️ pada bubble), link dalam pesan otomatis bisa diklik
- Hapus pesan (tombol 🗑️ pada bubble masuk/keluar) — diganti penanda "🚫 Pesan ini telah dihapus" seperti WhatsApp, dan bisa dipulihkan dengan tombol ↩️ pada bubble-nya
- Hapus percakapan (tombol 🗑️ pada daftar chat atau menu ⋮ di header chat) — pindah ke "Chat terhapus" di menu ⋮, bisa dipulihkan satu per satu atau dihapus permanen
- Tambah kontak baru lewat tombol "＋ Kontak" (nama, status dan emoji opsional), langsung bisa dichat dengan balasan simulasi
- Reset data contoh lewat menu ⋮ untuk mengembalikan semua kontak contoh seperti awal
- Tombol Update abu-abu yang berubah kuning cerah bila ada versi baru di GitHub
- Tombol emoji dengan pemilih emoji, tombol lampiran
- Responsif: di layar kecil daftar chat dan ruang chat bergantian dengan tombol kembali

## Cara menjalankan

Cara paling gampang: buka `index.html` langsung di browser.

Atau jalankan server statis lokal:

```bash
# Python
python3 -m http.server 8000
# lalu buka http://localhost:8000
```

Untuk hosting, repo ini bisa langsung diterbitkan lewat GitHub Pages (Settings → Pages → Deploy from a branch → `main` / root).

## Struktur

```
index.html      # kerangka halaman
css/style.css   # seluruh tampilan
js/data.js      # data kontak & percakapan contoh (fiktif)
js/app.js       # logika interaksi chat
```
