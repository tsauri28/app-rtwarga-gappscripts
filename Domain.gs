/**
 * ============================================================
 *  LOGIKA DOMAIN — Manajemen Organisasi RT
 *  (database warga · iuran/kas · pengumuman · surat pengantar)
 *  - HANDLER_DOMAIN : aksi API tambahan (dashboard, iuran, kas, surat, laporan)
 *  - HOOK           : kait CRUD generik
 *  - isiContoh()    : data contoh untuk wizard
 *  Semua handler menerima (p, s): p = parameter dari UI, s = sesi {u, n, r}.
 *  Tandai tulis:1 untuk aksi yang mengubah data (dikunci LockService),
 *  admin:1 untuk aksi khusus admin.
 *
 *  PRINSIP: saldo kas, rekap iuran, dan surat selalu dihitung dari sheet transaksi
 *  (iuran & kas) sehingga angka tidak mungkin "selip".
 * ============================================================
 */

var HANDLER_DOMAIN = {
  dashboard:     { fn: aksiDashboard_ },
  iuran_list:    { fn: aksiIuranList_ },
  iuran_siapkan: { fn: aksiIuranSiapkan_, tulis: 1 },
  iuran_bayar:   { fn: aksiIuranBayar_, tulis: 1 },
  iuran_batal:   { fn: aksiIuranBatal_, tulis: 1, admin: 1 },
  kas_list:      { fn: aksiKasList_ },
  kas_simpan:    { fn: aksiKasSimpan_, tulis: 1 },
  kas_batal:     { fn: aksiKasBatal_, tulis: 1, admin: 1 },
  surat_terbit:  { fn: aksiSuratTerbit_, tulis: 1 },
  surat_list:    { fn: aksiSuratList_ },
  laporan:       { fn: aksiLaporan_ }
};

var HOOK = {};

var KATEGORI_KAS = {
  iuran: 'Iuran warga', sumbangan: 'Sumbangan', kebersihan: 'Kebersihan',
  keamanan: 'Keamanan', kegiatan: 'Kegiatan', sosial: 'Sosial & bantuan', lainnya: 'Lainnya'
};
var METODE_BAYAR = ['tunai', 'transfer', 'ewallet', 'lainnya'];
var BULAN_ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/* ============================================================
 *  Util domain
 * ============================================================ */
function petaWarga_() {
  var o = {};
  all_('warga').forEach(function (r) { o[String(r.id_warga)] = r; });
  return o;
}
function periodeIni_() { return hariIni_().slice(0, 7); }

/** 'YYYY-MM' untuk n bulan sebelum/sesudah tanggal ISO. */
function bulanN_(iso, n) {
  var m = String(iso).match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1 + n, 1)).toISOString().slice(0, 7);
}
function labelPeriode_(p) {
  var m = String(p || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(p || '');
  return BULAN_ROMAWI[+m[2] - 1] + ' ' + m[1];
}
function salinWarga_(w, prefix) {
  return {
    id: String((w || {})[prefix] || ''), nama: (w || {}).nama || '(data hilang)',
    nik: (w || {}).nik || '', alamat: (w || {}).alamat || '', telepon: (w || {}).telepon || '',
    pekerjaan: (w || {}).pekerjaan || '', hubungan: (w || {}).hubungan || '', status: (w || {}).status || ''
  };
}

/** Gabungkan tagihan iuran + data warga. */
function gabungIuran_(filter) {
  var W = petaWarga_();
  return all_('iuran').filter(filter || function () { return true; }).map(function (r) {
    var w = W[String(r.id_warga)] || {};
    return {
      id_iuran: String(r.id_iuran || ''),
      periode: String(r.periode || ''),
      id_warga: String(r.id_warga || ''),
      nama_warga: r.nama_warga || w.nama || '(warga dihapus)',
      alamat: w.alamat || '',
      jumlah: num_(r.jumlah),
      tgl_bayar: String(r.tgl_bayar || ''),
      metode: String(r.metode || ''),
      status: String(r.status || 'belum'),
      petugas: String(r.petugas || ''),
      catatan: String(r.catatan || '')
    };
  });
}
function gabungKas_(filter) {
  return all_('kas').filter(filter || function () { return true; }).map(function (k) {
    return {
      id_kas: String(k.id_kas || ''),
      tanggal: String(k.tanggal || ''),
      jenis: String(k.jenis || 'masuk'),
      kategori: String(k.kategori || 'lainnya'),
      label_kategori: KATEGORI_KAS[String(k.kategori)] || String(k.kategori || 'Lainnya'),
      jumlah: num_(k.jumlah),
      keterangan: String(k.keterangan || ''),
      id_iuran: String(k.id_iuran || ''),
      status: String(k.status || 'aktif'),
      oleh: String(k.oleh || '')
    };
  });
}
function gabungSurat_(filter) {
  var W = petaWarga_();
  return all_('surat_terbit').filter(filter || function () { return true; }).map(function (r) {
    var w = W[String(r.id_warga)] || {};
    return {
      id_surat: String(r.id_surat || ''),
      no_surat: String(r.no_surat || ''),
      tanggal: String(r.tanggal || ''),
      id_warga: String(r.id_warga || ''),
      nama_warga: r.nama_warga || w.nama || '(warga dihapus)',
      alamat: w.alamat || '', nik: w.nik || '', telepon: w.telepon || '', pekerjaan: w.pekerjaan || '',
      keperluan: String(r.keperluan || ''),
      tujuan: String(r.tujuan || ''),
      diterbitkan_oleh: String(r.diterbitkan_oleh || ''),
      status: String(r.status || 'aktif')
    };
  });
}
function urutDesc_(rows, kol) {
  return rows.sort(function (a, b) { return a[kol] < b[kol] ? 1 : a[kol] > b[kol] ? -1 : 0; });
}

/**
 * Tulis ulang SATU baris dengan SEMUA kolomnya diisi ulang, lalu timpa dengan `ubah`.
 * Penting: update_ inti hanya mengamankan kolom patch; kolom lain yang tidak ikut di-patch
 * bisa membawa teks yang diawali "=" dan merusak penulisan. Dengan menyalin seluruh baris,
 * setiap sel melewati pengaman aman_() — aman untuk teks apa pun.
 */
function tulisUlang_(t, idcol, id, row, ubah) {
  var patch = {};
  Object.keys(row).forEach(function (k) { if (k !== idcol) patch[k] = row[k]; });
  Object.keys(ubah || {}).forEach(function (k) { patch[k] = ubah[k]; });
  update_(t, idcol, id, patch);
}

/** Saldo kas = total pemasukan − total pengeluaran (transaksi batal diabaikan). */
function saldoKas_(dari, sampai) {
  var out = { masuk: 0, keluar: 0 };
  gabungKas_(function (k) {
    if (k.status === 'batal') return false;
    if (dari && k.tanggal < dari) return false;
    if (sampai && k.tanggal > sampai) return false;
    return true;
  }).forEach(function (k) { out[k.jenis === 'masuk' ? 'masuk' : 'keluar'] += k.jumlah; });
  out.saldo = out.masuk - out.keluar;
  return out;
}

/* ============================================================
 *  IURAN — tagihan per bulan (disiapkan idempoten, dibayar → masuk kas)
 * ============================================================ */
function aksiIuranList_(p, s) {
  var periode = String(p.periode || periodeIni_());
  if (!/^\d{4}-\d{2}$/.test(periode)) throw new Error('Periode tidak valid (format YYYY-MM).');
  var rows = gabungIuran_(function (r) { return r.periode === periode; });
  if (p.status) rows = rows.filter(function (r) { return r.status === p.status; });
  rows.sort(function (a, b) { return a.nama_warga < b.nama_warga ? -1 : a.nama_warga > b.nama_warga ? 1 : 0; });
  return { periode: periode, label: labelPeriode_(periode), rows: rows };
}

function aksiIuranSiapkan_(p, s) {
  var periode = String(p.periode || periodeIni_());
  if (!/^\d{4}-\d{2}$/.test(periode)) throw new Error('Periode tidak valid (format YYYY-MM).');
  if (periode > periodeIni_()) throw new Error('Tagihan untuk ' + labelPeriode_(periode) + ' belum waktunya disiapkan.');
  var jumlah = Math.round(num_(cfg_().jumlah_iuran));
  if (!(jumlah > 0)) throw new Error('Nominal iuran belum diatur. Isi dulu di Pengaturan > Umum.');
  var ada = {};
  all_('iuran').forEach(function (r) { if (String(r.periode) === periode) ada[String(r.id_warga)] = 1; });
  var baru = all_('warga').filter(function (w) {
    return String(w.tagihan_iuran) === 'ya' && String(w.status) !== 'pindah' && !ada[String(w.id_warga)];
  });
  if (!baru.length) return { dibuat: 0, periode: periode, label: labelPeriode_(periode), jumlah: jumlah };
  var gen = nextId_('iuran', 'id_iuran', 'IUR', 6);
  insertMany_('iuran', baru.map(function (w, i) {
    return {
      id_iuran: gen.make(i + 1), periode: periode, id_warga: String(w.id_warga), nama_warga: String(w.nama),
      jumlah: jumlah, tgl_bayar: '', metode: '', status: 'belum', petugas: '', catatan: '', dibuat_pada: sekarang_()
    };
  }));
  log_(s.u, 'iuran_siapkan', periode + ' · ' + baru.length + ' tagihan');
  return { dibuat: baru.length, periode: periode, label: labelPeriode_(periode), jumlah: jumlah };
}

function aksiIuranBayar_(p, s) {
  var id = String(p.id_iuran || '');
  var r = all_('iuran').filter(function (x) { return String(x.id_iuran) === id; })[0];
  if (!r) throw new Error('Tagihan iuran tidak ditemukan.');
  if (String(r.status) === 'lunas') throw new Error('Iuran ' + r.nama_warga + ' periode ' + r.periode + ' sudah lunas.');
  var metode = METODE_BAYAR.indexOf(String(p.metode)) >= 0 ? String(p.metode) : 'tunai';
  var tgl = hariIni_(), jumlah = num_(r.jumlah);
  tulisUlang_('iuran', 'id_iuran', id, r, { status: 'lunas', tgl_bayar: tgl, metode: metode, petugas: s.u });
  // pembayaran iuran otomatis menjadi pemasukan kas
  insert_('kas', {
    id_kas: nextId_('kas', 'id_kas', 'KAS', 6).make(1), tanggal: tgl, jenis: 'masuk', kategori: 'iuran',
    jumlah: jumlah, keterangan: 'Iuran ' + r.nama_warga + ' (' + r.periode + ')', id_iuran: id,
    status: 'aktif', oleh: s.u, dibuat_pada: sekarang_()
  });
  log_(s.u, 'iuran_bayar', r.nama_warga + ' · ' + r.periode + ' · ' + jumlah);
  return { id_iuran: id, status: 'lunas', tgl_bayar: tgl, jumlah: jumlah };
}

/** Batalkan pembayaran iuran (admin): tagihan kembali "belum" dan kas ikut dibatalkan. */
function aksiIuranBatal_(p, s) {
  var id = String(p.id_iuran || '');
  var r = all_('iuran').filter(function (x) { return String(x.id_iuran) === id; })[0];
  if (!r) throw new Error('Tagihan iuran tidak ditemukan.');
  if (String(r.status) !== 'lunas') throw new Error('Tagihan ini belum dibayar, jadi tidak perlu dibatalkan.');
  tulisUlang_('iuran', 'id_iuran', id, r, { status: 'belum', tgl_bayar: '', metode: '', petugas: '' });
  var k = all_('kas').filter(function (x) { return String(x.id_iuran) === id && String(x.status) === 'aktif'; })[0];
  if (k) tulisUlang_('kas', 'id_kas', String(k.id_kas), k, { status: 'batal' });
  log_(s.u, 'iuran_batal', r.nama_warga + ' · ' + r.periode);
  return { id_iuran: id, status: 'belum' };
}

/* ============================================================
 *  KAS RT — buku pemasukan & pengeluaran
 * ============================================================ */
function aksiKasList_(p, s) {
  var dari = String(p.dari || ''), sampai = String(p.sampai || '');
  var rows = gabungKas_(function (k) {
    if (dari && k.tanggal < dari) return false;
    if (sampai && k.tanggal > sampai) return false;
    if (p.jenis && k.jenis !== p.jenis) return false;
    if (p.kategori && k.kategori !== p.kategori) return false;
    if (p.status && k.status !== p.status) return false;
    return true;
  });
  return urutDesc_(rows, 'id_kas').slice(0, 500);
}

function aksiKasSimpan_(p, s) {
  var tanggal = String(p.tanggal || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) throw new Error('Tanggal tidak valid.');
  if (tanggal > hariIni_()) throw new Error('Tanggal tidak boleh di masa depan.');
  var jenis = String(p.jenis || '');
  if (jenis !== 'masuk' && jenis !== 'keluar') throw new Error('Jenis kas tidak valid (masuk atau keluar).');
  var kategori = String(p.kategori || '');
  if (!KATEGORI_KAS[kategori]) throw new Error('Kategori kas tidak dikenal.');
  var jumlah = Math.round(num_(p.jumlah));
  if (!(jumlah > 0)) throw new Error('Jumlah harus lebih dari nol.');
  var keterangan = String(p.keterangan || '').trim().slice(0, 150);
  var id = String(p.id_kas || '');

  if (id) {
    var lama = all_('kas').filter(function (x) { return String(x.id_kas) === id; })[0];
    if (!lama) throw new Error('Catatan kas tidak ditemukan.');
    if (String(lama.status) === 'batal') throw new Error('Catatan kas yang sudah dibatalkan tidak bisa diubah.');
    if (String(lama.id_iuran)) throw new Error('Pembayaran iuran tidak bisa diubah lewat Kas — urus lewat halaman Kas & Iuran.');
    tulisUlang_('kas', 'id_kas', id, lama, { tanggal: tanggal, jenis: jenis, kategori: kategori, jumlah: jumlah, keterangan: keterangan });
    log_(s.u, 'kas_ubah', id + ' · ' + keterangan);
    return { id_kas: id };
  }

  var baru = nextId_('kas', 'id_kas', 'KAS', 6).make(1);
  insert_('kas', {
    id_kas: baru, tanggal: tanggal, jenis: jenis, kategori: kategori, jumlah: jumlah,
    keterangan: keterangan, id_iuran: '', status: 'aktif', oleh: s.u, dibuat_pada: sekarang_()
  });
  log_(s.u, 'kas_' + jenis, baru + ' · ' + keterangan + ' · ' + jumlah);
  return { id_kas: baru };
}

function aksiKasBatal_(p, s) {
  var id = String(p.id_kas || '');
  var k = all_('kas').filter(function (x) { return String(x.id_kas) === id; })[0];
  if (!k) throw new Error('Catatan kas tidak ditemukan.');
  if (String(k.status) === 'batal') throw new Error('Catatan kas ini sudah dibatalkan.');
  if (String(k.id_iuran)) throw new Error('Pembayaran iuran tidak dibatalkan lewat Kas — pakai tombol batalkan di halaman Kas & Iuran.');
  tulisUlang_('kas', 'id_kas', id, k, { status: 'batal' });
  log_(s.u, 'kas_batal', id);
  return { id_kas: id, status: 'batal' };
}

/* ============================================================
 *  SURAT PENGANTAR
 * ============================================================ */
function aksiSuratTerbit_(p, s) {
  var w = all_('warga').filter(function (x) { return String(x.id_warga) === String(p.id_warga); })[0];
  if (!w) throw new Error('Pilih warga dulu.');
  var keperluan = String(p.keperluan || '').trim();
  if (!keperluan) throw new Error('Keperluan surat wajib diisi.');
  var tujuan = String(p.tujuan || '').trim().slice(0, 120);
  var cfg = cfg_(), today = hariIni_();

  var ada = {};
  all_('surat_terbit').forEach(function (r) { ada[String(r.no_surat)] = 1; });
  var urut = all_('surat_terbit').filter(function (r) { return r.tanggal === today; }).length + 1, no;
  var kodert = String(cfg.nama_rt || 'RT').replace(/[^0-9A-Za-z]/g, '');
  do {
    no = ('000' + urut).slice(-3) + '/' + kodert + '/' + (BULAN_ROMAWI[+today.slice(5, 7) - 1] || '') + '/' + today.slice(0, 4);
    urut++;
  } while (ada[no]);

  var id = nextId_('surat_terbit', 'id_surat', 'SRT', 6).make(1);
  insert_('surat_terbit', {
    id_surat: id, no_surat: no, tanggal: today, id_warga: String(w.id_warga), nama_warga: String(w.nama),
    keperluan: keperluan.slice(0, 200), tujuan: tujuan, diterbitkan_oleh: s.u, status: 'aktif', dibuat_pada: sekarang_()
  });
  log_(s.u, 'surat_terbit', no + ' · ' + w.nama);
  return {
    id_surat: id, no_surat: no, tanggal: today, keperluan: keperluan, tujuan: tujuan,
    nama_rt: cfg.nama_rt || '', wilayah: cfg.wilayah || '', kepala_rt: cfg.kepala_rt || '',
    warga: salinWarga_(w, 'id_warga')
  };
}

function aksiSuratList_(p, s) {
  var rows = gabungSurat_(function (r) {
    if (p.id_warga && r.id_warga !== String(p.id_warga)) return false;
    return true;
  });
  return urutDesc_(rows, 'id_surat').slice(0, 200);
}

/* ============================================================
 *  Dashboard beranda
 * ============================================================ */
function aksiDashboard_(p, s) {
  var today = hariIni_(), periode = periodeIni_(), bulan = today.slice(0, 7);

  var warga = all_('warga');
  var iuranBulan = all_('iuran').filter(function (r) { return r.periode === periode; });
  var lunas = iuranBulan.filter(function (r) { return String(r.status) === 'lunas'; });
  var belum = iuranBulan.filter(function (r) { return String(r.status) !== 'lunas'; });

  var kas = gabungKas_(function (k) { return k.status !== 'batal'; });
  var saldo = 0, masukBulan = 0, keluarBulan = 0;
  kas.forEach(function (k) {
    saldo += k.jenis === 'masuk' ? k.jumlah : -k.jumlah;
    if (k.tanggal.slice(0, 7) === bulan) { if (k.jenis === 'masuk') masukBulan += k.jumlah; else keluarBulan += k.jumlah; }
  });

  // arus kas 30 hari
  var tren = [], peta = {};
  for (var i = 29; i >= 0; i--) { var d = tambahHari_(today, -i); peta[d] = { tgl: d, masuk: 0, keluar: 0 }; tren.push(peta[d]); }
  kas.forEach(function (k) { if (peta[k.tanggal]) peta[k.tanggal][k.jenis] += k.jumlah; });

  var pengumuman = urutDesc_(gabungPengumumanAktif_(), 'id_pengumuman').slice(0, 5);

  return {
    stats: {
      warga: warga.filter(function (w) { return String(w.status) !== 'pindah'; }).length,
      kepala_keluarga: warga.filter(function (w) { return String(w.hubungan) === 'kepala'; }).length,
      kas_saldo: saldo,
      kas_masuk_bulan: masukBulan,
      kas_keluar_bulan: keluarBulan,
      iuran_terkumpul: sum_(lunas, function (r) { return num_(r.jumlah); }),
      iuran_lunas: lunas.length,
      iuran_belum: belum.length,
      iuran_target: iuranBulan.length,
      surat_bulan: all_('surat_terbit').filter(function (r) { return r.tanggal.slice(0, 7) === bulan; }).length,
      pengumuman_aktif: pengumuman.length
    },
    tren: tren,
    belum_bayar: belum.slice(0, 6).map(function (r) {
      var w = petaWarga_()[String(r.id_warga)] || {};
      return { id_iuran: r.id_iuran, periode: r.periode, nama_warga: r.nama_warga, alamat: w.alamat || '', jumlah: num_(r.jumlah) };
    }),
    pengumuman: pengumuman,
    kas_terbaru: kas.slice().sort(function (a, b) { return a.id_kas < b.id_kas ? 1 : -1; }).slice(0, 6)
  };
}

function gabungPengumumanAktif_() {
  return all_('pengumuman').filter(function (x) { return String(x.status) !== 'arsip'; }).map(function (x) {
    return {
      id_pengumuman: String(x.id_pengumuman || ''), judul: String(x.judul || ''),
      tanggal: String(x.tanggal || ''), kategori: String(x.kategori || 'info'),
      isi: String(x.isi || ''), status: String(x.status || 'aktif')
    };
  });
}

/* ============================================================
 *  Laporan periode
 * ============================================================ */
function aksiLaporan_(p, s) {
  var dari = String(p.dari || hariIni_().slice(0, 8) + '01'), sampai = String(p.sampai || hariIni_());
  if (dari > sampai) throw new Error('Tanggal awal harus sebelum tanggal akhir.');

  // kas dalam periode + rekap per kategori + harian
  var kas = gabungKas_(function (k) { return k.status !== 'batal' && k.tanggal >= dari && k.tanggal <= sampai; });
  var perKat = {}, harian = {};
  var masuk = 0, keluar = 0;
  kas.forEach(function (k) {
    var r = perKat[k.kategori] = perKat[k.kategori] || { kategori: k.kategori, nama: k.label_kategori, masuk: 0, keluar: 0 };
    r[k.jenis] += k.jumlah;
    if (k.jenis === 'masuk') masuk += k.jumlah; else keluar += k.jumlah;
    var h = harian[k.tanggal] = harian[k.tanggal] || { tanggal: k.tanggal, masuk: 0, keluar: 0 };
    h[k.jenis] += k.jumlah;
  });

  // iuran per periode yang beririsan dengan rentang laporan
  var b1 = dari.slice(0, 7), b2 = sampai.slice(0, 7), perPeriode = {};
  all_('iuran').forEach(function (r) {
    var pr = String(r.periode);
    if (pr < b1 || pr > b2) return;
    var x = perPeriode[pr] = perPeriode[pr] || { periode: pr, label: labelPeriode_(pr), tagihan: 0, lunas: 0, belum: 0, nominal: 0, nominal_tagihan: 0 };
    x.tagihan++; x.nominal_tagihan += num_(r.jumlah);
    if (String(r.status) === 'lunas') { x.lunas++; x.nominal += num_(r.jumlah); } else x.belum++;
  });
  var iuranRows = Object.keys(perPeriode).sort().reverse().map(function (k) { return perPeriode[k]; });

  var surat = gabungSurat_(function (r) { return r.tanggal >= dari && r.tanggal <= sampai && r.status !== 'batal'; });

  return {
    dari: dari, sampai: sampai,
    kas: {
      masuk: masuk, keluar: keluar, saldo: masuk - keluar,
      kategori: Object.keys(perKat).map(function (k) { return perKat[k]; })
        .sort(function (a, b) { return (b.masuk + b.keluar) - (a.masuk + a.keluar); })
    },
    harian: Object.keys(harian).sort().map(function (k) { return harian[k]; }),
    iuran: iuranRows,
    iuran_total: {
      tagihan: sum_(iuranRows, function (r) { return r.tagihan; }),
      lunas: sum_(iuranRows, function (r) { return r.lunas; }),
      belum: sum_(iuranRows, function (r) { return r.belum; }),
      nominal: sum_(iuranRows, function (r) { return r.nominal; }),
      nominal_tagihan: sum_(iuranRows, function (r) { return r.nominal_tagihan; })
    },
    surat: surat.length,
    warga: all_('warga').filter(function (w) { return String(w.status) !== 'pindah'; }).length
  };
}

/* ============================================================
 *  Data contoh (dipanggil wizard bila dicentang)
 * ============================================================ */
function isiContoh() {
  var t = sekarang_(), today = hariIni_(), s = { u: 'sistem', n: 'Data contoh', r: 'admin' };

  var warga = [
    ['Budi Santoso', '3271011205800004', 'laki', '1980-05-12', '081234567890', 'Jl. Melati No. 12', 'kepala', 'ya', 'tetap', 'Wiraswasta', 'Ketua blok A'],
    ['Siti Aminah', '3271015505850002', 'perempuan', '1985-08-25', '081298765432', 'Jl. Melati No. 12', 'istri', 'tidak', 'tetap', 'Ibu rumah tangga', ''],
    ['Rudi Hartono', '3271011003750001', 'laki', '1975-03-10', '081312345678', 'Jl. Kenanga No. 4', 'kepala', 'ya', 'tetap', 'Pegawai swasta', ''],
    ['Dewi Lestari', '3271014507900003', 'perempuan', '1990-07-05', '081398761234', 'Blok B-07', 'kepala', 'ya', 'tetap', 'Guru', ''],
    ['Ahmad Fauzi', '3271010809880005', 'laki', '1988-09-08', '085711223344', 'Blok B-11', 'kepala', 'ya', 'kontrak', 'Teknisi', 'Kontrak 2 tahun'],
    ['Rina Marlina', '3271016001950006', 'perempuan', '1995-01-20', '085755667788', 'Blok C-02', 'kepala', 'ya', 'tetap', 'Perawat', ''],
    ['Joko Prasetyo', '3271011506700007', 'laki', '1970-06-15', '081200011122', 'Jl. Anggrek No. 9', 'kepala', 'ya', 'tetap', 'Petugas keamanan', 'Ketua ronda'],
    ['Maya Putri', '3271015204020008', 'perempuan', '2002-04-12', '081200033344', 'Jl. Anggrek No. 9', 'anak', 'tidak', 'tetap', 'Mahasiswa', ''],
    ['Hendra Gunawan', '3271012202850009', 'laki', '1985-02-22', '081200055566', 'Kos Melati No. 3', 'kontrak', 'tidak', 'kos', 'Karyawan', 'Kos di blok C'],
    ['Endang Suryani', '3271014805650010', 'perempuan', '1965-05-08', '081200077788', 'Jl. Melati No. 12', 'istri', 'tidak', 'pindah', 'Pensiunan', 'Pindah ke Bekasi']
  ];
  var gw = nextId_('warga', 'id_warga', 'WRG', 4);
  insertMany_('warga', warga.map(function (d, i) {
    return {
      id_warga: gw.make(i + 1), nama: d[0], nik: d[1], jenis_kelamin: d[2], tgl_lahir: d[3], telepon: d[4],
      alamat: d[5], hubungan: d[6], tagihan_iuran: d[7], status: d[8], pekerjaan: d[9], catatan: d[10],
      dibuat_pada: t, diubah_pada: ''
    };
  }));

  var pengumuman = [
    ['Kerja bakti bulanan', -2, 'acara', 'Kerja bakti dilaksanakan Minggu pagi pukul 07.00 di lapangan blok A. Warga diharapkan membawa peralatan sapu dan karung.'],
    ['Iuran bulanan jatuh tempo', -4, 'iuran', 'Iuran bulanan sebesar Rp50.000 per warga ditagihkan pada awal bulan. Pembayaran dapat dilakukan ke bendahara atau lewat transfer.'],
    ['Peringatan penggunaan selokan', -6, 'peringatan', 'Mohong warga tidak membuang sampah ke selokan. Sampah organik dan non-organik dipisah sesuai jadwal pengangkutan.'],
    ['Posyandu balita', -9, 'info', 'Kegiatan posyandu balita dilaksanakan tanggal 20 di balai RT. Ibu-ibu dimohon membawa buku KIA anak.'],
    ['Perayaan 17 Agustus', -12, 'acara', 'Rencana lomba 17 Agustusan sedang disusun. Warga yang ingin berkontribusi dapat menghubungi sekretariat RT.']
  ];
  var gp = nextId_('pengumuman', 'id_pengumuman', 'PGN', 3);
  insertMany_('pengumuman', pengumuman.map(function (d, i) {
    return {
      id_pengumuman: gp.make(i + 1), judul: d[0], tanggal: tambahHari_(today, d[1]), kategori: d[2],
      isi: d[3], status: 'aktif', dibuat_pada: t, diubah_pada: ''
    };
  }));

  // iuran tiga bulan terakhir (tagihan dibuat otomatis, sebagian sudah dibayar)
  var p0 = today.slice(0, 7), p1 = bulanN_(today, -1), p2 = bulanN_(today, -2);
  [p2, p1, p0].forEach(function (pr) { aksiIuranSiapkan_({ periode: pr }, s); });
  var tagihan = all_('iuran');
  tagihan.filter(function (r) { return r.periode !== p0; }).forEach(function (r) {
    aksiIuranBayar_({ id_iuran: r.id_iuran, metode: r.periode === p1 ? 'tunai' : 'transfer' }, s);
  });
  var bulanIni = all_('iuran').filter(function (r) { return r.periode === p0; });
  bulanIni.slice(0, Math.max(0, bulanIni.length - 2)).forEach(function (r) {
    aksiIuranBayar_({ id_iuran: r.id_iuran, metode: 'tunai' }, s);
  });

  // kas manual (di luar iuran)
  var kasManual = [
    [-14, 'keluar', 'kebersihan', 'Sapu jagat & alat kebersihan', 120000],
    [-11, 'masuk', 'sumbangan', 'Sumbangan hajatan warga blok B', 250000],
    [-8, 'keluar', 'keamanan', 'Honor petugas ronda', 300000],
    [-5, 'keluar', 'kegiatan', 'Konsumsi kerja bakti', 175000],
    [-3, 'masuk', 'sumbangan', 'Donasi perbaikan pos ronda', 150000],
    [-2, 'keluar', 'lainnya', 'Perbaikan lampu jalan', 95000]
  ];
  kasManual.forEach(function (d) {
    aksiKasSimpan_({ tanggal: tambahHari_(today, d[0]), jenis: d[1], kategori: d[2], keterangan: d[3], jumlah: d[4] }, s);
  });

  // dua surat pengantar contoh
  aksiSuratTerbit_({ id_warga: gw.make(1), keperluan: 'Pembukaan rekening bank', tujuan: 'Bank BRI Cabang Cileungsi' }, s);
  aksiSuratTerbit_({ id_warga: gw.make(4), keperluan: 'Pengajuan nikah', tujuan: 'KUA Kecamatan Cileungsi' }, s);
}
