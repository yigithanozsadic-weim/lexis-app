// Test sorularının sırasını, aynı kelimeyi soran iki soru art arda gelmeyecek biçimde karıştırır.
// Ayrıca doğru şıkkın harfi en fazla iki soru üst üste aynı olur (ör. C, C, C olmaz).
// Sıra soru kimliğine (id) ve sabit tohuma göre belirlenir: aynı ünite her çalıştırmada aynı sırayı alır. Kimlikler değişmez.
//
// Tek başına çalıştırma (mevcut JSON'ları yerinde yeniden sıralar):
//   node scripts/question-order.js data/units/yds/yds_unit_001.json [...]
const fs = require('fs');
const path = require('path');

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

const keyOf = (q) => q.targetWordId || (q.targetWordIds || [])[0] || q.targetWord;
const letterOf = (q) => q.correctKey || q.answer || q.correct;

function letterRun(list) {
  let max = 1;
  let run = 1;
  for (let i = 1; i < list.length; i += 1) { run = letterOf(list[i]) === letterOf(list[i - 1]) ? run + 1 : 1; max = Math.max(max, run); }
  return max;
}

// Her adımda son iki sorunun kelimesi dışındaki kelimelerden, en çok sorusu kalanlara öncelik vererek rastgele seçer.
// Böyle bir aday yoksa yalnızca bir önceki kelimeyi dışarıda bırakır (art arda aynı kelime hiçbir zaman gelmez).
function spreadOnce(list, seed) {
  const rand = rng(seed);
  const groups = new Map();
  list.forEach((q) => {
    const k = keyOf(q);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(q);
  });
  groups.forEach((g, k) => {
    for (let i = g.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [g[i], g[j]] = [g[j], g[i]]; }
  });
  const out = [];
  while (out.length < list.length) {
    const last = out.length ? keyOf(out[out.length - 1]) : null;
    const prev = out.length > 1 ? keyOf(out[out.length - 2]) : null;
    const live = [...groups.entries()].filter(([, g]) => g.length);
    let cands = live.filter(([k]) => k !== last && k !== prev);
    if (!cands.length) cands = live.filter(([k]) => k !== last);
    if (!cands.length) cands = live;
    const max = Math.max(...cands.map(([, g]) => g.length));
    const top = cands.filter(([, g]) => g.length === max);
    const [, g] = top[Math.floor(rand() * top.length)];
    out.push(g.shift());
  }
  return out;
}

function spreadOrder(list, seed) {
  const sorted = [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let best = null;
  for (let t = 0; t < 500; t += 1) {
    const out = spreadOnce(sorted, seed + t * 7919);
    const run = letterRun(out);
    if (!best || run < best.run) best = { out, run };
    if (run <= 2) break;
  }
  return best.out;
}

const TEST_KEYS = { test1: 1, test2: 2, test3: 3, reviewTest: 3 };

function reorderUnit(unit) {
  const n = Number(unit.unitNumber);
  Object.entries(TEST_KEYS).forEach(([key, stage]) => {
    if (Array.isArray(unit.tests?.[key])) unit.tests[key] = spreadOrder(unit.tests[key], n * 1000 + stage + 500);
  });
  return unit;
}

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) { console.error('Kullanım: node scripts/question-order.js <ünite.json> [...]'); process.exit(1); }
  files.forEach((f) => {
    const raw = fs.readFileSync(f, 'utf8');
    const bom = raw.startsWith('﻿') ? '﻿' : '';
    const unit = reorderUnit(JSON.parse(raw.replace(/^﻿/, '')));
    fs.writeFileSync(f, bom + JSON.stringify(unit, null, 2) + '\n');
    console.log(`${path.basename(f)} yeniden sıralandı`);
  });
}

module.exports = { spreadOrder, reorderUnit };
