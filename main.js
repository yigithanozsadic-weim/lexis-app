const { app, BrowserWindow, ipcMain, net, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { createStore } = require('./src/storage');
const activation = require('./src/activation');
const { buildContent } = require('./src/content');
const { migrateProgress, sanitizeDailyGoal } = require('./src/progress');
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

function loadContent() {
  const dataDir = path.join(__dirname, 'data');
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8'));
  const readPack = (entry) => JSON.parse(fs.readFileSync(path.join(dataDir, entry.file), 'utf8').replace(/^﻿/, ''));
  const built = buildContent(manifest, readPack);
  return { ...built, manifest };
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1040,
    minHeight: 680,
    title: 'Lexis App',
    backgroundColor: '#F3F6F9',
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
    if (progress) {
      const res = migrateProgress(progress, content.data, { dailyGoalOptions, defaultDailyGoal });
      progress = res.progress;
      res.notes.forEach((n) => console.log('[ilerleme] ' + n));
      if (res.changed && license) store.write('progress.json', progress);
    }
    return {
      license,
      progress,
      data: content.data,
      dailyGoal: progress ? progress.dailyGoal : defaultDailyGoal,
      dailyGoalOptions,
      contentVersion: content.manifest.contentVersion,
      version: app.getVersion()
    };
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
