const { app, BrowserWindow, ipcMain, net, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { createStore } = require('./src/storage');
const activation = require('./src/activation');
const { buildContent, createContentStore, unitOfWordId } = require('./src/content');
const { migrateProgress, sanitizeDailyGoal, neededUnits } = require('./src/progress');
const { getDeviceId } = require('./src/device');
const { createUpdater } = require('./src/updater');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));

// Günlük hedef yalnızca 10 veya 20 kelime olabilir.
const ALLOWED_DAILY_GOALS = [10, 20];
const dailyGoalOptions = (config.dailyGoalOptions || [10]).filter((n) => ALLOWED_DAILY_GOALS.includes(n));
const defaultDailyGoal = dailyGoalOptions.includes(config.dailyGoal) ? config.dailyGoal : dailyGoalOptions[0];

let store;
let content;
let deviceId;
let updater;
let mainWindow;

// Yerel lisans kaydı internet gerektirmez: bu cihazda daha önce aktive edildiyse
// çevrimdışıyken veya Supabase'e ulaşılamadığında da uygulama açılır.
const currentLicense = () => activation.getLicense(store, { deviceId, mode: config.activation.mode });

// Gün paketli kanallar (YDT) açılışta okunur; ünite kanalları (YDS) için yalnızca manifest okunur,
// ünite dosyaları gerektiğinde (contentStore.loadUnits) yüklenir.
function loadContent() {
  const dataDir = path.join(__dirname, 'data');
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8'));
  const readFile = (rel) => JSON.parse(fs.readFileSync(path.join(dataDir, rel), 'utf8').replace(/^﻿/, ''));
  const built = buildContent(manifest, (entry) => readFile(entry.file));
  const units = createContentStore(manifest, readFile);
  return { ...built, manifest, units };
}

// Arayüze gidecek veri: gün paketli kanallar + ünite dizini + bu ilerleme için gereken üniteler.
function assembleData(progress) {
  const base = content.data;
  const data = {
    words: { words: { ...base.words.words }, exams: { ...base.words.exams } },
    questions: { sets: { ...base.questions.sets } }
  };
  const index = content.units.index();
  Object.entries(index).forEach(([exam, idx]) => {
    const maxUnit = idx.units.length ? idx.units[idx.units.length - 1].unit : 0;
    const chunk = content.units.loadUnits(exam, neededUnits(progress, exam, unitOfWordId, maxUnit));
    data.words.exams[exam] = { ...idx, unitData: chunk.units, failedUnits: chunk.failed };
    Object.assign(data.words.words, chunk.words);
    Object.assign(data.questions.sets, chunk.sets);
  });
  return data;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1040,
    minHeight: 680,
    title: 'Lexis App',
    backgroundColor: '#F3F5FB',
    icon: path.join(__dirname, 'renderer', 'assets', 'logo.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow = win;
}

app.whenReady().then(() => {
  store = createStore(app.getPath('userData'));
  content = loadContent();
  deviceId = getDeviceId(store);
  Menu.setApplicationMenu(null);

  // Güncelleme: önceki denemenin sonucunu işle, açılıştan kısa süre sonra arka planda kontrol et.
  updater = createUpdater({ config: config.update || {}, userDataDir: app.getPath('userData') });
  updater.handleStartup();
  updater.onChange((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:state', state);
  });
  // Arayüz yüklenip durumu istediğinde yeni sürüm "sorunsuz açıldı" sayılır.
  ipcMain.handle('update:get', () => {
    updater.confirmStartup();
    return { ...updater.getState(), notice: updater.takeNotice() };
  });
  ipcMain.handle('update:install', () => updater.install());
  updater.scheduleCheck();

  ipcMain.handle('app:init', () => {
    const license = currentLicense();
    let progress = store.read('progress.json', null);
    const data = assembleData(progress);
    if (progress) {
      const res = migrateProgress(progress, data, { dailyGoalOptions, defaultDailyGoal });
      progress = res.progress;
      res.notes.forEach((n) => console.log('[ilerleme] ' + n));
      if (res.changed && license) store.write('progress.json', progress);
    }
    return {
      license,
      progress,
      data,
      dailyGoal: progress ? progress.dailyGoal : defaultDailyGoal,
      dailyGoalOptions,
      contentVersion: content.manifest.contentVersion,
      version: app.getVersion()
    };
  });

  // Tembel içerik yükleme (ünite kanalları).
  ipcMain.handle('content:units', (_event, exam, nums) => {
    if (typeof exam !== 'string' || !Array.isArray(nums)) return { words: {}, sets: {}, units: {}, failed: [], errors: [] };
    return content.units.loadUnits(exam, nums.map(Number).filter(Number.isInteger).slice(0, 200));
  });
  // Kelime penceresi sözlüğü (soru metinlerindeki kelimeler; WordNet + Lexis). İlk istekte okunur.
  let gloss = null;
  ipcMain.handle('content:gloss', () => {
    if (gloss) return gloss;
    try {
      const dir = path.join(__dirname, 'data', 'gloss');
      const g = JSON.parse(fs.readFileSync(path.join(dir, 'gloss.json'), 'utf8'));
      gloss = { entries: g.entries || {}, forms: g.forms || {}, license: fs.readFileSync(path.join(dir, 'WORDNET-LICENSE.txt'), 'utf8') };
    } catch (err) {
      console.error('[sözlük] okunamadı: ' + err.message);
      gloss = { entries: {}, forms: {}, license: '' };
    }
    return gloss;
  });
  ipcMain.handle('content:review', (_event, exam, type, index) => {
    if (typeof exam !== 'string' || !['weekly', 'monthly'].includes(type)) return null;
    const r = content.units.loadReview(exam, type, Number(index));
    return r && r.ok ? r : null;
  });

  ipcMain.handle('license:activate', async (_event, rawKey) => {
    try {
      return await activation.activate({
        store,
        config: config.activation,
        fetchFn: (url, opts) => net.fetch(url, opts),
        rawKey,
        deviceId
      });
    } catch (err) {
      console.error('[lisans] beklenmeyen hata:', err);
      return { ok: false, code: 'SERVER', message: activation.MESSAGES.SERVER };
    }
  });

  ipcMain.handle('progress:save', (_event, progress) => {
    // Lisanssız durumda ilerleme yazılmaz.
    if (!currentLicense()) return { ok: false };
    if (progress && typeof progress === 'object') {
      progress.dailyGoal = sanitizeDailyGoal(progress.dailyGoal, dailyGoalOptions, defaultDailyGoal);
    }
    store.write('progress.json', progress);
    return { ok: true };
  });

  createWindow();
});

app.on('window-all-closed', () => app.quit());
