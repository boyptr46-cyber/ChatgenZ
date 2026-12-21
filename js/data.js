// ChatgenZ Omnichannel — data contoh tampilan dashboard.
// Ini BUKAN akun asli: belum tersambung ke WhatsApp, Instagram, Facebook,
// Telegram, Email, atau Live Chat sungguhan. Semua pesan hanya simulasi
// lokal di browser. Kontak buatan sendiri ditambah lewat tombol "＋ Tambah".
const CONTACTS = [
  {
    id: "omni-wa-sari", name: "Sari Wulandari", channel: "whatsapp",
    color: "#e65100", status: "online", unread: 2, tag: "Tanya stok",
    messages: [
      { from: "in", text: "Halo kak, sepatu running warna putih ukuran 39 masih ada stoknya?", time: "13.42", date: "Hari ini" },
      { from: "in", text: "Kalau ada saya mau ambil 2 pasang sekalian, ada diskon?", time: "13.43", date: "Hari ini" }
    ]
  },
  {
    id: "omni-ig-dinda", name: "@dinda.fashion", channel: "instagram",
    color: "#c2185b", status: "Aktif 5 menit lalu", unread: 3, tag: "Tanya harga",
    messages: [
      { from: "in", text: "Kak dress yang di postingan terakhir harganya berapa ya?", time: "13.31", date: "Hari ini" },
      { from: "in", text: "Yang warna sage masih ready ukuran M?", time: "13.32", date: "Hari ini" },
      { from: "in", text: "Ditunggu ya kak 🙏", time: "13.35", date: "Hari ini" }
    ]
  },
  {
    id: "omni-live-2841", name: "Pengunjung Website #2841", channel: "livechat",
    color: "#4527a0", status: "Sedang di halaman produk", unread: 2, tag: "Garansi",
    messages: [
      { from: "in", text: "Halo, tas kulit ini garansinya berapa lama?", time: "13.20", date: "Hari ini" },
      { from: "in", text: "Kalau jahitannya lepas bisa klaim di mana?", time: "13.21", date: "Hari ini" }
    ]
  },
  {
    id: "omni-wa-budi", name: "Budi Hartono", channel: "whatsapp",
    color: "#2e7d32", status: "online", unread: 1, tag: "Ongkir",
    messages: [
      { from: "in", text: "Mas, ongkir ke Surabaya untuk 3 kg berapa?", time: "12.58", date: "Hari ini" },
      { from: "me", text: "Halo kak Budi, untuk 3 kg ke Surabaya ongkirnya Rp36.000, estimasi 2-3 hari kerja ya.", time: "13.02", date: "Hari ini", read: true },
      { from: "in", text: "Oke mas, saya checkout sekarang ya", time: "13.05", date: "Hari ini" }
    ]
  },
  {
    id: "omni-tg-fajar", name: "Fajar Nugroho", channel: "telegram",
    color: "#1565c0", status: "online", unread: 2, tag: "Grosir",
    messages: [
      { from: "in", text: "Bang, katalog harga grosir kaos polos bisa dikirim?", time: "12.47", date: "Hari ini" },
      { from: "in", text: "Rencana ambil 100 pcs untuk komunitas", time: "12.48", date: "Hari ini" }
    ]
  },
  {
    id: "omni-fb-maya", name: "Maya Kusuma", channel: "facebook",
    color: "#6d4c41", status: "Aktif 22 menit lalu", unread: 1, tag: "Komplain",
    messages: [
      { from: "in", text: "Halo admin, pesanan saya yang datang warnanya beda dari yang saya pesan. Order #INV-2093.", time: "12.30", date: "Hari ini" },
      { from: "in", text: "Bisa dibantu tukar warna yang benar?", time: "12.31", date: "Hari ini" }
    ]
  },
  {
    id: "omni-email-maju", name: "PT Maju Bersama", channel: "email",
    color: "#00838f", status: "procurement@majubersama.co.id", unread: 1, tag: "Penawaran",
    messages: [
      { from: "in", text: "Subjek: Permintaan penawaran 500 unit seragam kantor — Mohon dikirimkan rincian harga, pilihan bahan, dan estimasi waktu produksi.", time: "11.15", date: "Hari ini" }
    ]
  },
  {
    id: "omni-ig-rizky", name: "@rizky.pratama", channel: "instagram",
    color: "#7b1fa2", status: "Aktif 1 jam lalu", unread: 0, tag: "Promo",
    messages: [
      { from: "in", text: "Promo buy 1 get 1 masih berlaku sampai kapan kak?", time: "10.52", date: "Hari ini" },
      { from: "me", text: "Masih kak, sampai hari Minggu pukul 23.59 WIB. Jangan sampai kehabisan ya!", time: "11.03", date: "Hari ini", read: true }
    ]
  },
  {
    id: "omni-fb-andi", name: "Andi Saputra", channel: "facebook",
    color: "#4527a0", status: "Aktif 2 jam lalu", unread: 0, tag: "COD",
    messages: [
      { from: "in", text: "Min, bisa bayar di tempat (COD) nggak?", time: "09.40", date: "Hari ini" },
      { from: "me", text: "Bisa kak Andi, COD tersedia untuk seluruh Pulau Jawa. Silakan checkout dan pilih metode COD ya.", time: "09.47", date: "Hari ini", read: true }
    ]
  },
  {
    id: "omni-tg-putri", name: "Putri Ayu", channel: "telegram",
    color: "#c2185b", status: "Terakhir dilihat 08.15", unread: 0, tag: "Resi",
    messages: [
      { from: "in", text: "Kak, nomor resi paket saya yang kemarin apa ya?", time: "08.12", date: "Hari ini" },
      { from: "me", text: "Ini resinya kak Putri: JNE8829103746. Paket sudah berangkat tadi malam.", time: "08.20", date: "Hari ini", read: true }
    ]
  },
  {
    id: "omni-email-lestari", name: "Lestari Dewi", channel: "email",
    color: "#e65100", status: "lestari.dewi@gmail.com", unread: 0, tag: "Invoice",
    messages: [
      { from: "in", text: "Subjek: Minta invoice pembelian 12 Desember — Halo, mohon invoice resmi untuk keperluan reimbursement kantor saya.", time: "16.04", date: "Kemarin" },
      { from: "me", text: "Halo Bu Lestari, invoice sudah kami kirim sebagai lampiran PDF. Terima kasih sudah berbelanja.", time: "16.40", date: "Kemarin", read: true }
    ]
  },
  {
    id: "omni-live-rina", name: "Rina Amelia", channel: "livechat",
    color: "#2e7d32", status: "Selesai — sesi berakhir", unread: 0, tag: "Tukar ukuran",
    messages: [
      { from: "in", text: "Kak, celana yang saya beli kekecilan, bisa tukar ukuran 30?", time: "14.22", date: "Kemarin" },
      { from: "me", text: "Bisa kak Rina, silakan kirim kembali dengan label retur yang kami email. Ukuran 30 sudah kami siapkan.", time: "14.30", date: "Kemarin", read: true }
    ]
  }
];
