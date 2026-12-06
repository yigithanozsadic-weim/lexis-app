// İçerik üreticisinin paket biçimini (words[].turkish/exampleEn, tests.test1/test2/test3, options[{key,text}])
// uygulamanın gün paketi biçimine çevirir (data/days/<sınav>/day-XX.json).
//
// Kullanım: node scripts/convert-pack.js <kaynak.json> [<kaynak2.json> ...]
//   Her kaynak kendi exam/day alanına göre data/days/<yds|ydt>/day-XX.json olarak yazılır.
//   Manifest'e eklemek ayrıca yapılır (README > Yeni gün eklemek).

const fs = require('fs');
const path = require('path');

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

function fail(msg) {
  throw new Error(msg);
}

function convertQuestion(q, section, wordIds, where) {
  if (!Array.isArray(q.options) || q.options.length !== 5) fail(`${where} ${q.id}: 5 şık bekleniyor`);
  const options = {};
  q.options.forEach((o, i) => {
    if (o.key !== LETTERS[i]) fail(`${where} ${q.id}: şık sırası A-E değil`);
    options[o.key] = o.text;
  });
  if (!LETTERS.includes(q.correctKey)) fail(`${where} ${q.id}: geçersiz correctKey`);
  if (q.correctIndex !== undefined && LETTERS[q.correctIndex] !== q.correctKey) fail(`${where} ${q.id}: correctIndex / correctKey uyuşmuyor`);
  if (q.correctAnswer !== undefined && options[q.correctKey] !== q.correctAnswer) fail(`${where} ${q.id}: correctAnswer doğru şıkla uyuşmuyor`);
  if (!wordIds.has(q.targetWordId)) fail(`${where} ${q.id}: targetWordId pakette yok (${q.targetWordId})`);
  const out = {
    id: q.id,
    section,
    type: q.type,
    targetWordId: q.targetWordId,
    targetWord: q.targetWord,
    stem: q.question,
    options,
    answer: q.correctKey,
    explanation: q.explanationTr
  };
  if (q.distractorNote) out.distractorNote = q.distractorNote;
  return out;
}

function convertPack(src) {
  const exam = String(src.exam || '').toUpperCase();
  if (!['YDS', 'YDT'].includes(exam)) fail(`bilinmeyen sınav: ${src.exam}`);
  if (!Number.isInteger(src.day) || src.day < 1) fail(`geçersiz gün: ${src.day}`);
  const where = `${exam} gün ${src.day}`;

  const words = src.words.map((w) => {
    const out = {
      id: w.id,
      word: w.word,
      pos: w.pos,
      meaning_tr: w.turkish,
      synonyms: w.synonyms,
      example_en: w.exampleEn,
      example_tr: w.exampleTr
    };
    if (w.antonyms) out.antonyms = w.antonyms;
    if (w.collocations) out.collocations = w.collocations;
    return out;
  });
  const wordIds = new Set(words.map((w) => w.id));
  if (wordIds.size !== words.length) fail(`${where}: tekrarlanan kelime id`);

  const t = src.tests || {};
  const review = t.reviewTest || t.test3;
  const tests = {
    test1: (t.test1 || []).map((q) => convertQuestion(q, 'test1', wordIds, where)),
    test2: (t.test2 || []).map((q) => convertQuestion(q, 'test2', wordIds, where)),
    reviewTest: (review || []).map((q) => convertQuestion(q, 'reviewTest', wordIds, where))
  };

  return {
    day: src.day,
    exam,
    title: src.title,
    level: src.level,
    dailyTarget: words.length,
    questionCounts: {
      test1: tests.test1.length,
      test2: tests.test2.length,
      reviewTest: tests.reviewTest.length,
      total: tests.test1.length + tests.test2.length + tests.reviewTest.length
    },
    words,
    tests
  };
}

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Kullanım: node scripts/convert-pack.js <kaynak.json> [...]');
    process.exit(1);
  }
  const root = path.join(__dirname, '..');
  for (const file of files) {
    const src = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    const pack = convertPack(src);
    const rel = path.join('data', 'days', pack.exam.toLowerCase(), `day-${String(pack.day).padStart(2, '0')}.json`);
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), JSON.stringify(pack, null, 2) + '\n', 'utf8');
    console.log(`${path.basename(file)} -> ${rel} (${pack.words.length} kelime, ${pack.questionCounts.test1}+${pack.questionCounts.test2}+${pack.questionCounts.reviewTest} soru)`);
  }
}

module.exports = { convertPack };
