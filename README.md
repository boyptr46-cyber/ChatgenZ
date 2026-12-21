# ChatgenZ

Aplikasi chat web dengan tampilan mirip WhatsApp, dibangun dengan HTML, CSS, dan JavaScript murni — tanpa framework dan tanpa build step.

> Catatan: ini simulasi tampilan dan interaksi di sisi browser. Pesan tidak dikirim ke server mana pun dan kontak tidak membalas otomatis. Aplikasi mulai dengan daftar chat kosong; kontak ditambahkan sendiri lewat tombol hijau "＋ Tambah".

## Fitur

- Sidebar daftar chat: avatar inisial berwarna, nama, pratinjau pesan terakhir, jam, dan badge jumlah pesan belum dibaca
- Pencarian chat yang memfilter daftar secara langsung
- Area chat dengan header kontak (nama + status online/terakhir dilihat), latar pola chat, dan pemisah tanggal
- Bubble pesan masuk/keluar dengan ekor, jam kirim, dan centang dua (abu = terkirim, biru = dibaca)
- Kirim pesan berfungsi (tombol kirim atau Enter); pesan tampil dengan centang terkirim, tanpa balasan otomatis
- Edit pesan terkirim (tombol ✏️ pada bubble), link dalam pesan otomatis bisa diklik
- Hapus pesan (tombol 🗑️ pada bubble masuk/keluar) — diganti penanda "🚫 Pesan ini telah dihapus" seperti WhatsApp, dan bisa dipulihkan dengan tombol ↩️ pada bubble-nya
- Hapus percakapan (tombol 🗑️ pada daftar chat atau menu ⋮ di header chat) — pindah ke "Chat terhapus" di menu ⋮, bisa dipulihkan satu per satu atau dihapus permanen
- Daftar chat mulai kosong, tanpa kontak contoh. Tombol hijau "＋ Tambah" di header daftar chat selalu terlihat untuk menambah kontak baru (nama, status dan emoji opsional)
- Menu ⋮ → "Kosongkan semua chat" untuk kembali ke keadaan awal kosong
- Tombol hapus 🗑️ selalu terlihat jelas pada tiap item daftar chat, tidak perlu hover
- Tombol Update abu-abu yang berubah kuning cerah bila ada versi baru di GitHub
- Tiap kontak/chat punya profil User Agent Chrome sendiri yang berbeda-beda (Windows, macOS, Linux, Android, iPhone, ChromeOS). Di form tombol "＋ Tambah" ada pilihan User Agent: Otomatis (beda tiap kontak) atau pilih manual dari daftar, lengkap dengan pratinjau UA-nya. UA tampil di daftar chat dan header chat (misalnya "Chrome 131 · Windows"), klik header chat untuk info kontak dan UA lengkapnya
- Kontak, pesan, chat terhapus, dan User Agent tiap chat tersimpan persisten di localStorage browser, jadi tetap ada dan tidak berubah setelah refresh atau dibuka lagi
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
js/data.js      # daftar kontak awal (kosong)
js/app.js       # logika interaksi chat
```
