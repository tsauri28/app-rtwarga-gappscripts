#!/usr/bin/env node
/**
 * potret_surat.js — screenshot khusus pratinjau SURAT PENGANTAR (modal) di desktop & HP.
 *   node potret_surat.js <folder-aplikasi> <folder-output>
 * Menjalankan wizard + login lewat e2e, membuka halaman Surat, mengirim formulir,
 * lalu memotret modal pratinjau surat. Butuh Chrome/Edge & Node 22+.
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || 'potret');
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const port = arg('--port', '8811'), dport = String(Number(port) + 1000);
const kandidat = [process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
const browser = kandidat.find(p => fs.existsSync(p));
if (!browser) { console.log('Chrome/Edge tidak ditemukan.'); process.exit(0); }
if (typeof WebSocket === 'undefined') { console.log('Butuh Node 22+ (WebSocket bawaan).'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });

const tidur = ms => new Promise(r => setTimeout(r, ms));
const SCRIPTS = 'D:/vibe/_skill_extract/gas-sheets-app/scripts';

async function utama() {
  const srv = spawn(process.execPath, [path.join(SCRIPTS, 'server_dev.js'), dir, '--port', port, '--reset'], { stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', d => process.stdout.write('[srv] ' + d));
  srv.stderr.on('data', d => process.stdout.write('[srv!] ' + d));
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'potret2_'));
  const chr = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
    '--remote-debugging-port=' + dport, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
  const selesai = () => { try { chr.kill(); } catch (e) {} try { srv.kill(); } catch (e) {} };
  process.on('exit', selesai);
  try {
    let ws = null;
    for (let i = 0; i < 60 && !ws; i++) {
      await tidur(250);
      try { const l = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json(); const p = l.find(t => t.type === 'page'); if (p) ws = p.webSocketDebuggerUrl; } catch (e) {}
    }
    if (!ws) throw new Error('Tidak bisa terhubung ke DevTools browser.');
    const cdp = await sambung(ws);
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const base = `http://localhost:${port}/?uji=1`;
    const VP = {
      desktop: { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false },
      hp: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
    };

    // 1) wizard + login + data contoh
    await buka(cdp, VP.desktop, base, `!!document.getElementById('hasil-uji')`, 180000);
    console.log('  · wizard & login selesai');

    for (const [jenis, nama] of [['desktop', 'desktop_surat_pratinjau'], ['hp', 'hp_surat_pratinjau']]) {
      await buka(cdp, VP[jenis], base + '&demo=surat', `!document.querySelector('#view > .boot') && !!document.querySelector('#wg')`, 60000);
      await nilai(cdp, `(function(){
        var s = document.querySelector('#wg'); if (!s || s.options.length < 2) return false;
        s.value = s.options[1].value;
        document.querySelector('#kp').value = 'Pembukaan rekening bank';
        document.querySelector('#tj').value = 'Bank BRI Cabang Cileungsi';
        document.querySelector('#f').requestSubmit();
        return true;
      })()`);
      await tunggu(cdp, `!!document.querySelector('.surat')`, 30000);
      const lebar = await nilai(cdp, 'document.documentElement.scrollWidth');
      const shot = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(out, nama + '.png'), Buffer.from(shot.data, 'base64'));
      console.log(`  ✓ ${nama}.png${lebar > VP[jenis].width + 1 ? `  ⚠ halaman melebar ${lebar}px` : ''}`);
    }
    console.log('\nScreenshot tersimpan di ' + out);
  } finally { selesai(); }
}

async function buka(cdp, vp, url, syarat, ms) {
  await cdp('Emulation.setDeviceMetricsOverride', vp);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: !!vp.mobile });
  const nav = await cdp('Page.navigate', { url });
  if (nav && nav.errorText) throw new Error('navigate gagal: ' + nav.errorText);
  const t = Date.now();
  let cetak = 0;
  while (Date.now() - t < ms) {
    await tidur(200);
    try { if (await nilai(cdp, syarat)) return; } catch (e) {}
    if (Date.now() - cetak > 15000) {
      cetak = Date.now();
      const st = await nilai(cdp, `JSON.stringify({h: location.href, rs: document.readyState, t: (document.body && document.body.innerText || '').slice(0, 80)})`).catch(() => '?');
      console.log('    … menunggu ' + Math.round((Date.now() - t) / 1000) + 's: ' + st);
    }
  }
  const info = await nilai(cdp, `(document.getElementById('hasil-uji') || {}).textContent || (document.body && document.body.innerText || '').slice(0, 300)`).catch(() => '');
  throw new Error('waktu habis menunggu: ' + url + (info ? '\n      ' + String(info).replace(/\s+/g, ' ').slice(0, 400) : ''));
}
async function tunggu(cdp, syarat, ms) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try { if (await nilai(cdp, syarat)) return; } catch (e) {}
    await tidur(200);
  }
  throw new Error('timeout menunggu: ' + syarat);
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
