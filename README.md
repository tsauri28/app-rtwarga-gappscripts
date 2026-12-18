# RT Warga — Manajemen Organisasi RT

Aplikasi web untuk mengelola **database warga**, **iuran & kas RT**, **pengumuman**, serta **surat pengantar**
(.nomor urut otomatis, pratinjau, cetak). Berjalan di **Google Apps Script**, datanya disimpan di
**Google Spreadsheet** milik Anda sendiri. Tidak perlu server atau hosting, dan tidak ada biaya.

---

## 1. Gambaran aplikasi

| Menu | Fungsi |
|---|---|
| **Beranda** | Warga aktif, saldo kas, iuran terkumpul bulan ini (dengan bar kemajuan), pengumuman terbaru (carousel), arus kas 30 hari, daftar **iuran belum dibayar** (langsung bisa diterima), dan kas terbaru. |
| **Kas & Iuran** | Dua tab: **Kas RT** (buku pemasukan/pengeluaran + filter, tanggal, pencarian, ubah/batal) dan **Iuran Warga** (tagihan per bulan: siapkan tagihan, terima pembayaran, batalkan pembayaran). |
| **Warga** | Database warga: nama, NIK, jenis kelamin, tanggal lahir, HP, alamat, hubungan keluarga, penanda **Ditagih iuran**, status (tetap/kontrak/kos/pindah), pekerjaan, catatan. |
| **Pengumuman** | Judul, tanggal, kategori (Info/Acara/Peringatan/Iuran), isi, status Tayang/Arsip. Yang *Tayang* tampil di beranda. |
| **Surat Pengantar** | Pilih warga + keperluan + tujuan → nomor surat otomatis (`001/RT01RW05/XII/2026`) → pratinjau & **Cetak**. Riwayat surat terbit bisa dicetak ulang. |
| **Laporan** | Periode tanggal: pemasukan, pengeluaran, saldo kas, grafik harian, **rekap iuran per bulan**, rekap kas per kategori, jumlah surat & warga. Bisa **unduh CSV** atau **Cetak**. |

**Menu akun** (klik avatar inisial di pojok kanan atas):

| Item | Fungsi |
|---|---|
| **Profil saya** | Mengubah nama tampilan sendiri. |
| **Ganti kata sandi** | Mengganti sandi sendiri (minimal 8 karakter). |
| **Mode gelap / terang** | Tampilan gelap atau terang **khusus di perangkat ini**. |
| **Pengguna** *(admin)* | Akun admin dan petugas: tambah, ubah, nonaktifkan, atur ulang sandi. |
| **Pengaturan** *(admin)* | **Umum** (nama RT, wilayah, kepala RT, nominal iuran), **Tampilan** (warna tema, mode gelap, logo, sampul), **Data & Backup**, dan **Log aktivitas**. |
| **Keluar** | Mengakhiri sesi di perangkat ini. |

**Di HP**: menu atas diringkas menjadi tombol **☰** (hamburger), tab bisa digeser, dan tabel tampil sebagai kartu per baris.

### Cara kerja iuran & kas

1. **Siapkan Tagihan** membuat tagihan bulanan untuk semua warga yang ditandai **Ditagih iuran = Ya**
   (bisa diklik berkali-kali — tidak akan menduplikasi; tagihan bulan depan dibuat saat bulannya tiba).
2. Saat warga membayar, klik **Terima** → status berubah **Lunas** dan **otomatis tercatat sebagai pemasukan kas**.
3. **Batalkan** (admin) mengembalikan tagihan ke *Belum* dan menandai catatan kasnya *batal*.
4. Kas manual (sumbangan, kebersihan, keamanan, kegiatan) dicatat lewat **Catat Kas**.
   Baris kas yang berasal dari iuran **tidak bisa diubah/dibatalkan lewat Kas** agar tidak double-entry —
   urus lewat tab Iuran.
5. **Saldo kas selalu dihitung** dari catatan (pemasukan − pengeluaran), tidak pernah disimpan, jadi tidak bisa selip.

### Surat pengantar

- Isi kop surat di **Pengaturan › Umum**: nama RT/RW, wilayah, dan nama Kepala RT (untuk tanda tangan).
- Nomor surat dibuat otomatis per hari: `urut / RT / bulan romawi / tahun`.
- Klik **Terbitkan & Cetak** → pratinjau muncul → **Cetak** mencetak surat saja (tanpa kerangka aplikasi),
  atau simpan sebagai PDF lewat dialog cetak browser.

### Tabel di spreadsheet (dibuat otomatis)

| Sheet | Isi |
|---|---|
| `warga` | Database warga (NIK, alamat, hubungan, penanda iuran, status) |
| `pengumuman` | Pengumuman untuk warga |
| `iuran` | Tagihan per warga per bulan: nominal, status lunas/belum, tanggal & metode bayar |
| `kas` | Buku kas: tanggal, masuk/keluar, kategori, jumlah, keterangan, status |
| `surat_terbit` | Riwayat surat pengantar: nomor, tanggal, warga, keperluan, tujuan |
| `pengguna` | Akun. Sandi disimpan sebagai hash + salt, tidak pernah teks asli. |
| `pengaturan` | Nama RT, wilayah, kepala RT, nominal iuran, tema warna, id logo |
| `media` | Gambar (logo, sampul) dalam bentuk **base64**, dipotong per 45.000 karakter |
| `log` | Catatan aktivitas pengguna |

> Kelola data **lewat aplikasi**, jangan mengedit spreadsheet langsung. Jangan mengganti nama sheet
> atau judul kolom. Membuka spreadsheet hanya untuk melihat data tetap aman.

---

## 2. Instalasi di Google Apps Script (±5 menit)

### Langkah 1: Buat proyek
1. Buka **https://script.google.com** lalu klik **Proyek baru**.
2. Klik judul "Proyek tanpa judul" dan beri nama, misalnya `RT Warga`.

### Langkah 2: Salin file kode
Di panel **File** sebelah kiri, buat file-file berikut lalu tempel isinya (hapus dulu isi bawaannya):

| File di folder ini | Cara membuat di editor | Nama di editor |
|---|---|---|
| `Konfigurasi.gs` | Ganti nama `Code.gs` bawaan, atau klik **＋ › Skrip** | `Konfigurasi` |
| `Inti.gs` | **＋ › Skrip** | `Inti` |
| `Domain.gs` | **＋ › Skrip** | `Domain` |
| `Index.html` | **＋ › HTML** | `Index` |
| `Style.html` | **＋ › HTML** | `Style` |
| `JsInti.html` | **＋ › HTML** | `JsInti` |
| `JsHalaman.html` | **＋ › HTML** | `JsHalaman` |

> Saat membuat file, ketik namanya **tanpa ekstensi**. Editor menambahkan `.gs` / `.html` sendiri.
> Huruf besar-kecil harus sama persis.

### Langkah 3: Manifes (izin akses)
1. Klik ⚙️ **Setelan proyek**, lalu centang **"Tampilkan file manifes 'appsscript.json' di editor"**.
2. Kembali ke **Editor**, buka `appsscript.json`, lalu ganti seluruh isinya dengan file `appsscript.json` dari folder ini.
3. Klik 💾 **Simpan** (Ctrl+S).

Izin yang diminta aplikasi:
- **Spreadsheet**: membuat dan membaca database.
- **Drive**: backup (menyalin spreadsheet), mencari, dan mengganti database.
- **Pemicu skrip**: backup otomatis terjadwal.

### Langkah 4: Deploy sebagai aplikasi web
1. Klik **Terapkan › Deployment baru**.
2. Di ikon ⚙️ pilih jenis **Aplikasi web**.
3. Isi kolomnya:
   - **Jalankan sebagai:** *Saya (email Anda)*
   - **Yang memiliki akses:** *Siapa saja* (pengguna tetap harus login dengan akun aplikasi), atau *Siapa saja yang memiliki Akun Google*.
4. Klik **Terapkan**, lalu **Izinkan akses** dan pilih akun Google Anda.
   - Jika muncul *"Google belum memverifikasi aplikasi ini"*, klik **Lanjutan › Buka RT Warga (tidak aman)**. Ini normal untuk skrip buatan sendiri.
5. Salin **URL aplikasi web** (berakhiran `/exec`).

### Langkah 5: Wizard pemasangan
Buka URL `/exec` tadi. Wizard akan memandu Anda:
1. **Identitas**: nama RT/organisasi, lalu pilih *buat spreadsheet baru* (disarankan) atau *pakai spreadsheet kosong*.
2. **Tampilan**: pilih warna tema dan unggah logo (opsional).
3. **Akun admin**: nama, username, dan kata sandi (minimal 8 karakter).
4. **Aturan**: nama RT/RW, wilayah, kepala RT, nominal iuran bulanan, awalan mata uang.
5. **Pasang**: centang *data contoh* bila ingin mencoba dulu (10 warga, 5 pengumuman, iuran 3 bulan, kas, 2 surat).

> ⚠️ **Selesaikan wizard segera setelah deploy** agar tidak didahului orang lain. Setelah selesai,
> wizard terkunci otomatis.

---

## 3. Penggunaan sehari-hari

- **Data warga**: menu Warga › *Tambah Warga*. Tandai **Ditagih iuran = Ya** untuk kepala keluarga yang
  ditagih; ubah status menjadi **Pindah** untuk warga yang sudah pindah (riwayat tetap tersimpan).
- **Tagihan iuran bulan baru**: Kas & Iuran › tab **Iuran Warga** › pilih bulan › *Siapkan Tagihan*.
  Aman diklik berkali-kali — tagihan yang sudah ada tidak diduplikasi.
- **Menerima iuran**: klik **Terima** pada baris warga → status Lunas dan kas bertambah otomatis.
  Salah terima? Klik **Batalkan** (hanya admin) — tagihan kembali *Belum* dan kas ikut dibatalkan.
- **Catat kas**: Kas & Iuran › *Catat Kas* › pilih Pemasukan/Pengeluaran, kategori, jumlah, keterangan.
- **Pengumuman**: menu Pengumuman › *Tambah Pengumuman* › isi judul, tanggal, kategori, dan isi ›
  Status **Tayang** agar muncul di beranda.
- **Surat pengantar**: menu Surat Pengantar › pilih warga › isi keperluan & tujuan › *Terbitkan & Cetak*.
  Untuk mencetak ulang, klik **Cetak** pada riwayat.
- **Laporan akhir bulan**: menu Laporan › atur tanggal › *Tampilkan* › **CSV** untuk Excel/Google Sheets
  atau **Cetak** untuk arsip.

## 4. Tampilan: warna, mode gelap, logo

Buka **Pengaturan › Tampilan**:
- Pilih salah satu dari 8 tema siap pakai (Kopi, Laut, Hutan, Senja, Anggur, Grafit, Mawar, Emas), atau atur **warna utama** dan **warna latar** sendiri.
- **Mode tampilan**: Terang, Gelap, atau Ikuti perangkat.
- **Logo**: PNG/SVG transparan paling bagus. Tampil di menu atas dan halaman login.
- **Gambar sampul beranda**: menggantikan ilustrasi bawaan. **Judul** dan **teks sampul** juga bisa diganti.
  Cara cepat: buka **Beranda** sebagai admin, lalu klik **Ubah sampul** di pojok gambar.

## 5. Backup & ganti spreadsheet

Buka **Pengaturan › Data & Backup**:

| Fitur | Penjelasan |
|---|---|
| **Backup sekarang** | Menyalin utuh spreadsheet database (semua tabel, akun, logo, dan gambar) ke folder **"<Nama> — Backup"** di Google Drive Anda. |
| **Backup otomatis** | Harian (±01.00) atau setiap Senin. Backup otomatis lama yang melewati batas *simpan N terakhir* dipindah ke Sampah. |
| **Ganti / pulihkan database** | Daftar database dan backup di Drive. Anda juga bisa mencari spreadsheet berdasarkan nama atau menempel tautannya. Klik **Gunakan** untuk memakai file itu sebagai database aktif. Struktur dicek lebih dulu, sheet atau kolom yang kurang bisa dilengkapi otomatis, dan akun Anda bisa ikut disalin. |
| **Buat database baru** | Spreadsheet kosong baru, misalnya untuk tahun buku baru. Akun dan tampilan ikut disalin, dan data lama tetap aman di file lama. |

Catatan:
- Spreadsheet lama **tidak pernah dihapus** saat Anda mengganti database.
- Setelah database diganti, **semua pengguna lain diminta masuk ulang**.
- Untuk memulihkan dari backup, pilih file backup › *Gunakan*. Centang *Backup database aktif terlebih dahulu* supaya kondisi sekarang tersimpan.

### Darurat: spreadsheet database terhapus
1. Buka editor Apps Script, lalu file `Inti`.
2. Cari baris `var DARURAT_URL = '';` dan isi dengan URL spreadsheet backup.
3. Pilih fungsi **`daruratGantiDatabase`** di toolbar, lalu klik **Jalankan**.
4. Kosongkan lagi `DARURAT_URL`, lalu simpan.

## 6. Memperbarui kode tanpa kehilangan data

1. Tempel kode baru di editor, lalu simpan.
2. Klik **Terapkan › Kelola deployment › ✏️ Edit › Versi: Versi baru › Terapkan**.
3. URL tetap sama dan data aman. Bila versi baru menambah tabel atau kolom, sheet dan kolom yang kurang **ditambahkan otomatis** saat aplikasi dipakai pertama kali setelah update. Data lama tidak diubah.
4. Sebelum update besar, buat **Backup sekarang** dulu.

## 7. Batasan & tips

- Cocok untuk RT/RW, kampung, kos, atau kelompok warga: ratusan warga dan ribuan baris iuran tetap ringan.
- Satu transaksi kas = satu baris. Untuk pengeluaran banyak item, catat totalnya dalam satu baris dengan keterangan yang jelas.
- Batas Google: 10 juta sel per spreadsheet, 50.000 karakter per sel, waktu eksekusi 6 menit per permintaan.
- Setiap aksi tulis dikunci (`LockService`) agar dua petugas tidak saling menimpa.
- Sesi login berlaku 6 jam. Setelah 5 kali gagal login, akun dikunci selama 5 menit.
- Iuran dan kas **tidak pernah dihapus** — batalkan saja agar arsip RT tetap utuh.

## 8. Pemecahan masalah

| Gejala | Solusi |
|---|---|
| Halaman putih / "Gagal memuat" | Pastikan semua file HTML ada dan namanya persis `Index`, `Style`, `JsInti`, `JsHalaman`. |
| "Sheet … tidak ditemukan" | Sheet di spreadsheet terhapus atau berganti nama. Pakai *Ganti database* dengan opsi *Lengkapi struktur* pada file yang sama, atau pulihkan dari backup. |
| "Tidak bisa login setelah ganti database" | Akun yang berlaku adalah akun di spreadsheet baru. Gunakan opsi *Salin akun saya* saat mengganti database. |
| Tagihan iuran tidak muncul untuk warga baru | Buka tab Iuran Warga › **Siapkan Tagihan**. Pastikan warga ditandai **Ditagih iuran = Ya** dan statusnya bukan *Pindah*. |
| "Tagihan belum waktunya disiapkan" | Tagihan hanya bisa dibuat untuk bulan berjalan ke belakang, bukan bulan depan. |
| Pembayaran iuran tidak muncul di Kas | Pembayaran otomatis masuk kas dengan kategori *Iuran warga* — cek tab **Kas RT** pada tanggal pembayaran (bukan hanya30 hari terakhir). |
| Nominal iuran salah saat menyiapkan tagihan | Ubah **Pengaturan › Umum › Iuran bulanan per warga**, lalu siapkan tagihan lagi (tagihan lama tidak berubah otomatis — koreksi lewat pembatalan bila perlu). |
| Cetak surat ikut memuat menu aplikasi | Gunakan tombol **Cetak** di dalam pratinjau surat, bukan Ctrl+P halaman. |
| Backup otomatis tidak jalan | Simpan ulang jadwal di Pengaturan › Data & Backup, lalu cek menu **Pemicu** (⏰) di editor. |
| "Izin ditolak" ketika backup | Deploy ulang dengan manifes terbaru, lalu buka URL dan izinkan akses Drive. |
| **Izin / permission bermasalah** (galat `access_blocked`, `unauthorized_client`, 403, "Google hasn't verified this app", atau aplikasi berhenti meminta izin) | Lihat langkah **Hapus akses & pasang ulang** di bawah tabel ini. |

### Izin / permission bermasalah — hapus & pasang ulang

Gejala: galat `access_blocked`, `unauthorized_client`, kode **403**, "Google hasn't verified this app", backup/ganti database ditolak, atau aplikasi berhenti meminta izin sama sekali. Biasanya terjadi setelah izin dicabut dari halaman Google, akun berganti, atau deployment lama.

1. Buka **https://myaccount.google.com/connections** dan login dengan **akun Google yang sama** saat deploy.
2. Cari aplikasi/skrip ini (nama project Apps Script Anda) di daftar, lalu klik **Hapus akses** (*Remove access*).
3. Buka lagi URL `/exec` aplikasi dan login. Wizard/deploy akan **meminta izin baru dari awal** (Spreadsheet, Drive, Pemicu skrip) — klik **Izinkan akses** dan pilih akun Anda.
4. Bila muncul halaman "Google belum memverifikasi aplikasi ini", klik **Lanjutan › Buka \<nama aplikasi\> (tidak aman)** — ini normal untuk skrip buatan sendiri.
5. Masih gagal? **Terapkan › Kelola deployment › ✏️ Edit › Versi: Versi baru › Terapkan**, lalu ulangi langkah 3.

> Menghapus akses di myaccount.google.com **tidak menghapus data**: database tetap di Google Spreadsheet Anda. Yang hilang hanya izin skrip, dan izinnya dipasang kembali pada langkah 3.
