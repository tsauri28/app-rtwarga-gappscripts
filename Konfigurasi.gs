/**
 * ============================================================
 *  KONFIGURASI APLIKASI — MANAJEMEN ORGANISASI RT
 *  (database warga · iuran/kas · pengumuman · surat pengantar)
 *
 *  ATURAN PENTING (Apps Script memuat file satu per satu):
 *  - Isi file ini HANYA literal (objek/array/string/angka).
 *  - Jangan memanggil fungsi dari file lain di tingkat atas file.
 * ============================================================
 */

var APP = {
  kode: 'rtwarga',             // huruf kecil + angka saja. Penanda database & backup di Drive.
  nama: 'RT Warga',            // nama bawaan (bisa diganti di wizard / Pengaturan)
  tagline: 'Data Warga, Iuran & Surat Pengantar',
  versi: '1.0.0',
  ikon: 'door',                // ikon bawaan bila logo belum diunggah (lihat ICON di JsInti)
  tema: { primer: '#c2573a', latar: '#efd8cc', mode: 'terang' },
  hero: {
    judul: 'RT rapi, warga tenang',
    lead: 'Data warga, iuran bulanan, kas RT, pengumuman, dan surat pengantar — semuanya tercatat rapi di satu spreadsheet, tanpa buku catatan yang mudah hilang.'
  },
  // Kartu ringkasan di langkah pertama wizard
  fitur: [
    ['Database warga', 'Data per orang lengkap dengan NIK, alamat, dan status keanggotaan.'],
    ['Iuran & kas', 'Tagihan per bulan, pembayaran otomatis masuk kas, saldo selalu akurat.'],
    ['Pengumuman', 'Info, acara, dan peringatan untuk warga — tampil di beranda.'],
    ['Surat pengantar', 'Nomor urut otomatis, pratinjau, dan cetak langsung dari aplikasi.']
  ],
  contoh: 'Isi dengan data contoh (10 warga, 5 pengumuman, iuran 3 bulan, kas, 2 surat)'
};

/**
 * MODUL = tabel master yang otomatis punya halaman daftar + formulir (CRUD).
 * Tipe field: teks, paragraf, angka, uang, tanggal, pilihan, ref, gambar, email, telepon, ya_tidak
 * Opsi field: wajib, unik, maks, min, max, awal, opsi, ref, kunci (hanya diisi saat tambah),
 *             baca (tidak pernah diisi dari formulir), ket (petunjuk), penuh (lebar penuh)
 */
var MODUL = {
  warga: {
    label: 'Warga', tunggal: 'Warga',
    idKolom: 'id_warga', idPrefix: 'WRG', idPad: 4,
    judul: 'nama', tampilan: 'tabel',
    field: [
      { k: 'nama', l: 'Nama lengkap', t: 'teks', wajib: 1, maks: 100 },
      { k: 'nik', l: 'NIK', t: 'teks', unik: 1, maks: 20, ket: 'Opsional. 16 digit — hindari angka diawali 0 supaya tidak berubah format.' },
      { k: 'jenis_kelamin', l: 'Jenis kelamin', t: 'pilihan', opsi: [['laki', 'Laki-laki'], ['perempuan', 'Perempuan']], awal: 'laki' },
      { k: 'tgl_lahir', l: 'Tanggal lahir', t: 'tanggal' },
      { k: 'telepon', l: 'No. HP / WA', t: 'telepon', maks: 20 },
      { k: 'alamat', l: 'Alamat / no. rumah', t: 'teks', wajib: 1, maks: 120, ket: 'mis. Jl. Melati No. 12 atau Blok A-03.' },
      { k: 'hubungan', l: 'Hubungan dalam keluarga', t: 'pilihan', opsi: [['kepala', 'Kepala keluarga'], ['istri', 'Istri'], ['anak', 'Anak'], ['kontrak', 'Kontrak / kos']], awal: 'kepala' },
      { k: 'tagihan_iuran', l: 'Ditagih iuran', t: 'ya_tidak', awal: 'ya', ket: 'Ya = tagihan iuran bulanan dibuat untuk warga ini (biasanya kepala keluarga).' },
      { k: 'status', l: 'Status', t: 'pilihan', opsi: [['tetap', 'Tetap'], ['kontrak', 'Kontrak'], ['kos', 'Kos'], ['pindah', 'Pindah']], awal: 'tetap' },
      { k: 'pekerjaan', l: 'Pekerjaan', t: 'teks', maks: 80 },
      { k: 'catatan', l: 'Catatan', t: 'paragraf', penuh: 1 }
    ],
    kolomDaftar: ['nama', 'nik', 'alamat', 'hubungan', 'tagihan_iuran', 'status'],
    cari: ['nama', 'nik', 'telepon', 'alamat', 'pekerjaan'],
    filter: ['hubungan', 'status'],
    dipakai: [
      { tabel: 'iuran', kolom: 'id_warga', pesan: 'Warga ini sudah punya riwayat iuran, jadi tidak bisa dihapus — datanya dipakai untuk arsip pembayaran. Ubah statusnya menjadi Pindah saja.' },
      { tabel: 'surat_terbit', kolom: 'id_warga', pesan: 'Warga ini sudah pernah menerima surat pengantar, jadi tidak bisa dihapus — riwayat surat harus tetap utuh.' }
    ]
  },

  pengumuman: {
    label: 'Pengumuman', tunggal: 'Pengumuman',
    idKolom: 'id_pengumuman', idPrefix: 'PGN', idPad: 3,
    judul: 'judul', sub: 'kategori', tampilan: 'tabel',
    field: [
      { k: 'judul', l: 'Judul pengumuman', t: 'teks', wajib: 1, maks: 150 },
      { k: 'tanggal', l: 'Tanggal', t: 'tanggal' },
      { k: 'kategori', l: 'Kategori', t: 'pilihan', opsi: [['info', 'Info'], ['acara', 'Acara'], ['peringatan', 'Peringatan'], ['iuran', 'Iuran & pajak']], awal: 'info' },
      { k: 'isi', l: 'Isi pengumuman', t: 'paragraf', wajib: 1, penuh: 1 },
      { k: 'status', l: 'Status', t: 'pilihan', opsi: [['aktif', 'Tayang'], ['arsip', 'Arsip']], awal: 'aktif', ket: 'Arsip = tidak tampil di beranda.' }
    ],
    kolomDaftar: ['tanggal', 'judul', 'kategori', 'status'],
    cari: ['judul', 'isi'],
    filter: ['kategori', 'status']
  }
};

/**
 * Tabel tambahan TANPA halaman CRUD otomatis (tagihan, kas, surat).
 * Tanda '*' = kolom teks (ID, tanggal, periode, nomor) agar tidak diubah format oleh Sheets.
 */
var SKEMA_EXTRA = {
  iuran: ['id_iuran*', 'periode*', 'id_warga*', 'nama_warga', 'jumlah', 'tgl_bayar*', 'metode', 'status', 'petugas', 'catatan', 'dibuat_pada*'],
  kas: ['id_kas*', 'tanggal*', 'jenis', 'kategori', 'jumlah', 'keterangan', 'id_iuran*', 'status', 'oleh', 'dibuat_pada*'],
  surat_terbit: ['id_surat*', 'no_surat*', 'tanggal*', 'id_warga*', 'nama_warga', 'keperluan', 'tujuan', 'diterbitkan_oleh', 'status', 'dibuat_pada*']
};

/**
 * Pengaturan khusus aplikasi. Tampil di wizard (langkah "Aturan") dan menu Pengaturan > Umum.
 * Tipe: teks, angka, uang, pilihan, ya_tidak
 */
var PENGATURAN_APP = [
  { k: 'nama_rt', l: 'Nama RT / RW', t: 'teks', awal: 'RT 01 / RW 05', maks: 60, ket: 'Tampil di kop surat pengantar.' },
  { k: 'wilayah', l: 'Wilayah (kelurahan, kecamatan)', t: 'teks', awal: 'Kelurahan Sukamaju, Kec. Cileungsi, Kab. Bogor', maks: 120, ket: 'Baris kedua kop surat.' },
  { k: 'kepala_rt', l: 'Nama Kepala RT', t: 'teks', awal: '', maks: 80, ket: 'Untuk tanda tangan surat pengantar.' },
  { k: 'jumlah_iuran', l: 'Iuran bulanan per warga', t: 'uang', awal: '50000', min: 0, ket: 'Nominal bawaan saat menyiapkan tagihan iuran.' },
  { k: 'satuan_uang', l: 'Awalan mata uang', t: 'teks', awal: 'Rp', maks: 6 }
];

/**
 * Menu atas. [kunci, label, ikon, 'admin' (opsional)]
 * kunci = nama MODUL (halaman CRUD otomatis) atau nama halaman kustom di JsHalaman (App.halaman.<kunci>).
 * 'pengguna' dan 'pengaturan' sudah disediakan inti.
 */
var MENU = [
  ['beranda', 'Beranda', 'home'],
  ['kas', 'Kas & Iuran', 'wallet'],
  ['warga', 'Warga', 'users'],
  ['pengumuman', 'Pengumuman', 'book'],
  ['surat', 'Surat Pengantar', 'print'],
  ['laporan', 'Laporan', 'chart']
];

/**
 * Menu akun: dropdown saat avatar di pojok kanan atas diklik. [kunci, label, ikon, 'admin' (opsional)]
 * Halaman yang jarang dibuka (pengguna, pengaturan) ditaruh di sini agar menu atas tetap lega.
 */
var MENU_AKUN = [
  ['profil', 'Profil saya', 'user'],
  ['sandi', 'Ganti kata sandi', 'key'],
  ['mode', 'Mode gelap', 'moon'],
  ['-'],
  ['pengguna', 'Pengguna', 'users', 'admin'],
  ['pengaturan', 'Pengaturan', 'gear', 'admin'],
  ['-'],
  ['keluar', 'Keluar', 'out']
];
