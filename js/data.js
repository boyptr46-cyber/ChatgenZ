// Data contoh ChatgenZ — semua nama dan percakapan fiktif.
const CONTACTS = [
  {
    id: "rengoku",
    name: "Rengoku 🔥",
    color: "#e65100",
    status: "online",
    unread: 2,
    messages: [
      { from: "them", text: "Noah! Semangat pagi ini bagaimana?", time: "07.02", date: "Hari ini" },
      { from: "me", text: "Siap, Rengoku. Barisan video minggu ini sudah terkunci semua.", time: "07.05", date: "Hari ini", read: true },
      { from: "them", text: "Bagus! Pantang menyerah. Video #6 tayang malam ini, jangan lupa cek hasilnya.", time: "07.06", date: "Hari ini" },
      { from: "them", text: "Api semangatmu jangan sampai padam! 🔥", time: "07.06", date: "Hari ini" }
    ]
  },
  {
    id: "sinta",
    name: "Sinta Prameswari",
    color: "#7b1fa2",
    status: "online",
    unread: 0,
    messages: [
      { from: "them", text: "Hai, jadi kumpul hari Sabtu?", time: "Kemarin", date: "Kemarin" },
      { from: "me", text: "Jadi dong. Jam 4 sore di tempat biasa ya.", time: "Kemarin", date: "Kemarin", read: true },
      { from: "them", text: "Oke, aku bawa camilan. Sampai ketemu!", time: "Kemarin", date: "Kemarin" }
    ]
  },
  {
    id: "grup-keluarga",
    name: "Keluarga Cemara 🌳",
    color: "#2e7d32",
    status: "Ibu, Ayah, Dimas, kamu",
    unread: 5,
    messages: [
      { from: "them", text: "Ibu: Minggu ini makan bareng di rumah ya, jangan ada yang absen.", time: "06.30", date: "Hari ini" },
      { from: "them", text: "Dimas: Siap Bu, aku bawa buah.", time: "06.45", date: "Hari ini" },
      { from: "them", text: "Ayah: Jangan lupa bawa payung, musim hujan.", time: "06.50", date: "Hari ini" }
    ]
  },
  {
    id: "bima",
    name: "Bima Aditya",
    color: "#1565c0",
    status: "terakhir dilihat hari ini pukul 09.12",
    unread: 0,
    messages: [
      { from: "me", text: "Bro, file presentasinya sudah kukirim ke email.", time: "Senin", date: "Senin", read: true },
      { from: "them", text: "Sudah kuterima, makasih banyak! Nanti malam kurevisi.", time: "Senin", date: "Senin" }
    ]
  },
  {
    id: "toko-berkah",
    name: "Toko Berkah Jaya",
    color: "#00838f",
    status: "online",
    unread: 1,
    messages: [
      { from: "them", text: "Halo kak, pesanan kakak sudah kami kirim. Estimasi sampai 2-3 hari kerja. Terima kasih sudah belanja di Toko Berkah Jaya 🙏", time: "08.15", date: "Hari ini" }
    ]
  },
  {
    id: "dewi",
    name: "Dewi Lestari",
    color: "#c2185b",
    status: "terakhir dilihat kemarin pukul 21.40",
    unread: 0,
    messages: [
      { from: "them", text: "Kamu sudah nonton episode terakhirnya belum?", time: "Minggu", date: "Minggu" },
      { from: "me", text: "Belum, jangan spoiler dulu ya 😅", time: "Minggu", date: "Minggu", read: true },
      { from: "them", text: "Haha oke, tapi endingnya gila sih.", time: "Minggu", date: "Minggu" }
    ]
  }
];
