# ChatgenZ Omnichannel

Dashboard inbox omnichannel: chat dari WhatsApp, Instagram, Facebook Messenger, Telegram, Email, dan Live Chat website dalam satu layar. Dibangun dengan HTML, CSS, dan JavaScript murni — tanpa framework dan tanpa build step.

> Catatan jujur: **WhatsApp tersambung asli ke akun pribadi** (bawaan Marketing, Desain, Toko, Engineer; bisa diedit, ditambah, dan dihapus) lewat jembatan lokal `wa/bridge.js`. Saluran lain (Instagram, Facebook, Telegram, Email, Live Chat) masih **tampilan contoh** — belum tersambung akun asli dan kontaknya tidak membalas otomatis.
>
> ⚠️ Jembatan WhatsApp memakai library tidak resmi **Baileys** yang meniru WhatsApp Web, **bukan** WhatsApp Business API resmi Meta. Secara aturan WhatsApp program tidak resmi dilarang, jadi risiko pembatasan/blokir nomor tetap ada meski pemakaian personal wajar. Pakai hanya untuk membalas orang yang chat duluan (tidak ada fitur kirim massal/broadcast), jangan kirim pesan berantai ke nomor asing, dan nomor tetap aktif serta sesekali dipakai manual di HP.

## Fitur

- **WhatsApp akun asli**: panel "📱 Akun WhatsApp" di kiri berisi akun bawaan Marketing, Desain, Toko, Engineer — masing-masing dengan status (belum login, menunggu scan QR, terhubung, terputus), tombol Hubungkan yang menampilkan QR untuk di-scan dari HP, dan tombol Putuskan. Nama akun bisa diedit (✏️ Edit nama), akun baru bisa ditambah lewat form "＋ Tambah akun" tanpa batas kaku, dan akun bisa dihapus (🗑️ Hapus akun) bila belum terhubung atau setelah diputuskan. Daftar akun tersimpan persisten di `data/wa-accounts.json`; filter per akun dan label chat mengikuti nama terbaru, sesi login tiap akun tetap terpisah berdasarkan id akun yang stabil walau namanya diganti
- Pesan masuk dari tiap akun muncul di inbox dengan chip akun asalnya dan terpisah per topik; ada **filter per akun WhatsApp** selain filter saluran
- Percakapan yang sudah ada sebelum pairing diimpor dari history sync awal WhatsApp (500 pesan terbaru per sinkronisasi), termasuk array `chats` history, `chats.upsert/update`, kontak, dan pemetaan LID/nomor. Pesan live (`notify`), offline (`append`), kutipan, disappearing/view-once, wrapper format baru, stub/dekripsi gagal (tampil sebagai placeholder), dan alamat @lid ditangani; dedupe tidak lagi membuang pesan hanya karena ID stanza sama. Panel akun menampilkan pesan masuk terakhir beserta sumbernya, jumlah tersimpan/duplikat/dilewati beserta alasan terakhir, dan hasil history sync terakhir; log diagnostik ringkas ada di `data/wa-bridge.log` (tanpa isi pesan). Riwayat disimpan sinkron agar seq polling tidak mundur saat bridge ditutup/update, dan chat duplikat LID/nomor di dashboard digabungkan menjadi satu
- Balas dari dashboard terkirim lewat akun yang benar ke orang yang benar, termasuk percakapan dari history sync dan alamat @lid (alias LID/nomor disamakan dan tersimpan). Hanya bisa membalas percakapan yang sudah tersimpan untuk akun itu — tidak ada kirim ke nomor baru dan tidak ada broadcast/massal. Pesan dikirim ke alamat asli percakapan itu (termasuk @lid), menunggu konfirmasi server WhatsApp (message id) sebelum ditandai terkirim, dan centangnya jujur: ✓ terkirim ke server, ✓✓ abu diterima HP orangnya, ✓✓ biru dibaca, ⚠ Gagal terkirim bila ditolak/timeout/socket belum siap. Alamat lawan bicara disimpan eksplisit dari pesan masuk dan balasan **tidak pernah dikirim ke nomor akun sendiri** (kecuali chat ke diri sendiri); panel Detail pelanggan menampilkan nomor tujuan tersamar untuk memastikan. Data lama yang alamatnya terlanjur salah dipulihkan otomatis saat bridge menyala selama alamat lawan bicara pernah tersimpan — tidak perlu scan QR ulang; bila alamat lawan belum pernah tersimpan, minta dia kirim satu pesan baru lalu balas lagi. Pesan lama yang benar-benar tidak pernah tersimpan di bridge tidak bisa dimunculkan dari dashboard saja; pemulihannya hanya bila WhatsApp mengirim ulang lewat history sync saat reconnect/pairing atau dia mengirim pesan baru
- Sesi login tiap akun dan riwayat chat tersimpan lokal di folder `data/` di PC ini (di-gitignore, tidak pernah di-push ke GitHub), jadi tidak hilang saat server restart dan akun tersambung lagi otomatis

- **Rail filter saluran** di kiri: Semua saluran, WhatsApp, Instagram, Facebook Messenger, Telegram, Email, Live Chat — tiap saluran ada ikon berwarna khas, jumlah percakapan, dan badge belum dibaca. Klik untuk menyaring inbox
- Tiap chat ada badge ikon saluran di avatar, chip nama saluran, label topik (stok, ongkir, komplain, dan lain-lain), pratinjau pesan, jam, dan badge belum dibaca
- Header chat menampilkan kontak plus saluran asalnya; kolom balas menyesuaikan, misalnya "Balas via Instagram…", dan tombol kirim berwarna saluran itu
- Panel **Detail pelanggan** di kanan (layar lebar): saluran asal, label, jumlah pesan, dan profil User Agent
- Data contoh realistis: pelanggan toko bertanya stok, harga, ongkir, resi, garansi, tukar ukuran, sampai komplain dan permintaan penawaran lewat email
- Tambah kontak/chat baru dengan **pilihan saluran** di form tombol "＋ Tambah"

- Sidebar daftar chat: avatar inisial berwarna, nama, pratinjau pesan terakhir, jam, dan badge jumlah pesan belum dibaca
- Pencarian chat yang memfilter daftar secara langsung
- Area chat dengan header kontak (nama + status online/terakhir dilihat), latar pola chat, dan pemisah tanggal
- Bubble pesan masuk/keluar dengan ekor, jam kirim, dan centang dua (abu = terkirim, biru = dibaca)
- Kirim pesan berfungsi (tombol kirim atau Enter); pesan tampil dengan centang terkirim, tanpa balasan otomatis
- Edit pesan terkirim (tombol ✏️ pada bubble), link dalam pesan otomatis bisa diklik
- Hapus pesan (tombol 🗑️ pada bubble masuk/keluar) — diganti penanda "🚫 Pesan ini telah dihapus" seperti WhatsApp, dan bisa dipulihkan dengan tombol ↩️ pada bubble-nya
- Hapus percakapan (tombol 🗑️ pada daftar chat atau menu ⋮ di header chat) — pindah ke "Chat terhapus" di menu ⋮, bisa dipulihkan satu per satu atau dihapus permanen
- Tombol hijau "＋ Tambah" di header daftar chat selalu terlihat untuk menambah kontak baru (nama, saluran, status dan emoji opsional). Kontak lama buatan sendiri tetap dipertahankan saat data contoh omnichannel pertama kali digabungkan
- Menu ⋮ → "Kosongkan semua chat" untuk kembali ke keadaan awal kosong
- Tombol hapus 🗑️ selalu terlihat jelas pada tiap item daftar chat, tidak perlu hover
- Tombol "🔄 Cek update" mengecek GitHub otomatis tiap 15 detik tanpa klik (dan langsung saat tab kembali dibuka) dengan membandingkan commit Git lokal vs main di GitHub, jadi perubahan file apa pun terdeteksi, lalu berubah kuning cerah "⬆️ Update sekarang" bila ada versi baru. Tombol ini ada di rail kiri dashboard (bukan di header Inbox, agar daftar chat dan area chat tampil penuh dan lebar). Label "Versi xxxxxxx" di bawah tombol menunjukkan commit yang terpasang; setelah update berhasil tombol kembali abu-abu. Bila update gagal, tombol menampilkan "⚠ Gagal update — coba lagi". Satu klik saja: klik saat abu-abu langsung mengecek saat itu juga dan bila ada versi baru langsung update, klik saat kuning langsung update — tanpa menunggu siklus cek berikutnya. Saat update, server lokal menutup dirinya sendiri (tanpa Ctrl+C), menarik versi terbaru dari GitHub, menyala lagi tersembunyi, lalu halaman memuat ulang otomatis
- Tiap kontak/chat punya profil User Agent Chrome sendiri yang berbeda-beda (Windows, macOS, Linux, Android, iPhone, ChromeOS). Di form tombol "＋ Tambah" ada pilihan User Agent: Otomatis (beda tiap kontak) atau pilih manual dari daftar, lengkap dengan pratinjau UA-nya. UA tampil di daftar chat dan header chat (misalnya "Chrome 131 · Windows"), klik header chat untuk info kontak dan UA lengkapnya
- Kontak, pesan, chat terhapus, dan User Agent tiap chat tersimpan persisten di localStorage browser, jadi tetap ada dan tidak berubah setelah refresh atau dibuka lagi
- Tombol emoji dengan pemilih emoji
- Responsif: di layar kecil daftar chat dan ruang chat bergantian dengan tombol kembali

## Cara menjalankan

Syarat WhatsApp asli: **Node.js LTS** terpasang (https://nodejs.org) selain Python dan Git. Dependensi WhatsApp (`npm install`) dipasang otomatis sekali oleh `run.bat` tanpa prompt.

Di Windows, jalankan **`run.bat`**:

1. Server lama di port 1878 dan jembatan WhatsApp lama di port 1879 ditutup otomatis dulu — tanpa Ctrl+C dan tanpa prompt Y/N. Sesi login WhatsApp di folder `data/` tidak disentuh.
2. Update ditarik otomatis dari GitHub (folder yang belum tersambung akan disambungkan; file lokal yang berubah ditimpa versi GitHub). Status berhasil/gagal tampil beberapa detik supaya sempat terbaca.
3. Dependensi WhatsApp dipasang sekali bila belum ada.
4. Server dan jembatan WhatsApp menyala **tersembunyi**, browser terbuka ke http://localhost:1878, lalu jendela CMD tertutup sendiri.
5. Di dashboard, klik **📱 Akun WhatsApp**, tekan Hubungkan pada akun Marketing, lalu scan QR dari HP nomor itu (WhatsApp → Perangkat tertaut → Tautkan perangkat). Ulangi untuk Desain, Toko, dan Engineer.

### Mode manual & pemulihan inbox

Chat ke diri sendiri tidak pernah digabung ke kontak lawan bicara dan sebaliknya; alamat percakapan ditentukan `remoteJid`/`remoteJidAlt`, bukan `participant` (pada pesan keluar itu alamat perangkat sendiri). Panel **📱 Akun WhatsApp** menampilkan diagnostik per akun: alamat akun sendiri tersamar, versi bridge, ringkasan percakapan tersimpan (chat diri sendiri ditandai ⚠, jumlah masuk/keluar, sumber pesan terakhir), dan detail chat menampilkan alamat percakapan, alamat lawan bicara, alamat akun sendiri, serta versi terpasang — satu screenshot cukup untuk melihat akar masalah.

Bila identitas percakapan lama sudah tercampur, ada dua jalan pemulihan tanpa scan QR ulang:

- **👁 Tampilkan semua (manual)** per akun: semua percakapan/pesan mentah yang diterima bridge ditampilkan apa adanya tanpa penyaringan dan tanpa penggabungan (alamat, nama, arah, waktu, cuplikan, keputusan tersimpan/dilewati). Tekan **✓ Pilih percakapan ini** pada percakapan yang benar dan beri nama kontaknya; pilihan manual tersimpan persisten di `data/wa-manual.json` sebagai penanda nama/alamat yang benar dan dipakai untuk tujuan balas percakapan itu. Semua percakapan personal dari akun terhubung tetap otomatis tampil di Inbox, terpisah per akun, tanpa harus memilih manual satu per satu; pilihan manual tidak menyembunyikan percakapan lain. Pilihan bisa dihapus dari panel akun.
- **🧹 Bangun ulang inbox** per akun: riwayat lokal dan log mentah akun itu dibuang lalu socket disambung ulang dengan sesi login yang sama agar sinkronisasi WhatsApp membangun inbox bersih. Sesi login tidak dihapus. Risiko: pesan yang tidak dikirim ulang WhatsApp saat reconnect tidak kembali ke dashboard (tetap ada di HP), jadi pakai mode manual dulu bila percakapannya masih terlihat di sana.

### Buka di HP Android (WiFi / data seluler via Tailscale)

Server mendengarkan port 1878 di jaringan lokal dan Tailscale, jadi dashboard bisa dibuka dari HP Android. Di PC tidak perlu PIN; dari HP wajib **PIN dashboard** 6 digit yang dibuat otomatis sekali dan tersimpan di `data/dashboard-pin.json` (di-gitignore). PIN tampil di jendela `run.bat` dan panel **📱 Buka di HP (QR)** di dashboard. Setelah PIN benar, HP tetap masuk 30 hari (cookie sesi). PIN salah dibatasi 5 kali per 5 menit. Ganti PIN: hapus `data/dashboard-pin.json`, jalankan `run.bat` lagi (sesi HP lama gugur). Folder `data/` (sesi WhatsApp) dan file server tidak pernah disajikan ke jaringan; endpoint WhatsApp/update dari HP tetap wajib sesi PIN + header khusus.

1. **Satu WiFi**: scan QR "WiFi yang sama" di panel 📱 Buka di HP (QR), atau ketik alamat LAN yang tampil di `run.bat`, lalu masukkan PIN.
2. **Data seluler**: pasang **Tailscale** (gratis) di PC dan HP Android, login akun yang sama di keduanya, nyalakan, lalu scan QR Tailscale di panel itu dan masukkan PIN. PC harus tetap menyala.
3. **Jangan forward port 1878 ke internet** dan jangan bagikan PIN; Tailscale adalah jalan masuk pribadinya.

Tampilan Android responsif: daftar chat dan ruang chat bergantian dengan tombol kembali, filter akun dan panel Akun WhatsApp tetap terjangkau dari strip atas.

### Pasang jadi aplikasi di Android (PWA, satu aplikasi web)

Dashboard ini adalah **PWA**: di Chrome Android tekan menu **titik tiga ⋮ → Pasang aplikasi / Tambahkan ke layar utama**, lalu ikon ChatgenZ berdiri sendiri di layar utama dan membuka dashboard layar penuh seperti aplikasi biasa (seperti WhatsApp Web ditambah ke layar utama). Isinya tetap dashboard yang sama dari PC ini — PC harus menyala, PIN dan sesi WhatsApp tidak berubah. Service worker hanya meng-cache cangkang aplikasi (halaman/CSS/JS/ikon) dengan strategi network-first; data WhatsApp, PIN, dan endpoint `/__chatgenz/` tidak pernah di-cache, jadi update dari tombol Update tidak tertahan cache lama.

Batas jujurnya: Chrome hanya mengizinkan pemasangan penuh dari alamat **HTTPS** (atau localhost). Alamat WiFi/Tailscale biasa `http://…:1878` hanya bisa jalan pintas layar utama. Jalan aman untuk HTTPS tanpa membuka ke publik adalah **Tailscale Serve** (hanya di tailnet sendiri): jalankan sekali di PC `tailscale serve --bg 1878`, sesudah itu panel 📱 Buka di HP (QR) menampilkan QR **🔒 Tailscale HTTPS** (`https://<nama-pc>.ts.net`); scan dari HP, masukkan PIN, lalu menu Pasang aplikasi tersedia. Ikon PNG 192/512/maskable dibuat server saat diminta (`/icons/…`), jadi repo tetap tanpa file biner.

Untuk menghentikan server dan jembatan WhatsApp tersembunyi itu, jalankan **`stop.bat`** — hanya proses di port 1878 dan 1879 yang ditutup, sesi login tidak dihapus.

### Jalan di HP Android sendiri lewat Termux (tanpa PC)

ChatgenZ juga bisa jalan **di HP Android itu sendiri** lewat **Termux**, seperti voice clone yang jalan di Termux lalu dibuka dari Chrome Android: server dan jembatan WhatsApp ada di HP, dashboard dibuka di `http://localhost:1878`, data dan sesi WhatsApp tersimpan di folder `ChatgenZ/data` **di HP, terpisah dari PC**, dan PC tidak perlu menyala. Di HP ini sendiri bebas PIN karena server hanya mendengar `127.0.0.1` (tidak terbuka ke WiFi/internet). Karena alamatnya localhost, Chrome Android mengizinkan pemasangan PWA penuh: menu titik tiga ⋮ → Pasang aplikasi / Tambahkan ke layar utama.

1. Pasang **Termux dari F-Droid** (versi Play Store sudah lama tidak diperbarui, jangan pakai itu).
2. Buka Termux, tempel **satu baris** ini lalu Enter — paket git/python/nodejs dipasang, repo diambil ke `~/ChatgenZ`, dependensi WhatsApp dipasang, lalu server langsung dijalankan:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/boyptr46-cyber/ChatgenZ/main/install-termux.sh | bash
   ```

3. Buka **Chrome Android** ke **http://localhost:1878**, lalu menu titik tiga ⋮ → **Pasang aplikasi / Tambahkan ke layar utama** agar ikonnya berdiri sendiri seperti aplikasi biasa.
4. Di dashboard klik **📱 Akun WhatsApp**, Hubungkan tiap akun dan scan QR dari WhatsApp nomor itu — sesinya tersimpan di HP ini, terpisah dari sesi di PC.
5. Lain kali cukup jalankan `bash ~/ChatgenZ/run-termux.sh` di Termux (update GitHub ditarik dulu bila ada, server + bridge jalan di latar, alamat dan PIN bila ada ditampilkan). Berhenti: `bash ~/ChatgenZ/stop-termux.sh` — sesi WhatsApp tidak dihapus.

Catatan jujur: **Termux harus tetap jalan di latar** selama dashboard dipakai. Penghemat baterai Android bisa menghentikan Termux (dashboard lalu tidak bisa dibuka sampai `run-termux.sh` dijalankan lagi): izinkan Termux jalan di latar, matikan penghemat baterai/optimasi baterai untuk Termux, dan kunci notifikasi Termux bila HP menyediakan pilihan itu. Skrip juga meminta `termux-wake-lock` bila Termux:API terpasang.

Update juga bisa dari dalam aplikasi: tombol "🔄 Cek update" mengecek GitHub tiap 15 detik (perbandingan commit, semua file) dan berubah kuning "⬆️ Update sekarang" bila ada versi baru. Klik tombol itu kapan saja — saat abu-abu ia mengecek saat itu juga lalu langsung update bila ada versi baru, saat kuning ia langsung update. Server menutup dirinya, menarik update dari GitHub, menyala lagi tersembunyi, dan halaman memuat ulang otomatis.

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
manifest.webmanifest # PWA: nama/ikon/display standalone
sw.js           # service worker: cache cangkang saja, data tidak di-cache
css/style.css   # seluruh tampilan
js/data.js      # data contoh pelanggan omnichannel
js/app.js       # logika interaksi chat
server.py       # server lokal tersembunyi port 1878 + endpoint update + proxy WhatsApp
wa/bridge.js    # jembatan WhatsApp banyak akun (Baileys) di 127.0.0.1:1879
package.json    # dependensi Node jembatan WhatsApp
run.bat         # tutup server lama, auto update GitHub, npm install sekali, jalankan tersembunyi
stop.bat        # hentikan server (1878) dan jembatan WhatsApp (1879)
install-termux.sh # install sekali jalan di Termux Android (pkg, clone, npm install, jalankan)
run-termux.sh   # update GitHub lalu jalankan server+bridge di latar, localhost:1878 bebas PIN
stop-termux.sh  # hentikan ChatgenZ di Termux, sesi WhatsApp tidak dihapus
data/           # sesi login WhatsApp + riwayat chat lokal (di-gitignore, jangan di-push)
```

### Fitur seperti WhatsApp Web (bertahap)

- **Media**: kirim gambar, video, file/dokumen, dan voice note dari tombol 📎/🎙️ di composer; media masuk tampil di bubble (gambar bisa diklik, suara/video bisa diputar, dokumen bisa diunduh). Batas jelas **16 MB** per file. Media tersimpan lokal di `data/wa-media/` (di-gitignore) dan hanya disajikan server untuk PC ini sendiri atau HP yang sudah masuk PIN; media lebih besar dari 16 MB ditandai dan dibuka di WhatsApp HP.
- **Interaksi**: tombol pada bubble WhatsApp untuk **balas kutip** ↩️, **reaksi emoji** 😊, dan **teruskan** ↪️ ke percakapan lain di akun WhatsApp yang sama. Reaksi masuk menempel di pesan target, bukan bubble baru.
- **Status**: header chat menampilkan online, terakhir dilihat, dan sedang mengetik/merekam bila WhatsApp membagikannya (privasi lawan bicara bisa menyembunyikannya). Saat Noah mengetik balasan, status mengetik dikirim sewajarnya.
- **Chat AI**: tombol **🤖 Chat AI** membuka chat asisten seperti Meta AI tampilannya, tetapi isinya AI pilihan Noah sendiri, bukan Meta AI. Tombol **🤖 Bantu balas** di composer menyusun draf dari percakapan yang dibuka; draf hanya mengisi kotak teks dan Noah memeriksa lalu mengirim sendiri. Isi chat hanya dikirim ke AI saat tombol itu ditekan.
- **Pengaturan AI**: tombol **⚙️ Pengaturan AI** untuk mengisi alamat endpoint OpenAI-compatible, model, dan kunci API milik Noah sendiri. Kunci tersimpan lokal di `data/ai-settings.json` (di-gitignore), tidak masuk GitHub, dan tidak pernah ditampilkan kembali setelah disimpan. Bawaan endpoint `https://api.openai.com/v1` dan model `gpt-4o-mini`; endpoint/model bisa diganti penyedia lain yang OpenAI-compatible.
- **WhatsApp Web resmi**: tampilan utama hanya **dashboard rail kiri + area WhatsApp Web resmi di kanan**; daftar Inbox chat di tengah dan area chat dashboard tidak ditampilkan. WhatsApp memblokir penempelan iframe sehingga panel di dalam dashboard selalu kosong, jadi klik **nama akun WhatsApp** di rail kiri atau tombol **🌐 WhatsApp Web resmi** langsung membuka WhatsApp Web resmi di **jendela berdampingan separuh layar kanan**, dashboard tetap di kiri (Meta AI dan fitur resmi; di Android terbuka di satu tab browser sebelah). Klik berikutnya memakai tab/jendela yang sama dan hanya memfokuskannya, tidak menumpuk tab baru. Area kanan punya tombol **← Kembali ke dashboard ChatgenZ**; di Android balik ke dashboard lewat ikon tab (kotak berisi angka) di Chrome lalu pilih tab ChatgenZ. Bila Chrome tetap membuat tab baru, tutup tab WhatsApp Web yang berlebih dan sisakan satu. Login tersimpan di browser itu sehingga balik lagi tidak scan QR ulang, tetapi hanya **satu akun**: klik nama akun lain tidak mengganti akun WhatsApp Web-nya. Tombol Update tetap di rail dashboard. Chat AI tetap ada: tombol **🤖 Chat AI** membuka area chat AI saja, tombol kembali balik ke area kanan.
- **Mode desktop**: tombol **🖥️ Mode desktop** di rail kiri memaksa tampilan lebar seperti PC (lebar 1280) walau dashboard dibuka di HP Android, seperti mode situs desktop Chrome. Klik lagi untuk kembali ke tampilan HP. Pilihan tersimpan lokal di browser perangkat itu.
- **Atur Saluran**: tombol **⚙️ Atur** di samping label Saluran untuk menambah/menghapus saluran dari rail kiri seperlunya, termasuk menambah saluran lain dengan nama dan emoji sendiri. Pengaturan tersimpan lokal di browser. Menghapus saluran dari tampilan tidak menghapus akun atau chat; centang lagi untuk menampilkannya kembali. Bawaan yang tampil hanya WhatsApp agar rail tidak penuh saluran contoh yang tidak dipakai.
