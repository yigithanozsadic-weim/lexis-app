// Yeni YDS ünite dosyalarını uygulamaya kaydeder: node scripts/add-unit.js <yds_unit_005.json> [...]
// Dosyaları data/units/yds/ altına kopyalar (zaten oradaysa yerinde bırakır), manifest'e sırayla ekler,
// contentVersion'ı artırır ve npm run check-data ile doğrular. Doğrulama başarısızsa manifest geri alınır.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const unitDir = path.join(root, 'data', 'units', 'yds');
const manifestPath = path.join(root, 'data', 'manifest.json');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Kullanım: node scripts/add-unit.js <ünite dosyası> [...]');
  process.exit(1);
}

const originalManifest = fs.readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(originalManifest);
const yds = manifest.exams.YDS;
const plan = readJson(path.join(root, 'content', 'yds-word-plan.json'));
const rankOf = new Map(plan.queue.map((q) => [q.word, q.rank]));
const copied = [];

const units = files
  .map((f) => ({ src: path.resolve(f), data: readJson(path.resolve(f)) }))
  .sort((a, b) => a.data.unitNumber - b.data.unitNumber);

for (const { src, data } of units) {
  const n = data.unitNumber;
  const expected = yds.units.length ? yds.units[yds.units.length - 1].unit + 1 : 1;
  if (n !== expected) {
    console.error(`Ünite ${n} eklenemez: sıradaki ünite numarası ${expected}.`);
    process.exit(1);
  }
  const name = `yds_unit_${String(n).padStart(3, '0')}.json`;
  const dest = path.join(unitDir, name);
  if (path.resolve(dest) !== src) {
    if (fs.existsSync(dest)) {
      console.error(`${name} zaten var; üzerine yazılmadı.`);
      process.exit(1);
    }
    fs.copyFileSync(src, dest);
    copied.push(dest);
  }
  yds.units.push({ unit: n, file: `units/yds/${name}`, title: data.title });
  const ranks = data.words.map((w) => `${w.word}#${rankOf.get(String(w.word).toLowerCase()) || '-'}`);
  console.log(`Ünite ${n}: ${ranks.join(', ')}`);
}

// contentVersion: YYYY.MM.DD-N
const d = new Date();
const today = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
const m = /^(\d{4}\.\d{2}\.\d{2})-(\d+)$/.exec(manifest.contentVersion || '');
manifest.contentVersion = m && m[1] === today ? `${today}-${Number(m[2]) + 1}` : `${today}-1`;

// Yalnızca düz değer içeren nesneleri (ünite, tekrar, gün kayıtları) tek satıra indir.
const json = JSON.stringify(manifest, null, 2)
  .replace(/\{\n\s+("[^{}[\]]*?)\n\s+\}/g, (_, body) => `{ ${body.split(/,\n\s+/).join(', ')} }`);
fs.writeFileSync(manifestPath, json + '\n');

try {
  execFileSync(process.execPath, [path.join(__dirname, 'check-data.js')], { stdio: 'inherit' });
  console.log(`\nEklendi. Yeni içerik sürümü: ${manifest.contentVersion}`);
} catch {
  fs.writeFileSync(manifestPath, originalManifest);
  copied.forEach((f) => fs.unlinkSync(f));
  console.error('\nDoğrulama başarısız: manifest ve kopyalanan dosyalar geri alındı.');
  process.exit(1);
}
