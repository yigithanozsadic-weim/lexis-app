// Ünite kaynak dosyasını (content/units-src/yds_unit_XXX.js) uygulamanın okuduğu JSON'a derler:
//   node scripts/build-unit.js content/units-src/yds_unit_005.js
// Çıktı: data/units/yds/yds_unit_XXX.json. Ardından: npm run add-unit -- data/units/yds/yds_unit_XXX.json
//
// Kaynak biçimi:
//   words: [{ word, pos, turkish, synonyms, antonyms, collocations, register, examples: [[en, tr], ...] }]
//   test1/test2/test3: [[hedefKelime, soruMetni, doğruŞık, [4 çeldirici], açıklamaTr, (isteğe bağlı) ipucuTr], ...]
// İpucu verilmezse uygulama kelimenin Türkçe anlamından ve zıt anlamlılarından otomatik ipucu üretir.
// Soru metninde **kelime** varsa tip synonym_context, test3'te exam_mini, diğerlerinde context_cloze olur.
// Doğru şıkkın harfi her testte A-E arasında dengeli ve sabit tohumla karıştırılarak atanır.
// Sorular kaynakta kelime kelime gruplanır; çıktıda aynı kelime art arda gelmeyecek biçimde sıralanır (scripts/question-order.js).
// recycledWords: önceki ünitelerin kelimeleri soru metninde geçiyorsa otomatik doldurulur.
const fs = require('fs');
const path = require('path');
const { reorderUnit } = require('./question-order');

const root = path.join(__dirname, '..');
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const pad = (n) => String(n).padStart(3, '0');
const pad2 = (n) => String(n).padStart(2, '0');

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Basit çekim biçimleri: evaluate -> evaluates, evaluated, evaluating; carry out -> carried out ...
function forms(word) {
  const w = word.toLowerCase();
  const [head, ...rest] = w.split(' ');
  const tail = rest.length ? ' ' + rest.join(' ') : '';
  const heads = new Set([head, head + 's', head + 'es', head + 'ed', head + 'd', head + 'ing', head + 'ly']);
  if (head.endsWith('e')) heads.add(head.slice(0, -1) + 'ing');
  if (head.endsWith('y')) { heads.add(head.slice(0, -1) + 'ied'); heads.add(head.slice(0, -1) + 'ies'); }
  if (/[^aeiou][aeiou][bdgmnprt]$/.test(head)) { heads.add(head + head.slice(-1) + 'ed'); heads.add(head + head.slice(-1) + 'ing'); }
  return [...heads].map((h) => h + tail);
}

function priorWords(unitNumber) {
  const dir = path.join(root, 'data', 'units', 'yds');
  const list = [];
  fs.readdirSync(dir).forEach((f) => {
    const u = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, ''));
    if (u.unitNumber < unitNumber) (u.words || []).forEach((w) => list.push(String(w.word || w.term)));
  });
  return list;
}

function build(spec) {
  const n = spec.unit;
  const U = `yds-u${pad(n)}`;
  const words = spec.words.map((w, i) => ({
    id: `${U}-w${pad2(i + 1)}`,
    word: w.word,
    pos: w.pos,
    turkish: w.turkish,
    synonyms: w.synonyms || [],
    antonyms: w.antonyms || [],
    collocations: w.collocations || [],
    examples: w.examples.map(([en, tr]) => ({ en, tr })),
    sourceRegister: w.register || 'Academic',
  }));
  const idOf = new Map(words.map((w) => [w.word.toLowerCase(), w.id]));
  const prior = priorWords(n).map((w) => ({ word: w, re: new RegExp(`\\b(${forms(w).map((f) => f.replace(/[-\s]/g, '[-\\s]')).join('|')})\\b`, 'i') }));

  const problems = [];
  const tests = {};
  [['test1', 1], ['test2', 2], ['test3', 3]].forEach(([key, stage]) => {
    const rows = spec[key] || [];
    const rand = rng(n * 1000 + stage);
    const slots = shuffle(Array.from({ length: Math.ceil(rows.length / 5) * 5 }, (_, i) => i % 5), rand).slice(0, rows.length);
    tests[key] = rows.map(([target, question, correct, distractors, explanation, hint], i) => {
      const id = `${U}-s${stage}-q${pad2(i + 1)}`;
      const tid = idOf.get(String(target).toLowerCase());
      if (!tid) problems.push(`${id}: hedef kelime ünitede yok (${target})`);
      if (!Array.isArray(distractors) || distractors.length !== 4) problems.push(`${id}: 4 çeldirici gerekli`);
      const all = [correct, ...(distractors || [])].map((s) => s.toLowerCase());
      if (new Set(all).size !== all.length) problems.push(`${id}: şıklarda tekrar var`);
      if ((question.match(/----/g) || []).length !== 1) problems.push(`${id}: tek '----' boşluğu olmalı`);
      if (!explanation) problems.push(`${id}: açıklama yok`);
      const ci = slots[i];
      const others = shuffle(distractors || [], rand);
      const texts = [];
      for (let k = 0, d = 0; k < 5; k += 1) texts.push(k === ci ? correct : others[d++]);
      const type = stage === 3 ? 'exam_mini' : /\*\*[^*]+\*\*/.test(question) ? 'synonym_context' : 'context_cloze';
      const plain = question.replace(/\*\*/g, '');
      return {
        id,
        stage,
        targetWordId: tid,
        targetWord: words.find((w) => w.id === tid)?.word || target,
        type,
        question,
        options: texts.map((text, k) => ({ key: LETTERS[k], text })),
        correctIndex: ci,
        correctKey: LETTERS[ci],
        correctAnswer: correct,
        explanationTr: explanation,
        ...(hint ? { hint } : {}),
        recycledWords: prior.filter((p) => p.re.test(plain)).map((p) => p.word),
        previewWords: [],
      };
    });
  });
  if (tests.test1.length !== 25 || tests.test2.length !== 25 || tests.test3.length < 10) {
    problems.push(`soru sayıları: test1 ${tests.test1.length}/25, test2 ${tests.test2.length}/25, test3 ${tests.test3.length}/10`);
  }
  if (words.length !== 10) problems.push(`kelime sayısı ${words.length} (beklenen 10)`);
  words.forEach((w) => { if (w.examples.length !== 3) problems.push(`${w.word}: ${w.examples.length} örnek cümle (beklenen 3)`); });

  return {
    problems,
    unit: reorderUnit({
      schemaVersion: '2.0',
      exam: 'YDS',
      unitNumber: n,
      dayMapping: { mode10: n, mode20: Math.ceil(n / 2), mode20Part: n % 2 === 1 ? 1 : 2 },
      title: spec.title,
      level: spec.level || 'C1-C2',
      wordCount: words.length,
      examplesPerWord: 3,
      testStructure: { test1: tests.test1.length, test2: tests.test2.length, test3: tests.test3.length, total: tests.test1.length + tests.test2.length + tests.test3.length },
      words,
      tests,
    }),
  };
}

if (require.main === module) {
  const src = process.argv[2];
  if (!src) { console.error('Kullanım: node scripts/build-unit.js <content/units-src/yds_unit_XXX.js>'); process.exit(1); }
  const spec = require(path.resolve(src));
  const { problems, unit } = build(spec);
  if (problems.length) { console.error('HATALAR:\n- ' + problems.join('\n- ')); process.exit(1); }
  const out = path.join(root, 'data', 'units', 'yds', `yds_unit_${pad(spec.unit)}.json`);
  fs.writeFileSync(out, JSON.stringify(unit, null, 2) + '\n');
  const all = [...unit.tests.test1, ...unit.tests.test2, ...unit.tests.test3];
  const dist = {};
  all.forEach((q) => { dist[q.correctKey] = (dist[q.correctKey] || 0) + 1; });
  console.log(`${path.relative(root, out)} yazıldı · ${unit.words.length} kelime · ${all.length} soru · cevap dağılımı ${JSON.stringify(dist)}`);
}

module.exports = { build };
