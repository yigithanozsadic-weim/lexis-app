// Taşınabilir (portable) .exe için GitHub Releases tabanlı güncelleyici.
//
// electron-updater taşınabilir hedefi desteklemediği için güncelleme burada yapılır:
//   1. Açılışta (paketlenmiş taşınabilir sürümde) GitHub'daki son yayını kontrol eder.
//   2. Daha yeni sürüm varsa arayüze "available" durumu gönderir; hata/çevrimdışı durumda sessiz kalır.
//   3. Kullanıcı onaylayınca .exe'yi taşınabilir dosyanın yanına indirir, boyut + SHA-256 + PE başlığı doğrular.
//   4. update-helper.ps1'i başlatıp uygulamayı kapatır; yardımcı dosyayı değiştirir, yeni sürümü açar,
//      onay gelmezse yedeği geri yükler.
//   5. Yeni sürüm açıldığında onay dosyasını yazar; geri alma olduysa kullanıcıya bilgi verir.
// Kullanıcı verileri (%APPDATA%\Lexis App) bu süreçte hiç değiştirilmez; yalnızca update-*.json/log yazılır.
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const GITHUB_API = 'https://api.github.com';
const ALLOWED_DOWNLOAD_HOSTS = ['github.com'];
const USER_AGENT = 'Lexis-App-Updater';

// ---------- Sürüm karşılaştırma ----------
function parseVersion(input) {
  const m = String(input || '').trim().replace(/^v/i, '').match(/^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!m) return null;
  return { nums: m[1].split('.').map(Number), pre: m[2] || null };
}

// a > b ise 1, eşitse 0, küçükse -1. 1.0.10 > 1.0.2; 1.1.0 > 1.1.0-beta.
function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return 0;
  const len = Math.max(va.nums.length, vb.nums.length);
  for (let i = 0; i < len; i++) {
    const x = va.nums[i] || 0;
    const y = vb.nums[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  if (va.pre === vb.pre) return 0;
  if (!va.pre) return 1;
  if (!vb.pre) return -1;
  const pa = va.pre.split('.');
  const pb = vb.pre.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const na = /^\d+$/.test(pa[i]);
    const nb = /^\d+$/.test(pb[i]);
    if (na && nb && Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) > Number(pb[i]) ? 1 : -1;
    if (na !== nb) return na ? -1 : 1;
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

// ---------- Yardımcılar ----------
async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await net.fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function canWriteDir(dir) {
  const probe = path.join(dir, `.lexis-write-test-${process.pid}`);
  try {
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch (err) {
    return false;
  }
}

function unlinkQuiet(p) {
  try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch (err) { /* yok say */ }
}

// Test için yerel sahte GitHub API'si: yalnızca 127.0.0.1 adreslerine izin verilir.
function testOverride(name) {
  const v = process.env[name];
  return v && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : null;
}

// Yardımcı betiği uygulama kapandıktan sonra da yaşayacak şekilde başlatır.
// - Node, normal alt süreçleri ebeveynle birlikte kapanan bir iş nesnesine koyar.
// - `detached` seçeneği ise süreci konsolsuz başlatır; PowerShell konsolsuz hemen kapanır.
// Bu yüzden PowerShell `cmd /c start` ile kendi (gizli) penceresinde başlatılır. Dosya yolları
// komut satırında özel karakter sorunu çıkarmasın diye -EncodedCommand (UTF-16LE base64) kullanılır.
function launchHelper(helperPath, jobFile) {
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const encoded = Buffer.from(`& ${q(helperPath)} ${q(jobFile)}`, 'utf16le').toString('base64');
  const args = ['/d', '/c', 'start', '""', '/min', 'powershell.exe', '-NoProfile', '-NonInteractive',
    '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded];
  const child = spawn(process.env.ComSpec || 'cmd.exe', args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true
  });
  child.unref();
}

function createUpdater({ config, userDataDir, log = console }) {
  const cfg = { checkDelayMs: 2500, timeoutMs: 10000, confirmTimeoutSec: 120, ...config };
  const apiBase = testOverride('LEXIS_UPDATE_API') || GITHUB_API;
  const isTest = apiBase !== GITHUB_API;
  const confirmTimeoutSec = isTest && Number(process.env.LEXIS_UPDATE_CONFIRM_TIMEOUT) > 0
    ? Number(process.env.LEXIS_UPDATE_CONFIRM_TIMEOUT)
    : cfg.confirmTimeoutSec;

  const updatesDir = path.join(userDataDir, 'updates');
  const stateFile = path.join(userDataDir, 'update-state.json');
  const confirmFile = path.join(updatesDir, 'update-confirm.flag');
  const logFile = path.join(updatesDir, 'update.log');
  const target = process.env.PORTABLE_EXECUTABLE_FILE || null;
  const supported = cfg.enabled !== false && app.isPackaged && !!target && process.platform === 'win32';

  let state = { phase: 'idle', current: app.getVersion() };
  let release = null; // { version, url, size, sha256, fileName }
  let notice = null;
  let pendingConfirmToken = null;
  const listeners = new Set();

  const emit = () => listeners.forEach((fn) => { try { fn({ ...state }); } catch (e) { /* yok say */ } });
  const setState = (patch) => { state = { ...state, ...patch }; emit(); };

  function readState() {
    try { return JSON.parse(fs.readFileSync(stateFile, 'utf8').replace(/^﻿/, '')); } catch (e) { return null; }
  }
  function clearState() { unlinkQuiet(stateFile); }

  // Açılışta: önceki güncelleme denemesinin sonucunu işle.
  function handleStartup() {
    const st = readState();
    if (!st || !st.pending) return;
    const current = app.getVersion();
    if (st.result === 'rolled_back') {
      notice = {
        type: 'error',
        message: `Lexis App ${st.pending.to} sürümüne güncellenemedi. Önceki sürüm (${st.pending.from}) geri yüklendi; çalışmaların ve lisansın korunuyor.`
      };
      if (st.pending.newFile) unlinkQuiet(st.pending.newFile);
      clearState();
    } else if (current === st.pending.to) {
      pendingConfirmToken = st.pending.token;
      notice = { type: 'success', message: `Lexis App ${current} sürümüne güncellendi.` };
      clearState();
    } else if (Date.now() - new Date(st.pending.startedAt).getTime() > 30 * 60 * 1000) {
      clearState(); // yarım kalmış eski deneme
    }
  }

  // Yeni sürüm arayüzünü yükleyince çağrılır: yardımcı betiğe "sorunsuz açıldım" der.
  function confirmStartup() {
    if (!pendingConfirmToken) return;
    try {
      fs.mkdirSync(updatesDir, { recursive: true });
      fs.writeFileSync(confirmFile, pendingConfirmToken, 'utf8');
    } catch (err) {
      log.error('[güncelleme] onay yazılamadı:', err.message);
    }
    pendingConfirmToken = null;
  }

  function allowedUrl(u) {
    try {
      const url = new URL(u);
      if (isTest) return url.protocol === 'http:' && url.hostname === '127.0.0.1';
      return url.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.includes(url.hostname);
    } catch (e) {
      return false;
    }
  }

  async function check() {
    if (!supported || state.phase !== 'idle') return;
    try {
      const headers = { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' };
      const res = await fetchWithTimeout(`${apiBase}/repos/${cfg.owner}/${cfg.repo}/releases/latest`, { headers, cache: 'no-store' }, cfg.timeoutMs);
      if (!res.ok) return;
      const rel = await res.json();
      if (!rel || rel.draft || rel.prerelease || !rel.tag_name) return;
      const latest = String(rel.tag_name).replace(/^v/i, '');
      if (!parseVersion(latest) || compareVersions(latest, app.getVersion()) <= 0) return;

      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      let meta = null;
      const metaAsset = assets.find((a) => a.name === cfg.metadataAsset);
      if (metaAsset && allowedUrl(metaAsset.browser_download_url)) {
        try {
          const mr = await fetchWithTimeout(metaAsset.browser_download_url, { headers: { 'User-Agent': USER_AGENT }, cache: 'no-store' }, cfg.timeoutMs);
          if (mr.ok) meta = await mr.json();
        } catch (e) { meta = null; }
        if (meta && compareVersions(meta.version, latest) !== 0) meta = null;
      }
      const pattern = new RegExp(cfg.assetPattern, 'i');
      const exeAsset = meta ? assets.find((a) => a.name === meta.file) : assets.find((a) => pattern.test(a.name));
      if (!exeAsset || !allowedUrl(exeAsset.browser_download_url)) return;

      const size = meta ? meta.size : exeAsset.size;
      if (!Number.isFinite(size) || size < 1024 * 1024 || (exeAsset.size && exeAsset.size !== size)) return;
      let sha256 = meta && /^[0-9a-f]{64}$/i.test(meta.sha256) ? meta.sha256.toLowerCase() : null;
      if (!sha256 && typeof exeAsset.digest === 'string' && exeAsset.digest.startsWith('sha256:')) sha256 = exeAsset.digest.slice(7).toLowerCase();

      release = { version: latest, url: exeAsset.browser_download_url, size, sha256, fileName: exeAsset.name };
      setState({ phase: 'available', latest });
    } catch (err) {
      // çevrimdışı / GitHub'a ulaşılamıyor: sessizce devam
    }
  }

  async function download(dest) {
    const res = await net.fetch(release.url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream' }, cache: 'no-store' });
    if (!res.ok || !res.body) throw new Error(`indirme yanıtı ${res.status}`);
    const lengthHeader = Number(res.headers.get('content-length'));
    if (lengthHeader && lengthHeader !== release.size) throw new Error('beklenmeyen dosya boyutu');

    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(dest, 'w');
    let received = 0;
    let lastPercent = -1;
    let header = null;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        if (!header) header = chunk.subarray(0, 2);
        received += chunk.length;
        if (received > release.size) throw new Error('dosya beklenenden büyük');
        hash.update(chunk);
        fs.writeSync(fd, chunk);
        const percent = Math.floor((received / release.size) * 100);
        if (percent !== lastPercent && (percent - lastPercent >= 2 || percent === 100)) {
          lastPercent = percent;
          setState({ phase: 'downloading', percent });
        }
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (received !== release.size || fs.statSync(dest).size !== release.size) throw new Error('dosya boyutu doğrulanamadı');
    if (!header || header.toString('latin1') !== 'MZ') throw new Error('geçerli bir Windows uygulaması değil');
    if (release.sha256 && hash.digest('hex') !== release.sha256) throw new Error('SHA-256 özeti uyuşmuyor');
  }

  async function install() {
    if (!supported || !release || state.phase !== 'available') return { ok: false };
    const dir = path.dirname(target);
    if (!canWriteDir(dir)) {
      setState({ phase: 'available', error: 'Uygulamanın bulunduğu klasöre yazılamıyor. Lexis App\'i Masaüstü veya Belgeler gibi bir klasöre taşıyıp tekrar deneyin.' });
      return { ok: false };
    }
    const newFile = `${target}.update`;
    const backup = `${target}.bak`;
    unlinkQuiet(newFile);
    setState({ phase: 'downloading', percent: 0, error: null });
    try {
      await download(newFile);
    } catch (err) {
      unlinkQuiet(newFile);
      log.error('[güncelleme] indirme başarısız:', err.message);
      setState({ phase: 'available', percent: 0, error: 'Güncelleme indirilemedi veya doğrulanamadı. İnternet bağlantını kontrol edip daha sonra tekrar deneyebilirsin.' });
      return { ok: false };
    }

    try {
      fs.mkdirSync(updatesDir, { recursive: true });
      const token = crypto.randomBytes(16).toString('hex');
      const pending = { token, from: app.getVersion(), to: release.version, target, backup, newFile, startedAt: new Date().toISOString() };
      fs.writeFileSync(stateFile, JSON.stringify({ pending }, null, 2), 'utf8');
      unlinkQuiet(confirmFile);

      const helperPath = path.join(updatesDir, 'apply-update.ps1');
      // PowerShell 5.1 betiği doğru okusun diye UTF-8 BOM ile yaz.
      fs.writeFileSync(helperPath, '﻿' + fs.readFileSync(path.join(__dirname, 'update-helper.ps1'), 'utf8'), 'utf8');
      const jobFile = path.join(updatesDir, 'update-job.json');
      fs.writeFileSync(jobFile, JSON.stringify({ pending, token, target, backup, newFile, stateFile, confirmFile, logFile, confirmTimeoutSec }, null, 2), 'utf8');

      setState({ phase: 'installing' });
      launchHelper(helperPath, jobFile);
      setTimeout(() => app.quit(), 600);
      return { ok: true };
    } catch (err) {
      log.error('[güncelleme] yardımcı başlatılamadı:', err.message);
      unlinkQuiet(newFile);
      clearState();
      setState({ phase: 'available', error: 'Güncelleme başlatılamadı. Lütfen daha sonra tekrar deneyin.' });
      return { ok: false };
    }
  }

  function scheduleCheck() {
    if (!supported) return;
    setTimeout(() => { check(); }, cfg.checkDelayMs);
  }

  return {
    handleStartup,
    confirmStartup,
    scheduleCheck,
    install,
    getState: () => ({ ...state, notice }),
    takeNotice: () => { const n = notice; notice = null; return n; },
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }
  };
}

module.exports = { createUpdater, compareVersions, parseVersion, launchHelper };
