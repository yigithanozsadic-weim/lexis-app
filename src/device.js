// Kalıcı cihaz kimliği (device_id).
//
// Kimlik Windows'un MachineGuid değerinden türetilir (HKLM\SOFTWARE\Microsoft\Cryptography),
// uygulamaya özgü bir tuzla SHA-256'dan geçirilir ve device.json dosyasında saklanır.
// Böylece uygulama kapanıp açılsa, yeniden kurulsa veya device.json silinse bile
// aynı bilgisayarda aynı kimlik üretilir. MachineGuid okunamazsa rastgele bir kimlik
// üretilip saklanır (bu durumda kimlik device.json'a bağlıdır).
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const DEVICE_FILE = 'device.json';
const SALT = 'lexis-app/device/v1';

function readMachineGuid() {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000
    });
    const m = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{36})/);
    return m ? m[1].toLowerCase() : null;
  } catch (err) {
    return null;
  }
}

function hashId(value) {
  return 'lx-' + crypto.createHash('sha256').update(SALT + '|' + value).digest('hex').slice(0, 40);
}

function getDeviceId(store) {
  const saved = store.read(DEVICE_FILE, null);
  if (saved && typeof saved.deviceId === 'string' && /^lx-[0-9a-f]{40}$/.test(saved.deviceId)) return saved.deviceId;

  const guid = readMachineGuid();
  const deviceId = guid ? hashId(guid) : hashId(crypto.randomUUID());
  store.write(DEVICE_FILE, { deviceId, source: guid ? 'machine-guid' : 'random', createdAt: new Date().toISOString() });
  return deviceId;
}

module.exports = { getDeviceId };
