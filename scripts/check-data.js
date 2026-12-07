// Veri doğrulama: npm run check-data
// Manifest, gün paketleri (YDT), tüm üniteler ve küratörlü tekrar dosyaları uygulamanın kullandığı
// yükleyiciyle (src/content.js) okunur. Hatalar paketi kullanılamaz yapar; uyarılar YDS soru standardı
// içindir ve paketi engellemez.
const fs = require('fs');
const path = require('path');
const { buildContent, createContentStore } = require('../src/content');

const dataDir = path.join(__dirname, '..', 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8'));
const readFile = (rel) => JSON.parse(fs.readFileSync(path.join(dataDir, rel), 'utf8').replace(/^﻿/, ''));

const silent = { error() {} };
const errors = [];
const warnings = [];
const dist = (list) => {
  const d = {};
  list.forEach((q) => { d[q.answer] = (d[q.answer] || 0) + 1; });
  return JSON.stringify(d);
};

console.log(`İçerik sürümü: ${manifest.contentVersion}`);

// Gün paketli kanallar
const { data, report } = buildContent(manifest, (entry) => readFile(entry.file), silent);
errors.push(...report.errors);
warnings.push(...report.warnings);
Object.entries(data.words.exams).forEach(([exam, cfg]) => {
  cfg.days.forEach((day) => {
    const set = data.questions.sets[day.questionSet];
    console.log(`${exam} gün ${day.day} (${day.words.length} kelime): test1 ${set.test1.length}, test2 ${set.test2.length}, tekrar ${set.review.length} · cevap dağılımı ${dist([...set.test1, ...set.test2, ...set.review])}`);
  });
});

// Ünite kanalları
const store = createContentStore(manifest, readFile, silent);
const seenWords = new Map();
Object.entries(store.index()).forEach(([exam, idx]) => {
  let expected = 1;
  idx.units.forEach((u) => {
    if (u.unit !== expected) errors.push(`${exam}: ünite numaraları ardışık değil (beklenen ${expected}, bulunan ${u.unit})`);
    expected = u.unit + 1;
    const chunk = store.loadUnits(exam, [u.unit]);
    errors.push(...chunk.errors);
    warnings.push(...chunk.warnings);
    const info = chunk.units[u.unit];
    if (!info) return;
    const set = chunk.sets[info.questionSet];
    const ex = info.words.map((id) => chunk.words[id].examples.length);
    info.words.forEach((id) => {
      const w = chunk.words[id].word.toLowerCase();
      if (seenWords.has(w)) warnings.push(`${exam} ünite ${u.unit}: '${w}' ünite ${seenWords.get(w)} içinde de var`);
      else seenWords.set(w, u.unit);
    });
    console.log(`${exam} ünite ${u.unit} (${info.words.length} kelime, örnek cümle ${Math.min(...ex)}-${Math.max(...ex)}): test1 ${set.test1.length}, test2 ${set.test2.length}, tekrar ${set.review.length} · cevap dağılımı ${dist([...set.test1, ...set.test2, ...set.review])}`);
  });
  // Küratörlü tekrar dosyaları
  const cfg = manifest.exams[exam];
  (cfg.reviews || []).forEach((r) => {
    const rv = store.loadReview(exam, r.type, r.index);
    if (!rv || !rv.ok) { errors.push(...((rv && rv.errors) || [`${exam} ${r.type} ${r.index}: okunamadı`])); return; }
    warnings.push(...rv.warnings);
    const targets = new Set([...rv.tests.cp1, ...rv.tests.cp2].flatMap((q) => q.target));
    console.log(`${exam} ${r.type} tekrar ${r.index}: kontrol 1 ${rv.tests.cp1.length}, kontrol 2 ${rv.tests.cp2.length} · ${targets.size} kelime (ünite ${rv.units.join(', ')}) · cevap dağılımı ${dist([...rv.tests.cp1, ...rv.tests.cp2])}`);
  });
});

if (warnings.length) console.log('\nUYARILAR (standart dışı, paketi engellemez):\n- ' + warnings.join('\n- '));
if (errors.length) {
  console.error('\nHATALAR:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log('\nVeri dosyaları geçerli.');
