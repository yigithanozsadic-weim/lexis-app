// Sıradaki YDS ünitelerinin kelime listesini gösterir: node scripts/next-units.js [adet=2]
// content/yds-word-plan.json kuyruğunu sırayla okur, mevcut ünitelerde geçen kelimeleri atlar.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const plan = readJson(path.join(root, 'content', 'yds-word-plan.json'));
const manifest = readJson(path.join(root, 'data', 'manifest.json'));
const units = manifest.exams.YDS.units;

const used = new Set();
units.forEach((u) => {
  const data = readJson(path.join(root, 'data', u.file));
  (data.words || []).forEach((w) => used.add(String(w.word || w.term).toLowerCase()));
});

const count = Math.max(1, Math.min(10, Number(process.argv[2]) || 2));
const size = plan.unitSize || 10;
const free = plan.queue.filter((q) => !used.has(q.word));
let next = units.length ? units[units.length - 1].unit + 1 : 1;

console.log(`Mevcut YDS ünitesi: ${units.length} · kuyrukta kalan kelime: ${free.length}`);
for (let i = 0; i < count; i += 1) {
  const batch = free.slice(i * size, (i + 1) * size);
  if (!batch.length) break;
  console.log(`\nÜnite ${next + i}:`);
  batch.forEach((q) => console.log(`  #${q.rank} ${q.word} (tier ${q.tier}, puan ${q.score})`));
}
