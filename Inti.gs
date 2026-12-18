/**
 * ============================================================
 *  INTI APLIKASI — database Sheets, akun & sesi, CRUD generik,
 *  media (gambar base64 di spreadsheet), tema, backup & ganti database.
 *  Biasanya TIDAK perlu diubah. Logika bisnis ada di Domain.gs,
 *  konfigurasi ada di Konfigurasi.gs.
 * ============================================================
 */

var TTL_SESI = 21600;            // 6 jam
var POTONG_MEDIA = 45000;        // batas sel Sheets 50.000 karakter → base64 dipotong per 45.000
var MAKS_MEDIA = 1500000;        // maksimal ±1,1 MB per gambar (setelah base64)
var TZ = Session.getScriptTimeZone();
var MIME_SHEET = 'application/vnd.google-apps.spreadsheet';

var SKEMA_SISTEM = {
  pengguna: ['username*', 'nama', 'role', 'salt*', 'hash*', 'aktif', 'dibuat_pada*', 'login_terakhir*'],
  pengaturan: ['kunci*', 'nilai*', 'keterangan'],
  media: ['id_media*', 'bagian', 'total', 'mime*', 'nama', 'ukuran', 'data*', 'dibuat_pada*'],
  log: ['waktu*', 'pengguna', 'aksi', 'detail']
};

var _ss = null, _cfg = null, _memo = {}, _skema = null;

/* ============================================================
 *  Titik masuk web app
 * ============================================================ */
function doGet(e) {
  var b = boot();
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle(b.nama + (b.tagline ? ' — ' + b.tagline : ''))
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include_(f) {
  return HtmlService.createHtmlOutputFromFile(f).getContent();
}

/** Data untuk layar awal (wizard / login). Di-cache agar cepat. */
function boot() {
  var c = CacheService.getScriptCache(), kk = 'boot_' + dbGen_();
  if (terpasang_()) {
    var hit = c.get(kk);
    if (hit) return JSON.parse(hit);
  }
  var r = {
    terpasang: terpasang_(), versi: APP.versi, kode: APP.kode,
    nama: APP.nama, tagline: APP.tagline, ikon: APP.ikon,
    tema: { primer: APP.tema.primer, latar: APP.tema.latar, mode: APP.tema.mode }, logo: ''
  };
  if (r.terpasang) {
    try {
      var k = cfgRaw_();
      r.nama = k.nama_aplikasi; r.tagline = k.tagline;
      r.tema = { primer: k.tema_primer, latar: k.tema_latar, mode: k.tema_mode };
      if (k.logo_media) r.logo = mediaAmbil_([k.logo_media])[k.logo_media] || '';
    } catch (e) { r.galat = String(e.message || e); }
    var js = JSON.stringify(r);
    if (js.length < 95000 && !r.galat) c.put(kk, js, 3600);
  } else {
    r.app = { hero: APP.hero, fitur: APP.fitur, contoh: APP.contoh };
    r.pengaturanApp = PENGATURAN_APP;
  }
  return r;
}
function bootReset_() { try { CacheService.getScriptCache().remove('boot_' + dbGen_()); } catch (e) {} }

/* ============================================================
 *  Utilitas umum
 * ============================================================ */
function props_() { return PropertiesService.getScriptProperties(); }
function terpasang_() { return props_().getProperty('TERPASANG') === '1' && !!props_().getProperty('SS_ID'); }
function dbGen_() { return props_().getProperty('DB_GEN') || '1'; }

function ss_() {
  if (_ss) return _ss;
  var id = props_().getProperty('SS_ID');
  if (!id) throw new Error('Aplikasi belum dipasang.');
  try { _ss = SpreadsheetApp.openById(id); }
  catch (e) { throw new Error('Spreadsheet database tidak bisa dibuka (mungkin terhapus atau akses dicabut). Admin dapat memilih database lain lewat Pengaturan > Data & Backup.'); }
  return _ss;
}
function pakaiSs_(ss) { _ss = ss; _cfg = null; _memo = {}; }

function hariIni_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function sekarang_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function tms_(iso) {
  var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) throw new Error('Format tanggal tidak valid: ' + iso);
  return Date.UTC(+m[1], +m[2] - 1, +m[3]);
}
function selisih_(a, b) { return Math.round((tms_(b) - tms_(a)) / 86400000); }
function tambahHari_(iso, n) { return new Date(tms_(iso) + n * 86400000).toISOString().slice(0, 10); }
function uniq_(arr) { var s = {}, o = []; arr.forEach(function (x) { if (!s[x]) { s[x] = 1; o.push(x); } }); return o; }
function idx_(arr, key) { var o = {}; arr.forEach(function (r) { o[r[key]] = r; }); return o; }
function sum_(arr, fn) { return arr.reduce(function (a, x) { return a + (Number(fn(x)) || 0); }, 0); }
function num_(v) { var n = Number(v); return isFinite(n) ? n : 0; }
function salin_(o) { return JSON.parse(JSON.stringify(o)); }

/* ============================================================
 *  Skema (gabungan MODUL + SKEMA_EXTRA + SKEMA_SISTEM)
 * ============================================================ */
var TIPE_TEKS = { teks: 1, paragraf: 1, tanggal: 1, pilihan: 1, ref: 1, gambar: 1, email: 1, telepon: 1, ya_tidak: 1 };

function skema_() {
  if (_skema) return _skema;
  var s = {};
  Object.keys(MODUL).forEach(function (k) {
    var m = MODUL[k];
    s[k] = [m.idKolom + '*'].concat(m.field.map(function (f) { return f.k + (TIPE_TEKS[f.t] ? '*' : ''); }), ['dibuat_pada*', 'diubah_pada*']);
  });
  Object.keys(SKEMA_EXTRA).forEach(function (k) { s[k] = SKEMA_EXTRA[k]; });
  Object.keys(SKEMA_SISTEM).forEach(function (k) { s[k] = SKEMA_SISTEM[k]; });
  _skema = s;
  return s;
}
function urutanSheet_() { return Object.keys(skema_()); }
function cols_(t) {
  var s = skema_()[t];
  if (!s) throw new Error('Tabel tidak dikenal: ' + t);
  return s.map(function (c) { return c.replace('*', ''); });
}

/* ============================================================
 *  Lapisan database (Google Sheets)
 * ============================================================ */
function sh_(t) {
  var s = ss_().getSheetByName(t);
  if (!s) throw new Error('Sheet "' + t + '" tidak ditemukan di spreadsheet.');
  return s;
}

function norm_(v) {
  if (v instanceof Date) {
    var jam = Utilities.formatDate(v, TZ, 'HH:mm:ss');
    return Utilities.formatDate(v, TZ, jam === '00:00:00' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss');
  }
  if (typeof v === 'string' && v.charAt(0) === "'" && /^'[=+\-@]/.test(v)) return v.slice(1);
  return v;
}
/** Cegah formula injection: teks diawali '=' disimpan sebagai teks biasa. */
function aman_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' && v.charAt(0) === '=') return "'" + v;
  return v;
}

/** Semua baris tabel sebagai array objek. Dibaca sekali per permintaan (memo), dikembalikan sebagai salinan. */
function all_(t) {
  if (!_memo[t]) {
    var s = sh_(t), n = s.getLastRow(), c = cols_(t), out = [];
    if (n >= 2) {
      var head = s.getRange(1, 1, 1, Math.max(s.getLastColumn(), 1)).getValues()[0].map(String);
      var pos = c.map(function (k) { return head.indexOf(k); });
      out = s.getRange(2, 1, n - 1, head.length).getValues().map(function (r) {
        var o = {};
        c.forEach(function (k, i) { o[k] = pos[i] < 0 ? '' : norm_(r[pos[i]]); });
        return o;
      });
    }
    if (t === 'media') return out;   // data besar: jangan di-memo
    _memo[t] = out;
  }
  return _memo[t].map(function (o) { var c = {}; for (var k in o) c[k] = o[k]; return c; });
}
function lupa_(t) { delete _memo[t]; }

function kolomFisik_(t) {
  var s = sh_(t);
  return s.getRange(1, 1, 1, Math.max(s.getLastColumn(), 1)).getValues()[0].map(String);
}

function insertMany_(t, rows) {
  if (!rows.length) return;
  var s = sh_(t), head = kolomFisik_(t), start = s.getLastRow() + 1, akhir = start + rows.length - 1;
  if (akhir > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), akhir - s.getMaxRows() + 50);
  s.getRange(start, 1, rows.length, head.length).setValues(rows.map(function (o) {
    return head.map(function (k) { return aman_(o[k]); });
  }));
  lupa_(t);
}
function insert_(t, obj) { insertMany_(t, [obj]); return obj; }

function cariBaris_(t, idcol, id) {
  var s = sh_(t), n = s.getLastRow();
  if (n < 2) return -1;
  var ci = kolomFisik_(t).indexOf(idcol);
  if (ci < 0) throw new Error('Kolom ' + idcol + ' tidak ada di sheet ' + t);
  var ids = s.getRange(2, ci + 1, n - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function update_(t, idcol, id, patch) {
  var row = cariBaris_(t, idcol, id);
  if (row < 0) throw new Error('Data tidak ditemukan: ' + id);
  var s = sh_(t), head = kolomFisik_(t);
  var rg = s.getRange(row, 1, 1, head.length), v = rg.getValues()[0];
  Object.keys(patch).forEach(function (k) { var j = head.indexOf(k); if (j >= 0) v[j] = aman_(patch[k]); });
  rg.setValues([v]);
  lupa_(t);
  return row;
}

function remove_(t, idcol, id) {
  var row = cariBaris_(t, idcol, id);
  if (row < 0) return false;
  hapusBaris_(sh_(t), row, 1);
  lupa_(t);
  return true;
}
/** Sheets menolak menghapus SEMUA baris non-beku → sisakan cadangan baris kosong dulu. */
function hapusBaris_(s, row, n) {
  if (s.getMaxRows() - n <= 1) s.insertRowsAfter(s.getMaxRows(), 20);
  if (n === 1) s.deleteRow(row); else s.deleteRows(row, n);
}

/** Penomoran berurutan: PREFIX + angka berisi nol, mis. BRG0001. */
function nextId_(t, idcol, prefix, pad) {
  var s = sh_(t), n = s.getLastRow(), max = 0;
  if (n >= 2) {
    var ci = kolomFisik_(t).indexOf(idcol);
    s.getRange(2, ci + 1, n - 1, 1).getValues().forEach(function (r) {
      var m = String(r[0]).match(/(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
  }
  return { n: max, make: function (k) { var x = String(max + k); while (x.length < pad) x = '0' + x; return prefix + x; } };
}

function log_(user, aksi, detail) {
  try { insert_('log', { waktu: sekarang_(), pengguna: user, aksi: aksi, detail: String(detail || '').slice(0, 500) }); } catch (e) {}
}

/* ============================================================
 *  Struktur database: buat / periksa / perbaiki
 * ============================================================ */
function siapkanDb_(ss, warna) {
  var sk = skema_(), urut = urutanSheet_();
  // sheet bawaan kosong ("Sheet1"/"Lembar1") dibuang setelah tabel dibuat
  var sisa = ss.getSheets().filter(function (s) { return urut.indexOf(s.getName()) < 0 && s.getLastRow() === 0; });
  urut.forEach(function (t) {
    var s = ss.getSheetByName(t) || ss.insertSheet(t);
    var names = cols_(t);
    var head = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
    if (!head.join('')) head = [];
    // tambahkan kolom yang belum ada di ujung kanan (migrasi aman, data lama utuh)
    var kurang = names.filter(function (c) { return head.indexOf(c) < 0; });
    if (kurang.length) {
      if (s.getMaxColumns() < head.length + kurang.length) s.insertColumnsAfter(s.getMaxColumns(), head.length + kurang.length - s.getMaxColumns());
      s.getRange(1, head.length + 1, 1, kurang.length).setValues([kurang]);
      head = head.concat(kurang);
    }
    s.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground(warna || '#a9795a').setFontColor('#ffffff');
    s.setFrozenRows(1);
    sk[t].forEach(function (c) {
      var j = head.indexOf(c.replace('*', ''));
      if (c.indexOf('*') > -1 && j >= 0) s.getRange(1, j + 1, s.getMaxRows(), 1).setNumberFormat('@');
    });
    if (kurang.length) for (var i = 0; i < head.length; i++) s.setColumnWidth(i + 1, t === 'media' && head[i] === 'data' ? 220 : 130);
  });
  sisa.forEach(function (s) { if (ss.getSheets().length > 1) ss.deleteSheet(s); });
}

/**
 * Migrasi otomatis: bila skema di kode berubah (field/tabel baru setelah update kode),
 * sheet & kolom yang kurang ditambahkan sekali saja. Data lama tidak diubah.
 */
function migrasi_() {
  var js = JSON.stringify(skema_()), h = 5381;
  for (var i = 0; i < js.length; i++) h = ((h * 33) ^ js.charCodeAt(i)) >>> 0;
  var sig = props_().getProperty('SS_ID') + '|' + h.toString(36);
  if (props_().getProperty('SKEMA_SIG') === sig) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (props_().getProperty('SKEMA_SIG') === sig) return;
    siapkanDb_(ss_(), cfgRaw_().tema_primer);
    _memo = {};
    props_().setProperty('SKEMA_SIG', sig);
  } finally { lock.releaseLock(); }
}

/** Laporan kesesuaian spreadsheet dengan skema aplikasi. */
function periksaDb_(ss) {
  var r = { sheetKurang: [], kolomKurang: [], jumlah: {}, admin: 0, akun: [], tag: false };
  urutanSheet_().forEach(function (t) {
    var s = ss.getSheetByName(t);
    if (!s) { r.sheetKurang.push(t); return; }
    var head = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
    cols_(t).forEach(function (c) { if (head.indexOf(c) < 0) r.kolomKurang.push(t + '.' + c); });
    r.jumlah[t] = Math.max(0, s.getLastRow() - 1);
    if (t === 'pengguna' && s.getLastRow() > 1) {
      var iu = head.indexOf('username'), ir = head.indexOf('role'), ia = head.indexOf('aktif');
      s.getRange(2, 1, s.getLastRow() - 1, head.length).getValues().forEach(function (x) {
        if (iu < 0) return;
        r.akun.push(String(x[iu]));
        if (ir >= 0 && String(x[ir]) === 'admin' && (ia < 0 || String(x[ia]) === 'ya')) r.admin++;
      });
    }
  });
  r.cocok = !r.sheetKurang.length && !r.kolomKurang.length;
  r.kosong = r.sheetKurang.length === urutanSheet_().length;
  return r;
}

function tag_() { return 'GASAPPDB' + String(APP.kode).replace(/[^a-z0-9]/gi, ''); }
function tandai_(ss, ket) {
  try { DriveApp.getFileById(ss.getId()).setDescription(tag_() + ' · ' + APP.nama + (ket ? ' · ' + ket : '')); } catch (e) {}
}

/* ============================================================
 *  Pengaturan (inti + aplikasi)
 * ============================================================ */
function defInti_() {
  return [
    { k: 'nama_aplikasi', l: 'Nama aplikasi', t: 'teks', awal: APP.nama, maks: 60, wajib: 1 },
    { k: 'tagline', l: 'Tagline', t: 'teks', awal: APP.tagline, maks: 80 },
    { k: 'tema_primer', l: 'Warna utama', t: 'warna', awal: APP.tema.primer },
    { k: 'tema_latar', l: 'Warna latar', t: 'warna', awal: APP.tema.latar },
    { k: 'tema_mode', l: 'Mode tampilan', t: 'pilihan', awal: APP.tema.mode || 'terang', opsi: [['terang', 'Terang'], ['gelap', 'Gelap'], ['otomatis', 'Ikuti perangkat']] },
    { k: 'logo_media', l: 'Logo', t: 'gambar', awal: '' },
    { k: 'hero_media', l: 'Gambar sampul beranda', t: 'gambar', awal: '' },
    { k: 'hero_judul', l: 'Judul sampul beranda', t: 'teks', awal: '', maks: 80 },
    { k: 'hero_teks', l: 'Teks sampul beranda', t: 'teks', awal: '', maks: 240 },
    { k: 'backup_otomatis', l: 'Backup otomatis', t: 'pilihan', awal: 'mati', opsi: [['mati', 'Mati'], ['harian', 'Setiap hari (±01.00)'], ['mingguan', 'Setiap Senin (±01.00)']] },
    { k: 'backup_simpan', l: 'Simpan backup otomatis terakhir', t: 'angka', awal: '7', min: 1, max: 60 }
  ];
}
function defSemua_() { return defInti_().concat(PENGATURAN_APP); }

function cfgRaw_() {
  if (_cfg) return _cfg;
  var o = {};
  all_('pengaturan').forEach(function (r) { o[r.kunci] = String(r.nilai); });
  defSemua_().forEach(function (d) { if (o[d.k] === undefined || o[d.k] === '') o[d.k] = d.awal === undefined ? '' : String(d.awal); });
  _cfg = o;
  return o;
}
/** Nilai pengaturan dengan tipe yang benar (angka/uang → Number). */
function cfg_() {
  var r = cfgRaw_(), o = {};
  defSemua_().forEach(function (d) { o[d.k] = (d.t === 'angka' || d.t === 'uang') ? num_(r[d.k]) : r[d.k]; });
  return o;
}

function validasiNilai_(d, v) {
  var s = v === undefined || v === null ? '' : String(v).trim();
  if (d.t === 'angka' || d.t === 'uang') {
    if (s === '') s = String(d.awal || 0);
    var n = Number(s);
    if (!isFinite(n)) throw new Error(d.l + ' harus berupa angka.');
    if (d.min !== undefined && n < d.min) throw new Error(d.l + ' minimal ' + d.min + '.');
    if (d.max !== undefined && n > d.max) throw new Error(d.l + ' maksimal ' + d.max + '.');
    return String(d.t === 'uang' ? Math.round(n) : n);
  }
  if (d.t === 'warna') {
    if (!/^#[0-9a-f]{6}$/i.test(s)) throw new Error(d.l + ' harus kode warna seperti #a9795a.');
    return s.toLowerCase();
  }
  if (d.t === 'pilihan') {
    var ok = d.opsi.map(function (x) { return Array.isArray(x) ? x[0] : x; });
    if (ok.indexOf(s) < 0) throw new Error(d.l + ': pilihan tidak valid.');
    return s;
  }
  if (d.t === 'ya_tidak') return (v === true || s === 'ya') ? 'ya' : 'tidak';
  if (d.wajib && !s) throw new Error(d.l + ' wajib diisi.');
  return s.slice(0, d.maks || 200);
}

/** Simpan sekumpulan pengaturan. Field gambar boleh berisi dataURL (baru), '' (hapus), atau id lama. */
function simpanPengaturan_(nilai) {
  var lama = cfgRaw_(), hasil = {};
  defSemua_().forEach(function (d) {
    if (!(d.k in nilai)) return;
    if (d.t === 'gambar') {
      var v = String(nilai[d.k] || '');
      if (v === lama[d.k]) return;
      if (v.indexOf('data:') === 0) { hasil[d.k] = mediaSimpan_(v, d.k); }
      else if (v === '') { hasil[d.k] = ''; }
      else return;
      if (lama[d.k]) mediaHapus_(lama[d.k]);
      return;
    }
    hasil[d.k] = validasiNilai_(d, nilai[d.k]);
  });
  var ada = {};
  all_('pengaturan').forEach(function (r) { ada[r.kunci] = 1; });
  var baru = [];
  Object.keys(hasil).forEach(function (k) {
    if (ada[k]) update_('pengaturan', 'kunci', k, { nilai: hasil[k] });
    else {
      var d = defSemua_().filter(function (x) { return x.k === k; })[0];
      baru.push({ kunci: k, nilai: hasil[k], keterangan: d ? d.l : '' });
    }
  });
  insertMany_('pengaturan', baru);
  _cfg = null;
  bootReset_();
  return hasil;
}

/* ============================================================
 *  Media: gambar base64 disimpan di sheet "media" (dipotong per 45.000 karakter)
 * ============================================================ */
function mediaSimpan_(dataUrl, nama) {
  var m = String(dataUrl).match(/^data:(image\/(?:png|jpeg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Format gambar tidak didukung (pakai PNG, JPG, WEBP, GIF, atau SVG).');
  if (dataUrl.length > MAKS_MEDIA) throw new Error('Ukuran gambar terlalu besar. Maksimal sekitar 1 MB.');
  var id = 'M' + Utilities.getUuid().replace(/-/g, '').slice(0, 14).toUpperCase();
  var b64 = m[2], parts = [];
  for (var i = 0; i < b64.length; i += POTONG_MEDIA) parts.push(b64.slice(i, i + POTONG_MEDIA));
  var t = sekarang_();
  insertMany_('media', parts.map(function (x, j) {
    // awalan '~' mencegah potongan yang diawali '=' / '+' dibaca sebagai formula
    return { id_media: id, bagian: j + 1, total: parts.length, mime: m[1], nama: String(nama || '').slice(0, 80), ukuran: Math.round(b64.length * 3 / 4), data: '~' + x, dibuat_pada: t };
  }));
  return id;
}

/** Ambil beberapa gambar sekaligus → { id: dataURL }. */
function mediaAmbil_(ids) {
  ids = uniq_((ids || []).map(String).filter(Boolean)).slice(0, 60);
  var out = {};
  if (!ids.length) return out;
  var s = sh_('media'), n = s.getLastRow();
  if (n < 2) return out;
  var head = kolomFisik_('media'), iId = head.indexOf('id_media');
  var kol = s.getRange(2, iId + 1, n - 1, 1).getValues(), letak = {};
  for (var i = 0; i < kol.length; i++) {
    var k = String(kol[i][0]);
    if (ids.indexOf(k) < 0) continue;
    if (!letak[k]) letak[k] = { awal: i + 2, jml: 0 };
    letak[k].jml++;
  }
  var iB = head.indexOf('bagian'), iM = head.indexOf('mime'), iD = head.indexOf('data');
  Object.keys(letak).forEach(function (k) {
    var L = letak[k];
    var rows = s.getRange(L.awal, 1, L.jml, head.length).getValues()
      .filter(function (r) { return String(r[iId]) === k; })
      .sort(function (a, b) { return a[iB] - b[iB]; });
    if (!rows.length) return;
    out[k] = 'data:' + rows[0][iM] + ';base64,' + rows.map(function (r) { return String(r[iD]).replace(/^~/, ''); }).join('');
  });
  return out;
}

function mediaHapus_(id) {
  if (!id) return;
  var s = sh_('media'), n = s.getLastRow();
  if (n < 2) return;
  var iId = kolomFisik_('media').indexOf('id_media');
  var kol = s.getRange(2, iId + 1, n - 1, 1).getValues();
  for (var i = kol.length - 1; i >= 0; i--) {
    if (String(kol[i][0]) !== String(id)) continue;
    var j = i;
    while (j > 0 && String(kol[j - 1][0]) === String(id)) j--;   // potongan berurutan → hapus sekaligus
    hapusBaris_(s, j + 2, i - j + 1);
    i = j;
  }
  lupa_('media');
}

/* ============================================================
 *  Keamanan: hash kata sandi & sesi
 * ============================================================ */
function toHex_(b) { return b.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join(''); }
function hash_(pw, salt) {
  var h = salt + ':' + pw;
  for (var i = 0; i < 200; i++) h = toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function buatUser_(username, nama, role, pw) {
  var salt = Utilities.getUuid().replace(/-/g, '');
  return { username: username, nama: nama, role: role, salt: salt, hash: hash_(pw, salt), aktif: 'ya', dibuat_pada: sekarang_(), login_terakhir: '' };
}
function validUsername_(u) { return /^[a-z0-9._-]{3,30}$/.test(u); }

function buatSesi_(u) {
  var tok = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('s_' + tok, JSON.stringify({ u: u.username, r: u.role, n: u.nama, g: dbGen_() }), TTL_SESI);
  return tok;
}
function sesi_(tok) {
  if (!tok) throw new Error('SESI_HABIS');
  var v = CacheService.getScriptCache().get('s_' + tok);
  if (!v) throw new Error('SESI_HABIS');
  var s = JSON.parse(v);
  if (s.g !== dbGen_()) throw new Error('SESI_HABIS');   // database diganti → semua sesi lama berakhir
  return s;
}

/* ============================================================
 *  INSTALLER (dipanggil dari wizard)
 * ============================================================ */
function setupRun(p) {
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try { return { ok: true, data: pasang_(p || {}) }; }
    finally { lock.releaseLock(); }
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

function pasang_(p) {
  if (terpasang_()) throw new Error('Aplikasi sudah terpasang. Pemasangan dikunci demi keamanan.');
  var aktif = '', pemilik = '';
  try { aktif = Session.getActiveUser().getEmail(); pemilik = Session.getEffectiveUser().getEmail(); } catch (e) {}
  if (aktif && pemilik && aktif !== pemilik) throw new Error('Pemasangan hanya boleh dilakukan oleh pemilik skrip (' + pemilik + ').');

  var nilai = p.pengaturan || {};
  var nama = String(nilai.nama_aplikasi || '').trim();
  if (!nama) throw new Error('Nama aplikasi wajib diisi.');
  var adm = p.admin || {};
  var uname = String(adm.username || '').trim().toLowerCase();
  if (!validUsername_(uname)) throw new Error('Username admin 3–30 karakter: huruf kecil, angka, titik, strip, atau garis bawah.');
  if (!String(adm.nama || '').trim()) throw new Error('Nama admin wajib diisi.');
  if (String(adm.password || '').length < 8) throw new Error('Kata sandi admin minimal 8 karakter.');
  // validasi semua pengaturan non-gambar lebih dulu
  defSemua_().forEach(function (d) { if (d.t !== 'gambar' && d.k in nilai) validasiNilai_(d, nilai[d.k]); });

  var langkah = [], baru = p.mode !== 'ada', ss;
  if (!baru) {
    try { ss = bukaSs_(p.url); }
    catch (e) { throw new Error('Spreadsheet tidak bisa dibuka. Periksa tautan dan pastikan akun Anda punya akses edit.'); }
    var cek = periksaDb_(ss);
    if (!cek.kosong && cek.akun.length) throw new Error('Spreadsheet itu sudah berisi database aplikasi (ada ' + cek.akun.length + ' akun). Pakai spreadsheet kosong, atau buat spreadsheet baru.');
    langkah.push('Terhubung ke spreadsheet yang sudah ada');
  } else {
    ss = SpreadsheetApp.create(nama + ' — Database');
    langkah.push('Spreadsheet baru dibuat di Google Drive Anda');
  }

  try {
    siapkanDb_(ss, nilai.tema_primer);
    langkah.push(urutanSheet_().length + ' tabel disiapkan: ' + urutanSheet_().join(', '));
    props_().setProperty('SS_ID', ss.getId());
    pakaiSs_(ss);
    tandai_(ss, 'database utama');

    var awal = {};
    defSemua_().forEach(function (d) { if (d.t !== 'gambar') awal[d.k] = d.k in nilai ? nilai[d.k] : d.awal; });
    simpanPengaturan_(awal);
    if (p.logo) simpanPengaturan_({ logo_media: p.logo });
    langkah.push('Pengaturan & tampilan disimpan' + (p.logo ? ' (termasuk logo)' : ''));

    insert_('pengguna', buatUser_(uname, String(adm.nama).trim(), 'admin', String(adm.password)));
    langkah.push('Akun admin "' + uname + '" dibuat');

    if (p.contoh && typeof isiContoh === 'function') { isiContoh(); langkah.push('Data contoh ditambahkan'); }

    props_().setProperty('TERPASANG', '1');
    log_(uname, 'pasang', 'Instalasi v' + APP.versi);
  } catch (e) {
    props_().deleteProperty('SS_ID');
    throw new Error(String(e.message || e) + (baru ? ' (Spreadsheet yang sempat dibuat: ' + ss.getUrl() + ' — boleh dihapus.)' : ''));
  }
  bootReset_();
  return { langkah: langkah, url: ss.getUrl(), username: uname };
}

function bukaSs_(ref) {
  ref = String(ref || '').trim();
  if (!ref) throw new Error('Spreadsheet belum dipilih.');
  var m = ref.match(/\/d\/([a-zA-Z0-9_-]{20,})/);
  return SpreadsheetApp.openById(m ? m[1] : ref);
}

/* ============================================================
 *  API tunggal (dipanggil google.script.run dari UI)
 * ============================================================ */
function api(aksi, token, p) {
  p = p || {};
  try {
    if (aksi === 'login') return { ok: true, data: aksiLogin_(p) };
    var s = sesi_(token);
    migrasi_();
    if (aksi === 'logout') { CacheService.getScriptCache().remove('s_' + token); return { ok: true, data: true }; }
    var h = handler_()[aksi];
    if (!h) throw new Error('Aksi tidak dikenal: ' + aksi);
    if (h.admin && s.r !== 'admin') throw new Error('Hanya admin yang boleh melakukan ini.');
    var data;
    if (h.tulis) {
      var lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try { data = h.fn(p, s, token); } finally { lock.releaseLock(); }
    } else {
      data = h.fn(p, s, token);
    }
    return { ok: true, data: data };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

function handler_() {
  var h = {
    me:               { fn: aksiMe_ },
    media_get:        { fn: function (p) { return mediaAmbil_(p.ids); } },
    data_list:        { fn: aksiDataList_ },
    data_simpan:      { fn: aksiDataSimpan_, tulis: 1 },
    data_hapus:       { fn: aksiDataHapus_, tulis: 1 },
    sandi_ganti:      { fn: aksiSandiGanti_, tulis: 1 },
    profil_simpan:    { fn: aksiProfilSimpan_, tulis: 1 },
    pengguna_list:    { fn: aksiPenggunaList_, admin: 1 },
    pengguna_simpan:  { fn: aksiPenggunaSimpan_, admin: 1, tulis: 1 },
    pengguna_hapus:   { fn: aksiPenggunaHapus_, admin: 1, tulis: 1 },
    pengaturan_get:   { fn: aksiPengaturanGet_, admin: 1 },
    pengaturan_simpan:{ fn: aksiPengaturanSimpan_, admin: 1, tulis: 1 },
    log_list:         { fn: aksiLogList_, admin: 1 },
    db_info:          { fn: aksiDbInfo_, admin: 1 },
    db_backup:        { fn: aksiDbBackup_, admin: 1, tulis: 1 },
    db_daftar:        { fn: aksiDbDaftar_, admin: 1 },
    db_cek:           { fn: aksiDbCek_, admin: 1 },
    db_ganti:         { fn: aksiDbGanti_, admin: 1, tulis: 1 },
    db_baru:          { fn: aksiDbBaru_, admin: 1, tulis: 1 }
  };
  if (typeof HANDLER_DOMAIN !== 'undefined') Object.keys(HANDLER_DOMAIN).forEach(function (k) { h[k] = HANDLER_DOMAIN[k]; });
  return h;
}

/* ---------- Auth ---------- */
function aksiLogin_(p) {
  var uname = String(p.username || '').trim().toLowerCase(), pw = String(p.password || '');
  var cache = CacheService.getScriptCache(), kk = 'gagal_' + uname;
  var g = Number(cache.get(kk) || 0);
  if (g >= 5) throw new Error('Terlalu banyak percobaan gagal. Coba lagi dalam 5 menit.');
  var u = all_('pengguna').filter(function (x) { return x.username === uname; })[0];
  if (!u || String(u.aktif) !== 'ya' || hash_(pw, String(u.salt)) !== String(u.hash)) {
    cache.put(kk, String(g + 1), 300);
    throw new Error('Username atau kata sandi salah.');
  }
  cache.remove(kk);
  try { update_('pengguna', 'username', u.username, { login_terakhir: sekarang_() }); } catch (e) {}
  var r = aksiMe_(null, { u: u.username, n: u.nama, r: u.role });
  r.token = buatSesi_(u);
  return r;
}

/** Profil + konfigurasi yang dibutuhkan UI. */
function aksiMe_(p, s) {
  return {
    user: { username: s.u, nama: s.n, role: s.r }, cfg: cfg_(),
    app: { kode: APP.kode, versi: APP.versi, ikon: APP.ikon, hero: APP.hero },
    modul: MODUL, menu: MENU, menuAkun: (typeof MENU_AKUN !== 'undefined') ? MENU_AKUN : null
  };
}

/** Ubah nama tampilan sendiri (menu akun › Profil saya). */
function aksiProfilSimpan_(p, s, token) {
  var nama = String(p.nama || '').trim();
  if (!nama) throw new Error('Nama wajib diisi.');
  if (nama.length > 60) throw new Error('Nama maksimal 60 karakter.');
  update_('pengguna', 'username', s.u, { nama: nama });
  s.n = nama;
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(s), TTL_SESI);
  log_(s.u, 'ubah_profil', nama);
  return { nama: nama };
}

function aksiSandiGanti_(p, s) {
  var u = all_('pengguna').filter(function (x) { return x.username === s.u; })[0];
  if (!u) throw new Error('Pengguna tidak ditemukan.');
  if (hash_(String(p.lama || ''), String(u.salt)) !== String(u.hash)) throw new Error('Kata sandi lama salah.');
  if (String(p.baru || '').length < 8) throw new Error('Kata sandi baru minimal 8 karakter.');
  var salt = Utilities.getUuid().replace(/-/g, '');
  update_('pengguna', 'username', u.username, { salt: salt, hash: hash_(String(p.baru), salt) });
  log_(s.u, 'ganti_sandi', '');
  return true;
}

/* ============================================================
 *  CRUD generik untuk semua MODUL
 * ============================================================ */
function modul_(k) {
  var m = MODUL[k];
  if (!m) throw new Error('Modul tidak dikenal: ' + k);
  return m;
}
function opsiNilai_(f) { return (f.opsi || []).map(function (x) { return Array.isArray(x) ? x[0] : x; }); }
function labelRef_(k, r) { var m = MODUL[k]; return r ? String(r[m.judul] || r[m.idKolom]) : ''; }

function aksiDataList_(p, s) {
  var m = modul_(p.modul), rows = all_(p.modul), ref = {};
  m.field.forEach(function (f) {
    if (f.t !== 'ref' || ref[f.ref]) return;
    var rm = modul_(f.ref);
    ref[f.ref] = all_(f.ref).map(function (r) { return [r[rm.idKolom], labelRef_(f.ref, r)]; });
  });
  m.field.forEach(function (f) { if (f.t === 'angka' || f.t === 'uang') rows.forEach(function (r) { r[f.k] = r[f.k] === '' ? '' : num_(r[f.k]); }); });
  var hk = (typeof HOOK !== 'undefined' && HOOK[p.modul]) || {};
  if (hk.daftar) rows = hk.daftar(rows, s) || rows;
  return { rows: rows, ref: ref };
}

/** Bersihkan & validasi input formulir berdasarkan definisi field. */
function bersihkan_(key, m, p, lama) {
  var out = {}, semua = null;
  m.field.forEach(function (f) {
    if (f.baca) return;
    if (f.kunci && lama) return;
    var v = p[f.k], s = v === undefined || v === null ? '' : String(v).trim();
    if (s === '' && f.awal !== undefined && !lama) s = String(f.awal);
    var L = f.l || f.k;
    switch (f.t) {
      case 'angka': case 'uang':
        if (s === '') { out[f.k] = ''; break; }
        var n = Number(s.replace(',', '.'));
        if (!isFinite(n)) throw new Error(L + ' harus berupa angka.');
        if (f.min !== undefined && n < f.min) throw new Error(L + ' minimal ' + f.min + '.');
        if (f.max !== undefined && n > f.max) throw new Error(L + ' maksimal ' + f.max + '.');
        out[f.k] = f.t === 'uang' ? Math.round(n) : n; break;
      case 'tanggal':
        if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(L + ' harus tanggal yang valid.');
        out[f.k] = s; break;
      case 'pilihan':
        if (s && opsiNilai_(f).indexOf(s) < 0) throw new Error(L + ': pilihan tidak valid.');
        out[f.k] = s; break;
      case 'ref':
        if (s) {
          var rm = modul_(f.ref);
          if (!all_(f.ref).some(function (r) { return String(r[rm.idKolom]) === s; })) throw new Error(L + ' tidak ditemukan.');
        }
        out[f.k] = s; break;
      case 'email':
        if (s && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) throw new Error('Format ' + L + ' tidak valid.');
        out[f.k] = s; break;
      case 'telepon':
        if (s && !/^[0-9+()\-\s]{6,20}$/.test(s)) throw new Error('Format ' + L + ' tidak valid.');
        out[f.k] = s; break;
      case 'ya_tidak':
        out[f.k] = (v === true || s === 'ya') ? 'ya' : 'tidak'; break;
      case 'gambar':
        out[f.k] = s; break;   // diproses di aksiDataSimpan_
      case 'paragraf':
        out[f.k] = s.slice(0, f.maks || 2000); break;
      default:
        out[f.k] = s.slice(0, f.maks || 200);
    }
    if (f.wajib && (out[f.k] === '' || out[f.k] === undefined)) throw new Error(L + ' wajib diisi.');
    if (f.unik && out[f.k] !== '') {
      semua = semua || all_(key);
      var dup = semua.filter(function (r) { return String(r[f.k]).toLowerCase() === String(out[f.k]).toLowerCase() && (!lama || r[m.idKolom] !== lama[m.idKolom]); })[0];
      if (dup) throw new Error(L + ' "' + out[f.k] + '" sudah dipakai.');
    }
  });
  return out;
}

function aksiDataSimpan_(p, s) {
  var key = p.modul, m = modul_(key), d = p.data || {}, id = d[m.idKolom];
  if (m.tulis === 'admin' && s.r !== 'admin') throw new Error('Hanya admin yang boleh mengubah ' + m.label + '.');
  var hk = (typeof HOOK !== 'undefined' && HOOK[key]) || {};
  var lama = null;
  if (id) {
    lama = all_(key).filter(function (r) { return String(r[m.idKolom]) === String(id); })[0];
    if (!lama) throw new Error(m.tunggal + ' tidak ditemukan.');
  }
  var data = bersihkan_(key, m, d, lama);
  if (hk.sebelumSimpan) hk.sebelumSimpan(data, lama, s);

  // gambar: dataURL → simpan media baru; '' → hapus; id lama → tetap
  var buang = [];
  m.field.forEach(function (f) {
    if (f.t !== 'gambar' || !(f.k in data)) return;
    var v = data[f.k], old = lama ? String(lama[f.k] || '') : '';
    if (v.indexOf('data:') === 0) { data[f.k] = mediaSimpan_(v, key + ':' + f.k); if (old) buang.push(old); }
    else if (v === '') { if (old) buang.push(old); }
    else if (v !== old) data[f.k] = old;   // id asing tidak diterima
  });

  if (lama) {
    data.diubah_pada = sekarang_();
    update_(key, m.idKolom, id, data);
  } else {
    id = nextId_(key, m.idKolom, m.idPrefix, m.idPad || 4).make(1);
    data[m.idKolom] = id;
    data.dibuat_pada = sekarang_();
    data.diubah_pada = '';
    insert_(key, data);
  }
  buang.forEach(mediaHapus_);
  data[m.idKolom] = id;
  if (hk.setelahSimpan) hk.setelahSimpan(data, lama, s);
  log_(s.u, key + (lama ? '_ubah' : '_tambah'), id + ' ' + (data[m.judul] || ''));
  return { id: id };
}

function aksiDataHapus_(p, s) {
  var key = p.modul, m = modul_(key);
  if ((m.hapus || 'semua') === 'admin' && s.r !== 'admin') throw new Error('Hanya admin yang boleh menghapus ' + m.label + '.');
  var row = all_(key).filter(function (r) { return String(r[m.idKolom]) === String(p.id); })[0];
  if (!row) throw new Error(m.tunggal + ' tidak ditemukan.');
  (m.dipakai || []).forEach(function (x) {
    if (all_(x.tabel).some(function (r) { return String(r[x.kolom]) === String(p.id); })) throw new Error(x.pesan || (m.tunggal + ' masih dipakai di ' + x.tabel + '.'));
  });
  var hk = (typeof HOOK !== 'undefined' && HOOK[key]) || {};
  if (hk.sebelumHapus) hk.sebelumHapus(row, s);
  remove_(key, m.idKolom, p.id);
  m.field.forEach(function (f) { if (f.t === 'gambar' && row[f.k]) mediaHapus_(row[f.k]); });
  log_(s.u, key + '_hapus', p.id + ' ' + (row[m.judul] || ''));
  return true;
}

/* ============================================================
 *  Pengguna (admin)
 * ============================================================ */
function aksiPenggunaList_(p, s) {
  return all_('pengguna').map(function (u) {
    return { username: u.username, nama: u.nama, role: u.role, aktif: u.aktif, dibuat_pada: u.dibuat_pada, login_terakhir: u.login_terakhir };
  });
}

function aksiPenggunaSimpan_(p, s) {
  var uname = String(p.username || '').trim().toLowerCase();
  if (!validUsername_(uname)) throw new Error('Username 3–30 karakter: huruf kecil, angka, titik, strip, atau garis bawah.');
  var nama = String(p.nama || '').trim();
  if (!nama) throw new Error('Nama wajib diisi.');
  var role = p.role === 'admin' ? 'admin' : 'petugas';
  var aktif = p.aktif === 'tidak' ? 'tidak' : 'ya';
  var ex = all_('pengguna').filter(function (x) { return x.username === uname; })[0];
  if (p.baru) {
    if (ex) throw new Error('Username "' + uname + '" sudah dipakai.');
    if (String(p.password || '').length < 8) throw new Error('Kata sandi minimal 8 karakter.');
    var u = buatUser_(uname, nama, role, String(p.password));
    u.aktif = aktif;
    insert_('pengguna', u);
    log_(s.u, 'pengguna_tambah', uname);
    return true;
  }
  if (!ex) throw new Error('Pengguna tidak ditemukan.');
  if (uname === s.u && (role !== 'admin' || aktif === 'tidak')) throw new Error('Anda tidak bisa menurunkan peran atau menonaktifkan akun sendiri.');
  var patch = { nama: nama, role: role, aktif: aktif };
  if (p.password) {
    if (String(p.password).length < 8) throw new Error('Kata sandi minimal 8 karakter.');
    patch.salt = Utilities.getUuid().replace(/-/g, '');
    patch.hash = hash_(String(p.password), patch.salt);
  }
  update_('pengguna', 'username', uname, patch);
  log_(s.u, 'pengguna_ubah', uname);
  return true;
}

function aksiPenggunaHapus_(p, s) {
  var uname = String(p.username || '').toLowerCase();
  if (uname === s.u) throw new Error('Anda tidak bisa menghapus akun sendiri.');
  if (!remove_('pengguna', 'username', uname)) throw new Error('Pengguna tidak ditemukan.');
  log_(s.u, 'pengguna_hapus', uname);
  return true;
}

/* ============================================================
 *  Pengaturan & log (admin)
 * ============================================================ */
function aksiPengaturanGet_(p, s) {
  var raw = cfgRaw_(), ids = [raw.logo_media, raw.hero_media].filter(Boolean);
  return { nilai: raw, defInti: defInti_(), defApp: PENGATURAN_APP, media: mediaAmbil_(ids), url_spreadsheet: ss_().getUrl(), versi: APP.versi };
}

function aksiPengaturanSimpan_(p, s) {
  var lama = cfgRaw_();
  var lamaJadwal = lama.backup_otomatis;
  simpanPengaturan_(p.nilai || {});
  var baru = cfgRaw_();
  if (baru.backup_otomatis !== lamaJadwal) aturJadwalBackup_(baru.backup_otomatis);
  log_(s.u, 'pengaturan', Object.keys(p.nilai || {}).join(', '));
  var b = boot();
  return { cfg: cfg_(), brand: { nama: b.nama, tagline: b.tagline, tema: b.tema, logo: b.logo } };
}

function aksiLogList_(p, s) {
  return all_('log').slice(-300).reverse();
}

/* ============================================================
 *  BACKUP & GANTI DATABASE (admin)
 * ============================================================ */
function folderBackup_() {
  var id = props_().getProperty('BACKUP_FOLDER');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var nama = cfgRaw_().nama_aplikasi + ' — Backup';
  var it = DriveApp.getFoldersByName(nama);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(nama);
  props_().setProperty('BACKUP_FOLDER', folder.getId());
  return folder;
}

function infoFile_(f, aktifId) {
  var desk = '';
  try { desk = f.getDescription() || ''; } catch (e) {}
  return {
    id: f.getId(), nama: f.getName(), url: f.getUrl(),
    diubah: Utilities.formatDate(f.getLastUpdated(), TZ, 'yyyy-MM-dd HH:mm'),
    aktif: f.getId() === aktifId,
    jenis: f.getId() === aktifId ? 'aktif' : (/backup/i.test(desk) ? (/otomatis/i.test(desk) ? 'backup otomatis' : 'backup') : (desk.indexOf(tag_()) > -1 ? 'database' : 'lainnya'))
  };
}

function buatBackup_(ket, user) {
  var ss = ss_(), folder = folderBackup_();
  var nama = cfgRaw_().nama_aplikasi + ' — Backup ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH.mm') + (ket ? ' (' + ket + ')' : '');
  SpreadsheetApp.flush();
  var copy = DriveApp.getFileById(ss.getId()).makeCopy(nama, folder);
  try { copy.setDescription(tag_() + ' · backup' + (ket ? ' ' + ket : '') + ' dari ' + ss.getId() + ' · ' + sekarang_()); } catch (e) {}
  props_().setProperty('BACKUP_TERAKHIR', sekarang_());
  log_(user || 'sistem', 'backup', copy.getId() + ' ' + nama);
  return copy;
}

function aksiDbInfo_(p, s) {
  var ss = ss_(), f = DriveApp.getFileById(ss.getId()), folderUrl = '';
  try { folderUrl = folderBackup_().getUrl(); } catch (e) {}
  var raw = cfgRaw_();
  return {
    aktif: infoFile_(f, ss.getId()), folder: folderUrl,
    terakhir: props_().getProperty('BACKUP_TERAKHIR') || '',
    otomatis: raw.backup_otomatis, simpan: raw.backup_simpan, tabel: urutanSheet_()
  };
}

function aksiDbBackup_(p, s) {
  var c = buatBackup_(String(p.catatan || '').trim().slice(0, 40), s.u);
  return { id: c.getId(), nama: c.getName(), url: c.getUrl() };
}

/** Daftar spreadsheet di Drive: database aplikasi ini + backup + (opsional) hasil pencarian nama. */
function aksiDbDaftar_(p, s) {
  var aktifId = props_().getProperty('SS_ID'), hasil = {}, n = 0;
  function tambah(it, maks) {
    while (it.hasNext() && n < 200 && maks-- > 0) {
      var f = it.next();
      if (hasil[f.getId()]) continue;
      try { if (f.isTrashed()) continue; } catch (e) {}
      hasil[f.getId()] = infoFile_(f, aktifId); n++;
    }
  }
  // sintaks query Drive: nilai teks diapit kutip tunggal; kutip & backslash pada kata kunci dibuang
  var q = String(p.q || '').replace(/['"\\]/g, ' ').trim().slice(0, 60);
  var dasar = "mimeType = '" + MIME_SHEET + "' and trashed = false";
  if (q) {
    tambah(DriveApp.searchFiles(dasar + " and title contains '" + q + "'"), 50);
  } else {
    try { tambah(oneIt_(DriveApp.getFileById(aktifId)), 1); } catch (e) {}
    try { tambah(folderBackup_().getFilesByType(MIME_SHEET), 100); } catch (e) {}
    try { tambah(DriveApp.searchFiles(dasar + " and fullText contains '" + tag_() + "'"), 100); } catch (e) {}
  }
  return Object.keys(hasil).map(function (k) { return hasil[k]; })
    .sort(function (a, b) { return a.aktif ? -1 : b.aktif ? 1 : (a.diubah < b.diubah ? 1 : -1); });
}
function oneIt_(f) { var d = f ? [f] : []; return { hasNext: function () { return d.length > 0; }, next: function () { return d.shift(); } }; }

function aksiDbCek_(p, s) {
  var ss;
  try { ss = bukaSs_(p.id || p.url); } catch (e) { throw new Error('Spreadsheet tidak bisa dibuka. Pastikan tautan benar dan akun pemilik aplikasi punya akses edit.'); }
  var r = periksaDb_(ss);
  r.id = ss.getId(); r.nama = ss.getName(); r.url = ss.getUrl();
  r.aktif = ss.getId() === props_().getProperty('SS_ID');
  r.punyaSaya = r.akun.indexOf(s.u) > -1;
  delete r.akun;
  return r;
}

/**
 * Pindah ke spreadsheet lain (mis. memulihkan dari backup).
 * p: { id|url, perbaiki (tambah sheet/kolom yang kurang), bawaAkun (salin akun saya bila belum ada) }
 */
function aksiDbGanti_(p, s) {
  var ss;
  try { ss = bukaSs_(p.id || p.url); } catch (e) { throw new Error('Spreadsheet tidak bisa dibuka. Pastikan akun pemilik aplikasi punya akses edit.'); }
  if (ss.getId() === props_().getProperty('SS_ID')) throw new Error('Spreadsheet itu sudah menjadi database aktif.');
  var r = periksaDb_(ss);
  if (r.kosong) throw new Error('Spreadsheet itu belum berisi database aplikasi. Gunakan "Buat database baru" atau pilih file lain.');
  if (!r.cocok && !p.perbaiki) throw new Error('Struktur belum lengkap (kurang: ' + r.sheetKurang.concat(r.kolomKurang).slice(0, 6).join(', ') + '). Centang "Lengkapi struktur" untuk menambahkannya otomatis.');
  var punya = r.akun.indexOf(s.u) > -1;
  if (!punya && !p.bawaAkun) throw new Error('Akun "' + s.u + '" tidak ada di spreadsheet itu. Centang "Salin akun saya" agar Anda tetap bisa masuk.');

  var saya = all_('pengguna').filter(function (x) { return x.username === s.u; })[0];
  var sebelum = ss_().getId(), warna = cfgRaw_().tema_primer;
  if (!r.cocok) siapkanDb_(ss, warna);
  pakaiSs_(ss);
  var akunSaya = all_('pengguna').filter(function (x) { return x.username === s.u; })[0];
  if (!akunSaya) {
    insert_('pengguna', saya);
  } else if (akunSaya.role !== 'admin' || akunSaya.aktif !== 'ya') {
    update_('pengguna', 'username', s.u, { role: 'admin', aktif: 'ya' });
  }
  props_().setProperty('SS_ID', ss.getId());
  props_().setProperty('DB_GEN', String(Number(dbGen_()) + 1));
  tandai_(ss, 'database utama');
  log_(s.u, 'ganti_database', 'dari ' + sebelum + ' ke ' + ss.getId());
  bootReset_();
  var u = all_('pengguna').filter(function (x) { return x.username === s.u; })[0];
  var me = aksiMe_(null, { u: u.username, n: u.nama, r: u.role });
  me.token = buatSesi_(u);
  me.brand = boot();
  return me;
}

/** Buat database kosong baru (mis. tutup buku tahunan). Akun & pengaturan tampilan ikut disalin. */
function aksiDbBaru_(p, s) {
  var raw = cfgRaw_(), akun = all_('pengguna'), media = mediaAmbil_([raw.logo_media, raw.hero_media].filter(Boolean));
  var nama = String(p.nama || '').trim() || (raw.nama_aplikasi + ' — Database ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  var sebelum = ss_().getId();
  var ss = SpreadsheetApp.create(nama.slice(0, 100));
  siapkanDb_(ss, raw.tema_primer);
  pakaiSs_(ss);
  var salin = {};
  defSemua_().forEach(function (d) { if (d.t !== 'gambar') salin[d.k] = raw[d.k]; });
  simpanPengaturan_(salin);
  var g = {};
  if (raw.logo_media && media[raw.logo_media]) g.logo_media = media[raw.logo_media];
  if (raw.hero_media && media[raw.hero_media]) g.hero_media = media[raw.hero_media];
  if (g.logo_media || g.hero_media) simpanPengaturan_(g);
  insertMany_('pengguna', akun);
  props_().setProperty('SS_ID', ss.getId());
  props_().setProperty('DB_GEN', String(Number(dbGen_()) + 1));
  tandai_(ss, 'database utama');
  log_(s.u, 'database_baru', 'sebelumnya ' + sebelum);
  bootReset_();
  var u = akun.filter(function (x) { return x.username === s.u; })[0];
  var me = aksiMe_(null, { u: u.username, n: u.nama, r: u.role });
  me.token = buatSesi_(u);
  me.brand = boot();
  me.url = ss.getUrl();
  return me;
}

/* ---------- Backup terjadwal (trigger waktu) ---------- */
function aturJadwalBackup_(mode) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'backupTerjadwal') ScriptApp.deleteTrigger(t); });
  if (mode === 'harian') ScriptApp.newTrigger('backupTerjadwal').timeBased().everyDays(1).atHour(1).create();
  if (mode === 'mingguan') ScriptApp.newTrigger('backupTerjadwal').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(1).create();
}

/** Dipanggil oleh trigger. Membuat backup lalu membuang backup otomatis yang lebih lama dari batas. */
function backupTerjadwal() {
  if (!terpasang_()) return;
  buatBackup_('otomatis', 'sistem');
  var simpan = Math.max(1, num_(cfgRaw_().backup_simpan) || 7), daftar = [];
  var it = folderBackup_().getFilesByType(MIME_SHEET);
  while (it.hasNext()) {
    var f = it.next(), d = '';
    try { d = f.getDescription() || ''; } catch (e) {}
    if (/backup otomatis/i.test(d)) daftar.push(f);
  }
  daftar.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); })
    .slice(simpan).forEach(function (f) { f.setTrashed(true); });
}

/* ---------- Darurat (dijalankan manual dari editor Apps Script) ---------- */
/**
 * Bila spreadsheet database terhapus/rusak sehingga tidak bisa login:
 * 1) tempel URL spreadsheet backup di DARURAT_URL di bawah, 2) pilih fungsi ini di editor, klik Jalankan,
 * 3) kosongkan lagi DARURAT_URL. Semua sesi lama otomatis berakhir.
 */
var DARURAT_URL = '';
function daruratGantiDatabase() {
  if (!DARURAT_URL) throw new Error('Isi DARURAT_URL dengan URL spreadsheet backup terlebih dahulu.');
  var ss = bukaSs_(DARURAT_URL), r = periksaDb_(ss);
  if (r.kosong) throw new Error('Spreadsheet itu bukan database aplikasi ini.');
  if (!r.admin) throw new Error('Tidak ada akun admin aktif di spreadsheet itu.');
  siapkanDb_(ss);
  props_().setProperty('SS_ID', ss.getId());
  props_().setProperty('TERPASANG', '1');
  props_().setProperty('DB_GEN', String(Number(dbGen_()) + 1));
  bootReset_();
  Logger.log('Database aktif sekarang: ' + ss.getUrl());
}
