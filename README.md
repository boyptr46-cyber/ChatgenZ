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
- Tombol Update abu-abu yang berubah kuning cerah bila ada versi baru di GitHub. Klik tombol kuning itu untuk update sungguhan: server lokal menutup dirinya sendiri (tanpa Ctrl+C), menarik versi terbaru dari GitHub, menyala lagi tersembunyi, lalu halaman memuat ulang otomatis
- Tiap kontak/chat punya profil User Agent Chrome sendiri yang berbeda-beda (Windows, macOS, Linux, Android, iPhone, ChromeOS). Di form tombol "＋ Tambah" ada pilihan User Agent: Otomatis (beda tiap kontak) atau pilih manual dari daftar, lengkap dengan pratinjau UA-nya. UA tampil di daftar chat dan header chat (misalnya "Chrome 131 · Windows"), klik header chat untuk info kontak dan UA lengkapnya
- Kontak, pesan, chat terhapus, dan User Agent tiap chat tersimpan persisten di localStorage browser, jadi tetap ada dan tidak berubah setelah refresh atau dibuka lagi
- Tombol emoji dengan pemilih emoji, tombol lampiran
- Responsif: di layar kecil daftar chat dan ruang chat bergantian dengan tombol kembali

## Cara menjalankan

Di Windows, jalankan **`run.bat`**:

1. Server lama di port 1878 ditutup otomatis dulu — tanpa Ctrl+C dan tanpa prompt Y/N.
2. Update ditarik otomatis dari GitHub (folder yang belum tersambung akan disambungkan; file lokal yang berubah ditimpa versi GitHub). Status berhasil/gagal tampil beberapa detik supaya sempat terbaca.
3. Server menyala **tersembunyi** (lewat `pythonw`, atau jendela hidden bila `pythonw` tidak ada), browser terbuka ke http://localhost:1878, lalu jendela CMD tertutup sendiri.

Untuk menghentikan server tersembunyi itu, jalankan **`stop.bat`** — hanya proses yang mendengarkan port 1878 yang ditutup.

Update juga bisa dari dalam aplikasi: bila tombol Update menyala kuning cerah, klik tombol itu. Server menutup dirinya, menarik update dari GitHub, menyala lagi tersembunyi, dan halaman memuat ulang otomatis.

Cara lain: buka `index.html` langsung di browser, atau jalankan server statis lokal:

```bash
# Python
python3 server.py
# lalu buka http://localhost:1878
```

Untuk hosting, repo ini bisa langsung diterbitkan lewat GitHub Pages (Settings → Pages → Deploy from a branch → `main` / root).

## Struktur

```
index.html      # kerangka halaman
css/style.css   # seluruh tampilan
js/data.js      # daftar kontak awal (kosong)
js/app.js       # logika interaksi chat
server.py       # server lokal tersembunyi port 1878 + endpoint update
run.bat         # tutup server lama, auto update GitHub, jalankan tersembunyi
stop.bat        # hentikan server tersembunyi di port 1878
```
