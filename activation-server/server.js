// Basit tek kullanımlık ürün anahtarı sunucusu (bağımlılıksız).
// Çalıştırma:  npm run server   ->  http://localhost:4600/api/activate
// Uygulamayı bu sunucuya bağlamak için config.json içinde activation.mode = "remote" yapın.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 4600;
const KEYS_FILE = path.join(__dirname, 'keys.json');

function loadKeys() {
  return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));
}
function saveKeys(db) {
  fs.writeFileSync(KEYS_FILE, JSON.stringify(db, null, 2), 'utf8');
}
function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/api/activate') return send(res, 404, { error: 'NOT_FOUND' });
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 10000) req.destroy();
    });
    req.on('end', () => {
      let payload;
      try {
        payload = JSON.parse(body);
      } catch (e) {
        return send(res, 400, { error: 'BAD_REQUEST' });
      }
      const key = String(payload.key || '').trim().toUpperCase();
      const db = loadKeys();
      const entry = db.keys[key];
      if (!entry) return send(res, 404, { error: 'INVALID' });
      if (entry.usedAt) return send(res, 409, { error: 'USED' });
      entry.usedAt = new Date().toISOString();
      entry.machineId = String(payload.machineId || '');
      saveKeys(db);
      console.log(`[aktivasyon] ${key} aktif edildi`);
      return send(res, 200, { ok: true });
    });
  })
  .listen(PORT, () => console.log(`Lexis aktivasyon sunucusu: http://localhost:${PORT}/api/activate`));
