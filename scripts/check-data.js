// Veri doğrulama: npm run check-data
// Manifest ve tüm gün paketlerini uygulamanın kullandığı yükleyiciyle (src/content.js) okur.
// Hatalar paketi kullanılamaz yapar; uyarılar YDS soru standardı içindir ve paketi engellemez.
const fs = require('fs');
const path = require('path');
const { buildContent } = require('../src/content');

const dataDir = path.join(__dirname, '..', 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8'));
const readPack = (entry) => JSON.parse(fs.readFileSync(path.join(dataDir, entry.file), 'utf8').replace(/^﻿/, ''));

const silent = { error() {} };
const { data, report } = buildContent(manifest, readPack, silent);

console.log(`İçerik sürümü: ${manifest.contentVersion}`);
Object.entries(data.words.exams).forEach(([exam, cfg]) => {
  cfg.days.forEach((day) => {
    const set = data.questions.sets[day.questionSet];
    const dist = {};
    [...set.test1, ...set.test2, ...set.review].forEach((q) => { dist[q.answer] = (dist[q.answer] || 0) + 1; });
    console.log(`${exam} gün ${day.day} (${day.words.length} kelime): test1 ${set.test1.length}, test2 ${set.test2.length}, tekrar ${set.review.length} · cevap dağılımı ${JSON.stringify(dist)}`);
  });
});

if (report.warnings.length) console.log('\nUYARILAR (standart dışı, paketi engellemez):\n- ' + report.warnings.join('\n- '));
if (report.errors.length) {
  console.error('\nHATALAR:\n- ' + report.errors.join('\n- '));
  process.exit(1);
}
console.log('\nVeri dosyaları geçerli.');
