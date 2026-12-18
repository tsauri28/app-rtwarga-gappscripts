/**
 * Uji domain — Manajemen Organisasi RT (warga · iuran/kas · pengumuman · surat).
 *   node uji_app.js <folder-aplikasi> uji_rt.js
 *
 * Mencakup: penyiapan tagihan iuran yang idempoten, pembayaran iuran yang otomatis
 * masuk kas beserta pembatalannya, buku kas (tambah/ubah/batal) dengan proteksi baris iuran,
 * penerbitan surat pengantar (nomor urut & validasi), dashboard, laporan periode,
 * serta penghapusan warga yang punya riwayat iuran/surat.
 */
module.exports = async ({ api, tok, assert, langkah, ok, tolak }) => {
  const warga = () => ok(api('data_list', tok, { modul: 'warga' })).rows;
  const pengumuman = () => ok(api('data_list', tok, { modul: 'pengumuman' })).rows;
  const iuran = periode => ok(api('iuran_list', tok, { periode }));
  const kas = () => ok(api('kas_list', tok, { dari: '2000-01-01', sampai: '2999-12-31' }));
  const surat = () => ok(api('surat_list', tok, {}));
  const saldoAktif = () => kas().filter(k => k.status === 'aktif')
    .reduce((n, k) => n + (k.jenis === 'masuk' ? 1 : -1) * k.jumlah, 0);

  const PERIOD = { dari: '2000-01-01', sampai: '2999-12-31' };
  // periode bulan berjalan diambil dari server agar tidak tergantung zona waktu mesin uji
  const bulanIni = ok(api('iuran_list', tok, {})).periode;
  let iuranA, iuranB;

  await langkah('data contoh: warga, pengumuman, iuran, kas, dan surat terisi', () => {
    assert(warga().length >= 8, 'warga contoh kurang');
    assert(pengumuman().length >= 4, 'pengumuman contoh kurang');
    assert(warga().filter(w => w.tagihan_iuran === 'ya').length >= 4, 'warga ditagih kurang');
    const i = iuran(bulanIni);
    assert(i.rows.length >= 4, 'tagihan bulan ini kosong');
    assert(i.rows.some(r => r.status === 'lunas') && i.rows.some(r => r.status === 'belum'), 'ada yang lunas & belum');
    assert(kas().length >= 8, 'catatan kas contoh kurang');
    assert(surat().length >= 2, 'surat contoh kurang');
  });

  await langkah('penyiapan tagihan idempoten (dipanggil dua kali tidak menduplikasi)', () => {
    const sebelum = iuran(bulanIni).rows.length;
    const pertama = ok(api('iuran_siapkan', tok, { periode: bulanIni }));
    const sesudah = iuran(bulanIni).rows.length;
    assert.strictEqual(sesudah, sebelum + pertama.dibuat, 'jumlah baris tidak sesuai dengan yang dibuat');
    const kedua = ok(api('iuran_siapkan', tok, { periode: bulanIni }));
    assert.strictEqual(kedua.dibuat, 0, 'seharusnya tidak ada tagihan baru pada panggilan kedua');
    assert.strictEqual(iuran(bulanIni).rows.length, sesudah, 'tagihan menduplikasi');
    assert(kedua.jumlah > 0, 'nominal iuran tidak terisi');
  });

  await langkah('periode masa depan ditolak', () =>
    tolak(api('iuran_siapkan', tok, { periode: '2999-01' }), /belum waktunya/));

  await langkah('terima iuran → lunas + otomatis menjadi pemasukan kas', () => {
    const sebelumSaldo = saldoAktif();
    const list = iuran(bulanIni);
    iuranA = list.rows.find(r => r.status === 'belum');
    assert(iuranA, 'tidak ada tagihan belum bayar');
    const r = ok(api('iuran_bayar', tok, { id_iuran: iuranA.id_iuran, metode: 'tunai' }));
    assert.strictEqual(r.status, 'lunas');
    assert(/^\d{4}-\d{2}-\d{2}$/.test(r.tgl_bayar), 'tgl bayar tidak valid');
    const k = kas().find(x => x.id_iuran === iuranA.id_iuran);
    assert(k, 'kas masuk dari iuran tidak dibuat');
    assert.strictEqual(k.jenis, 'masuk');
    assert.strictEqual(k.kategori, 'iuran');
    assert.strictEqual(k.jumlah, iuranA.jumlah, 'nominal kas ≠ tagihan');
    assert.strictEqual(saldoAktif(), sebelumSaldo + iuranA.jumlah, 'saldo kas tidak bertambah');
    assert.strictEqual(iuran(bulanIni).rows.find(r => r.id_iuran === iuranA.id_iuran).status, 'lunas');
  });

  await langkah('iuran ganda / tidak ditemukan ditolak', () => {
    tolak(api('iuran_bayar', tok, { id_iuran: iuranA.id_iuran }), /sudah lunas/);
    tolak(api('iuran_bayar', tok, { id_iuran: 'IUR999999' }), /tidak ditemukan/);
  });

  await langkah('batalkan pembayaran iuran → tagihan kembali & kas ikut dibatalkan', () => {
    const list = iuran(bulanIni).rows.filter(r => r.status === 'belum');
    iuranB = list[0];
    ok(api('iuran_bayar', tok, { id_iuran: iuranB.id_iuran, metode: 'transfer' }));
    const k = kas().find(x => x.id_iuran === iuranB.id_iuran);
    assert.strictEqual(k.status, 'aktif');
    ok(api('iuran_batal', tok, { id_iuran: iuranB.id_iuran }));
    const setelah = iuran(bulanIni).rows.find(r => r.id_iuran === iuranB.id_iuran);
    assert.strictEqual(setelah.status, 'belum');
    assert.strictEqual(setelah.tgl_bayar, '', 'tgl bayar tidak dikosongkan');
    assert.strictEqual(kas().find(x => x.id_kas === k.id_kas).status, 'batal', 'kas tidak ikut dibatalkan');
    tolak(api('iuran_batal', tok, { id_iuran: iuranB.id_iuran }), /belum dibayar/);
    tolak(api('iuran_batal', tok, { id_iuran: 'IUR999999' }), /tidak ditemukan/);
  });

  /* ---------- buku kas ---------- */
  let kasBaru;
  await langkah('catat kas baru (pengeluaran) & masuk kategori valid', () => {
    const sebelum = saldoAktif();
    const r = ok(api('kas_simpan', tok, {
      tanggal: new Date(Date.now() - 86400000).toISOString().slice(0, 10), jenis: 'keluar',
      kategori: 'keamanan', keterangan: 'Uji honor ronda', jumlah: 75000
    }));
    kasBaru = r.id_kas;
    assert.strictEqual(saldoAktif(), sebelum - 75000, 'saldo kas tidak berkurang');
    const row = kas().find(x => x.id_kas === kasBaru);
    assert.strictEqual(row.label_kategori, 'Keamanan');
  });

  await langkah('kas: jumlah nol, kategori asing, tanggal depan, jenis salah ditolak', () => {
    tolak(api('kas_simpan', tok, { tanggal: '2026-01-01', jenis: 'keluar', kategori: 'keamanan', jumlah: 0, keterangan: 'x' }), /lebih dari nol/);
    tolak(api('kas_simpan', tok, { tanggal: '2026-01-01', jenis: 'keluar', kategori: 'hantu', jumlah: 1000, keterangan: 'x' }), /tidak dikenal/);
    tolak(api('kas_simpan', tok, { tanggal: '2999-01-01', jenis: 'keluar', kategori: 'keamanan', jumlah: 1000, keterangan: 'x' }), /masa depan/);
    tolak(api('kas_simpan', tok, { tanggal: '2026-01-01', jenis: 'pindah', kategori: 'keamanan', jumlah: 1000, keterangan: 'x' }), /tidak valid/);
  });

  await langkah('ubah kas & batalkan kas (admin)', () => {
    ok(api('kas_simpan', tok, { id_kas: kasBaru, tanggal: '2026-01-01', jenis: 'keluar', kategori: 'keamanan', keterangan: 'Honor ronda malam', jumlah: 90000 }));
    assert.strictEqual(kas().find(x => x.id_kas === kasBaru).jumlah, 90000);
    ok(api('kas_batal', tok, { id_kas: kasBaru }));
    assert.strictEqual(kas().find(x => x.id_kas === kasBaru).status, 'batal');
    tolak(api('kas_batal', tok, { id_kas: kasBaru }), /sudah dibatalkan/);
    tolak(api('kas_simpan', tok, { id_kas: kasBaru, tanggal: '2026-01-01', jenis: 'keluar', kategori: 'keamanan', keterangan: 'x', jumlah: 1 }), /tidak bisa diubah/);
  });

  await langkah('baris kas dari iuran dilindungi (tidak bisa diubah/dibatalkan sembarang)', () => {
    const k = kas().find(x => x.id_iuran === iuranA.id_iuran);
    assert(k, 'kas iuran tidak ada');
    tolak(api('kas_simpan', tok, { id_kas: k.id_kas, tanggal: '2026-01-01', jenis: 'masuk', kategori: 'sumbangan', keterangan: 'x', jumlah: 1 }), /Pembayaran iuran/);
    tolak(api('kas_batal', tok, { id_kas: k.id_kas }), /Pembayaran iuran/);
  });

  /* ---------- surat pengantar ---------- */
  await langkah('terbitkan surat: nomor urut otomatis + data warga ikut', () => {
    const w = warga().find(x => x.status !== 'pindah');
    const r = ok(api('surat_terbit', tok, { id_warga: w.id_warga, keperluan: 'Pembukaan rekening bank', tujuan: 'Bank BRI' }));
    assert(/^\d{3}\/[0-9A-Za-z]+\/(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\/\d{4}$/.test(r.no_surat), 'format no surat: ' + r.no_surat);
    assert.strictEqual(r.warga.nama, w.nama, 'data warga tidak ikut');
    assert(r.keperluan && r.nama_rt !== undefined, 'kop surat tidak lengkap');
    assert(surat().some(s => s.id_surat === r.id_surat), 'surat tidak masuk riwayat');
    assert(surat().find(s => s.id_surat === r.id_surat).alamat, 'alamat warga tidak tergabung');
  });

  await langkah('surat tanpa warga / tanpa keperluan ditolak', () => {
    tolak(api('surat_terbit', tok, { id_warga: '', keperluan: 'Belajar' }), /Pilih warga/);
    tolak(api('surat_terbit', tok, { id_warga: warga()[0].id_warga, keperluan: '  ' }), /Keperluan/);
    tolak(api('surat_terbit', tok, { id_warga: 'WRG9999', keperluan: 'Belajar' }), /Pilih warga/);
  });

  /* ---------- dashboard & laporan ---------- */
  await langkah('dashboard: warga, saldo kas, iuran, pengumuman, dan tren 30 hari', () => {
    const d = ok(api('dashboard', tok, {}));
    assert(d.stats.warga >= 8 && d.stats.kepala_keluarga >= 4, 'statistik warga salah');
    assert.strictEqual(d.stats.kas_saldo, saldoAktif(), 'saldo kas dashboard ≠ buku kas');
    assert(d.stats.iuran_target >= 4 && d.stats.iuran_lunas >= 1, 'statistik iuran salah');
    assert.strictEqual(d.stats.iuran_lunas + d.stats.iuran_belum, d.stats.iuran_target, 'lunas + belum ≠ total');
    assert.strictEqual(d.tren.length, 30, 'tren harus 30 hari');
    assert(d.pengumuman.length >= 1 && d.pengumuman[0].judul, 'pengumuman beranda kosong');
    assert(d.kas_terbaru.length >= 1, 'kas terbaru kosong');
    assert(Array.isArray(d.belum_bayar) && d.belum_bayar.every(x => x.nama_warga && x.jumlah > 0), 'daftar belum bayar salah');
  });

  await langkah('laporan: kas, rekap iuran per bulan, surat, dan validasi periode', () => {
    const l = ok(api('laporan', tok, PERIOD));
    const K = kas().filter(k => k.status === 'aktif');
    const masuk = K.filter(k => k.jenis === 'masuk' && k.tanggal >= PERIOD.dari && k.tanggal <= PERIOD.sampai).reduce((n, k) => n + k.jumlah, 0);
    const keluar = K.filter(k => k.jenis === 'keluar').reduce((n, k) => n + k.jumlah, 0);
    assert.strictEqual(l.kas.masuk, masuk, 'pemasukan laporan salah');
    assert.strictEqual(l.kas.keluar, keluar, 'pengeluaran laporan salah');
    assert.strictEqual(l.kas.saldo, masuk - keluar, 'saldo laporan salah');
    assert.strictEqual(l.kas.kategori.reduce((n, k) => n + k.masuk, 0), masuk, 'rekap kategori ≠ total masuk');
    assert.strictEqual(l.iuran.length, 3, 'rekap iuran harus 3 periode: ' + l.iuran.map(x => x.periode).join(','));
    const tot = l.iuran.reduce((a, r) => a + r.nominal, 0);
    assert.strictEqual(l.iuran_total.nominal, tot, 'total iuran terbayar salah');
    assert.strictEqual(l.iuran_total.lunas + l.iuran_total.belum, l.iuran_total.tagihan, 'lunas + belum ≠ tagihan');
    assert(l.surat >= 2 && l.warga >= 8, 'jumlah surat/warga salah');
    tolak(api('laporan', tok, { dari: '2026-12-31', sampai: '2026-01-01' }), /harus sebelum/);
  });

  await langkah('warga dengan riwayat iuran/surat tidak bisa dihapus', () => {
    const beriuran = iuran(bulanIni).rows[0].id_warga;
    tolak(api('data_hapus', tok, { modul: 'warga', id: beriuran }), /riwayat/);
    const bersurat = surat()[0].id_warga;
    tolak(api('data_hapus', tok, { modul: 'warga', id: bersurat }), /riwayat/);
  });
};
