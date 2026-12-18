#!/usr/bin/env node
/**
 * potret.js: screenshot setiap halaman di layar desktop DAN HP (emulasi perangkat sungguhan via DevTools),
 * untuk memeriksa tampilan & kerapian mobile sebelum aplikasi diserahkan.
 *
 *   node potret.js <folder-aplikasi> <folder-output> [--port 8796] [--hanya hp|desktop]
 *
 * Hasil: <out>/desktop_<menu>.png, <out>/hp_<menu>.png, ditambah hp_laci.png (menu hamburger terbuka),
 * hp_akun.png (menu akun), hp_tambah_<modul>.png (form tambah), desktop_gelap.png, dan desktop_sampul.png.
 * Butuh Chrome/Edge & Node 22+ (WebSocket bawaan). Server dev dijalankan otomatis dengan data baru (--reset).
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || 'potret');
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const port = arg('--port', '8796'), dport = String(Number(port) + 1000), hanya = arg('--hanya', '');
const kandidat = [process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
const browser = kandidat.find(p => fs.existsSync(p));
if (!browser) { console.log('Chrome/Edge tidak ditemukan (set env BROWSER=path).'); process.exit(0); }
if (typeof WebSocket === 'undefined') { console.log('Butuh Node 22+ (WebSocket bawaan).'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });

const tidur = ms => new Promise(r => setTimeout(r, ms));
const C = require('D:/vibe/_skill_extract/gas-sheets-app/scripts/gasmock.js').muat(dir).ctx || {};
const menu = (C.MENU || []).map(m => m[0]);
const akunHal = (C.MENU_AKUN || []).map(m => m[0]).filter(k => ['pengguna', 'pengaturan'].includes(k) || (C.MODUL || {})[k]);
const modul = Object.keys(C.MODUL || {});

const VP = {
  desktop: { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false },
  hp: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
};

async function utama() {
  const srv = spawn(process.execPath, ['D:/vibe/_skill_extract/gas-sheets-app/scripts/server_dev.js', dir, '--port', port, '--reset'], { stdio: 'ignore' });
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'potret_'));
  const chr = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--remote-debugging-port=' + dport, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
  const selesai = () => { try { chr.kill(); } catch (e) {} try { srv.kill(); } catch (e) {} };
  process.on('exit', selesai);
  try {
    let ws = null;
    for (let i = 0; i < 60 && !ws; i++) {
      await tidur(250);
      try { const l = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json(); const p = l.find(t => t.type === 'page'); if (p) ws = p.webSocketDebuggerUrl; } catch (e) {}
    }
    if (!ws) throw new Error('Tidak bisa terhubung ke DevTools browser.');
    console.log('  · terhubung ke browser, menjalankan wizard + data contoh…');
    const cdp = await sambung(ws);
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const base = `http://localhost:${port}/?uji=1`;

    // 1) jalankan e2e penuh sekali → wizard + data contoh siap
    await buka(cdp, VP.desktop, base, `!!document.getElementById('hasil-uji')`, 180000);

    const daftar = [['desktop','desktop_iuran','demo=kas&tab=iuran'],['hp','hp_iuran','demo=kas&tab=iuran'],['desktop','desktop_pengumuman','demo=pengumuman'],['hp','hp_pengumuman','demo=pengumuman']];
    for (const jenis of ['desktop', 'hp']) {
      if (hanya && hanya !== jenis) continue;
      menu.concat(akunHal).forEach(m => daftar.push([jenis, `${jenis}_${m}`, `demo=${m}`]));
    }
    if (hanya !== 'desktop') {
      daftar.push(['hp', 'hp_laci', `demo=${menu[0]}&laci=1`], ['hp', 'hp_akun', `demo=${menu[0]}&akun=1`]);
      modul.filter(m => menu.includes(m)).forEach(m => daftar.push(['hp', 'hp_tambah_' + m, `demo=${m}&tambah=1`]));
    }
    if (hanya !== 'hp') daftar.push(['desktop', 'desktop_gelap', `demo=${menu[0]}&tema=laut&gelap=1&akun=1`], ['desktop', 'desktop_sampul', `demo=${menu[0]}&sampul=1`]);

    for (const [jenis, nama, q] of daftar) {
      try {
        await buka(cdp, VP[jenis], `${base}&${q}`, `document.body.dataset.demoSiap === '1'`, 60000);
        const lebar = await nilai(cdp, 'document.documentElement.scrollWidth');
        const shot = await cdp('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(out, nama + '.png'), Buffer.from(shot.data, 'base64'));
        console.log(`  ✓ ${nama}.png${lebar > VP[jenis].width + 1 ? `  ⚠ halaman melebar ${lebar}px > ${VP[jenis].width}px (ada elemen yang meluber)` : ''}`);
      } catch (e) { console.log(`  ✗ ${nama}: ${e.message}`); }
    }
    console.log('\nScreenshot tersimpan di ' + out);
  } finally { selesai(); }
}

async function buka(cdp, vp, url, syarat, ms) {
  await cdp('Emulation.setDeviceMetricsOverride', vp);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: !!vp.mobile });
  await cdp('Page.navigate', { url });
  const t = Date.now();
  while (Date.now() - t < ms) {
    await tidur(200);
    try { if (await nilai(cdp, syarat)) return; } catch (e) {}
  }
  const info = await nilai(cdp, `(document.getElementById('hasil-uji') || {}).textContent || document.body.innerText.slice(0, 160)`).catch(() => '');
  throw new Error('waktu habis menunggu halaman: ' + url + (info ? '\n      ' + String(info).replace(/\s+/g, ' ') : ''));
}
async function nilai(cdp, expr) {
  const r = await cdp('Runtime.evaluate', { expression: `(() => { try { return (${expr}); } catch (e) { return false; } })()`, returnByValue: true });
  return r.result && r.result.value;
}
function sambung(url) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    let id = 0; const tunggu = {};
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && tunggu[m.id]) { const [ok, no] = tunggu[m.id]; delete tunggu[m.id]; m.error ? no(new Error(m.error.message)) : ok(m.result); } };
    ws.onerror = () => rej(new Error('WebSocket DevTools gagal'));
    ws.onopen = () => res((method, params) => new Promise((ok, no) => { const i = ++id; tunggu[i] = [ok, no]; ws.send(JSON.stringify({ id: i, method, params: params || {} })); }));
  });
}

utama().then(() => process.exit(0)).catch(e => { console.error('Gagal: ' + e.message); process.exit(1); });
