// Test yardımcıları:
//   npm run reset:license -> sadece bu bilgisayardaki yerel lisans kaydını siler.
//                            Supabase'deki satıra dokunmaz: aynı anahtar bu cihazda tekrar
//                            girilirse (aynı device_id) yeniden kabul edilir.
//   npm run reset:all     -> yerel lisans, ilerleme ve mock anahtar kayıtlarını siler.
// device.json hiçbir zaman silinmez; silinse bile aynı bilgisayarda aynı kimlik yeniden üretilir.
const fs = require('fs');
const path = require('path');

const dir = path.join(process.env.APPDATA || '', 'Lexis App');
const mode = process.argv[2];
const files = mode === '--all'
  ? ['license.json', 'progress.json', 'mock-activation-registry.json']
  : ['license.json'];

for (const f of files) {
  const p = path.join(dir, f);
  if (fs.existsSync(p)) {
    fs.unlinkSync(p);
    console.log('Silindi:', p);
  }
}
console.log('Tamam.');
