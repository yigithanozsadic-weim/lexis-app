// İçerik katmanı: manifest + paketler -> arayüzün kullandığı iç yapı.
//
// İki tür kanal vardır:
//  1) Gün paketli kanal (şu an YDT): manifest.exams.YDT.days = [{ day, file }]
//     Paketlerin hepsi açılışta okunur (buildContent).
//  2) Ünite kanalı (YDS): manifest.exams.YDS = { mode: "units", unitSize: 10, units: [{ unit, file, title }],
//     reviews: [{ type: "weekly"|"monthly", index, file }] }
//     Açılışta yalnızca manifest okunur; ünite dosyaları gerektiğinde yüklenir ve önbelleğe alınır
//     (createContentStore). 500 ünitede de açılış hızı değişmez.
//
// Paket biçimleri (normalizePack ikisini de kabul eder):
//  - Uygulama biçimi (v1): words[].meaning_tr / example_en / example_tr, tests.test1/test2/reviewTest,
//    soru: { stem, options: {A..E}, answer, explanation, targetWordId|targetWord }
//  - Üretici biçimi (v2): words[].turkish / examples: [{ en, tr }] (veya exampleEn/exampleTr),
//    tests.test1/test2/test3, soru: { question, options: [{ key, text }], correctKey, explanationTr, targetWordId }

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const TYPE_LABELS = {
  vocabulary: 'Kelime Bilgisi',
  sentence_completion: 'Cümle Tamamlama',
  context_cloze: 'Bağlamda Kelime',
  synonym_context: 'Eş Anlam',
  exam_mini: 'Sınav Tipi',
  weekly_checkpoint: 'Haftalık Kontrol',
  monthly_checkpoint: 'Aylık Kontrol'
};
const REQUIRED_COUNTS = { test1: 25, test2: 25 };
const MIN_REVIEW = 10;
const CHECKPOINT_COUNT = 25;

// Kelime kimliğinden ünite numarası: yds-u003-w01 -> 3, yds-d1-w01 -> 1 (Ünite 1-2 eski adlandırma).
function unitOfWordId(id) {
  const m = /^[a-z]+-(?:u|d)(\d+)-w\d+$/i.exec(String(id));
  return m ? Number(m[1]) : null;
}

const pad = (n, len) => String(n).padStart(len, '0');

// Sorunun hedef kelime kimlikleri. targetWordId(s) varsa doğrudan kullanılır,
// yoksa (eski paketler) targetWord(s) metni paketteki kelimeyle eşleştirilir.
function targetIds(q, idByWord, wordIds) {
  const direct = q.targetWordIds || (q.targetWordId ? [q.targetWordId] : null);
  if (direct) return direct.map((id) => (wordIds.has(id) ? id : null));
  const texts = q.targetWords || (q.targetWord ? [q.targetWord] : []);
  return texts.map((t) => idByWord[String(t).toLowerCase()] || null);
}

// Soru metninde/şıklarda kelimenin çekimli hallerini yakalamak için basit biçimler.
function wordForms(word) {
  const w = word.toLowerCase();
  const stem = w.replace(/e$/, '');
  return [...new Set([w, w + 's', w + 'es', w + 'd', w + 'ed', stem + 'ing', w + 'ly', stem + 'ion', stem + 'ions'])];
}

// ---------- Biçim dönüştürme ----------
function normalizeExamples(w) {
  if (Array.isArray(w.examples)) return w.examples.map((e) => ({ en: e.en, tr: e.tr }));
  const en = w.example_en || w.exampleEn;
  const tr = w.example_tr || w.exampleTr;
  return en ? [{ en, tr }] : [];
}

function normalizeWord(w) {
  const out = { ...w, meaning_tr: w.meaning_tr || w.turkish, examples: normalizeExamples(w) };
  delete out.turkish; delete out.exampleEn; delete out.exampleTr; delete out.example_en; delete out.example_tr;
  return out;
}

// Üretici biçimindeki bir soruyu uygulama biçimine çevirir; tutarsızlıkları problems listesine yazar.
function normalizeQuestion(q, problems) {
  if (!Array.isArray(q.options)) return q;
  const options = {};
  q.options.forEach((o, i) => {
    if (o.key !== LETTERS[i]) problems.push(`${q.id}: şık sırası A-E değil`);
    options[o.key] = o.text;
  });
  if (q.correctIndex !== undefined && LETTERS[q.correctIndex] !== q.correctKey) problems.push(`${q.id}: correctIndex / correctKey uyuşmuyor`);
  if (q.correctAnswer !== undefined && options[q.correctKey] !== q.correctAnswer) problems.push(`${q.id}: correctAnswer doğru şıkla uyuşmuyor`);
  const out = {
    id: q.id,
    type: q.type,
    targetWordId: q.targetWordId,
    targetWordIds: q.targetWordIds,
    targetWord: q.targetWord,
    stem: q.question,
    options,
    answer: q.correctKey,
    explanation: q.explanationTr || q.explanation,
    distractorNote: q.distractorNote,
    hint: q.hint || q.hintTr
  };
  if (q.recycledWords) out.recycledWords = q.recycledWords;
  return out;
}

function normalizePack(raw) {
  const problems = [];
  const t = raw.tests || {};
  const pack = {
    ...raw,
    day: raw.day !== undefined ? raw.day : raw.unitNumber,
    unit: raw.unitNumber !== undefined ? raw.unitNumber : raw.unit,
    words: (raw.words || []).map(normalizeWord),
    tests: {
      test1: (t.test1 || []).map((q) => normalizeQuestion(q, problems)),
      test2: (t.test2 || []).map((q) => normalizeQuestion(q, problems)),
      reviewTest: (t.reviewTest || t.test3 || []).map((q) => normalizeQuestion(q, problems))
    }
  };
  return { pack, problems };
}

// ---------- Doğrulama ----------
function validateQuestion(q, where, idByWord, wordIds, errors, warnings) {
  const id = q.id || '?';
  if (!q.stem || !q.explanation) errors.push(`${where}: ${id} eksik alan`);
  if (!q.options || LETTERS.some((l) => !q.options[l])) errors.push(`${where}: ${id} A-E şıkları eksik`);
  if (!LETTERS.includes(q.answer)) errors.push(`${where}: ${id} geçersiz cevap`);
  if (!TYPE_LABELS[q.type]) errors.push(`${where}: ${id} bilinmeyen soru tipi '${q.type}'`);
  const targets = targetIds(q, idByWord, wordIds);
  if (!targets.length) errors.push(`${where}: ${id} hedef kelime yok`);
  targets.forEach((tid) => { if (!tid) errors.push(`${where}: ${id} hedef kelime bulunamadı: ${q.targetWordId || q.targetWord}`); });
  // YDS standardı uyarıları (paketi engellemez)
  const blanks = (String(q.stem).match(/----/g) || []).length;
  if (blanks !== 1) warnings.push(`${where}: ${id} ${blanks} boşluk içeriyor (standart: tek boşluk)`);
  if (/closest in meaning/i.test(q.stem)) warnings.push(`${where}: ${id} 'closest in meaning' kalıbı`);
  if (q.options && LETTERS.some((l) => String(q.options[l]).includes(' / '))) warnings.push(`${where}: ${id} ikili (A / B) şık içeriyor`);
  return targets.filter(Boolean);
}

function answerDistributionWarning(where, key, list, warnings) {
  const dist = {};
  list.forEach((q) => { dist[q.answer] = (dist[q.answer] || 0) + 1; });
  const unused = LETTERS.filter((l) => !dist[l]);
  if (list.length >= 10 && unused.length) warnings.push(`${where}: ${key} içinde doğru cevap hiç ${unused.join(', ')} değil (dağılım ${JSON.stringify(dist)})`);
}

// entry: { exam, day } (gün paketi) veya { exam, unit } (ünite)
function validatePack(pack, entry) {
  const errors = [];
  const warnings = [];
  const isUnit = entry.unit !== undefined;
  const number = isUnit ? entry.unit : entry.day;
  const where = `${entry.exam || pack.exam} ${isUnit ? 'ünite' : 'gün'} ${number}`;

  if (!pack || typeof pack !== 'object') return { errors: [`${where}: paket okunamadı`], warnings };
  const packNumber = isUnit ? pack.unit : pack.day;
  if (packNumber !== number) errors.push(`${where}: paket içindeki numara (${packNumber}) manifestle uyuşmuyor`);
  if (pack.exam && entry.exam && pack.exam !== entry.exam) errors.push(`${where}: paket sınavı (${pack.exam}) manifestle uyuşmuyor`);
  if (!Array.isArray(pack.words) || !pack.words.length) errors.push(`${where}: kelime listesi boş`);

  const idByWord = {};
  const wordIds = new Set();
  (pack.words || []).forEach((w) => {
    const exOk = Array.isArray(w.examples) && w.examples.length > 0 && w.examples.every((e) => e.en && e.tr);
    if (!w.id || !w.word || !w.meaning_tr || !Array.isArray(w.synonyms) || !exOk) {
      errors.push(`${where}: eksik kelime alanı (${w.id || w.word || '?'})`);
    }
    if (wordIds.has(w.id)) errors.push(`${where}: tekrarlanan kelime id ${w.id}`);
    if (isUnit && unitOfWordId(w.id) !== number) errors.push(`${where}: kelime id ünite numarasıyla uyuşmuyor: ${w.id}`);
    wordIds.add(w.id);
    idByWord[String(w.word).toLowerCase()] = w.id;
  });
  if (pack.dailyTarget && pack.words && pack.words.length !== pack.dailyTarget) {
    errors.push(`${where}: dailyTarget ${pack.dailyTarget} ama ${pack.words.length} kelime var`);
  }

  const tests = pack.tests || {};
  const seen = new Set();
  ['test1', 'test2', 'reviewTest'].forEach((key) => {
    const list = tests[key];
    if (!Array.isArray(list)) return errors.push(`${where}: ${key} yok`);
    if (REQUIRED_COUNTS[key] && list.length !== REQUIRED_COUNTS[key]) errors.push(`${where}: ${key} ${list.length} soru (beklenen ${REQUIRED_COUNTS[key]})`);
    if (key === 'reviewTest' && list.length < MIN_REVIEW) errors.push(`${where}: reviewTest ${list.length} soru (en az ${MIN_REVIEW})`);
    const covered = new Set();
    list.forEach((q) => {
      if (seen.has(q.id)) errors.push(`${where}: tekrarlanan soru id ${q.id}`);
      seen.add(q.id);
      validateQuestion(q, where, idByWord, wordIds, errors, warnings).forEach((tid) => covered.add(tid));
    });
    answerDistributionWarning(where, key, list, warnings);
    if (key !== 'reviewTest') {
      const missing = (pack.words || []).filter((w) => !covered.has(w.id)).map((w) => w.word);
      if (missing.length) warnings.push(`${where}: ${key} şu kelimeleri hedeflemiyor: ${missing.join(', ')}`);
    }
  });
  return { errors, warnings };
}

// ---------- Arayüz biçimine çevirme ----------
// target: yanlış/boş bırakılınca Zor Kelimelerim'e eklenen ve zayıf kelime analizinde kullanılan kelime kimlikleri.
function adaptQuestion(q, idByWord, wordIds) {
  return {
    id: q.id,
    type: TYPE_LABELS[q.type],
    text: q.stem,
    options: q.options,
    answer: q.answer,
    target: targetIds(q, idByWord, wordIds),
    explanation: q.explanation,
    distractor: q.distractorNote || '',
    hint: q.hint || ''
  };
}

function adaptWord(w, extra) {
  return {
    id: w.id,
    word: w.word,
    pos: w.pos,
    meaning: w.meaning_tr,
    synonyms: w.synonyms,
    antonyms: w.antonyms || [],
    examples: w.examples,
    // Eski arayüz alanları (geriye dönük uyumluluk)
    example: w.examples[0] ? w.examples[0].en : '',
    exampleTr: w.examples[0] ? w.examples[0].tr : '',
    forms: w.forms || wordForms(w.word),
    ...extra
  };
}

// Doğrulanmış paketi arayüz parçasına çevirir.
function adaptPack(pack, setKey, extraWordFields) {
  const idByWord = {};
  const wordIds = new Set(pack.words.map((w) => w.id));
  const words = {};
  pack.words.forEach((w) => {
    idByWord[w.word.toLowerCase()] = w.id;
    words[w.id] = adaptWord(w, extraWordFields);
  });
  const set = {
    test1: pack.tests.test1.map((q) => adaptQuestion(q, idByWord, wordIds)),
    test2: pack.tests.test2.map((q) => adaptQuestion(q, idByWord, wordIds)),
    review: pack.tests.reviewTest.map((q) => adaptQuestion(q, idByWord, wordIds))
  };
  return { words, set, wordIds: pack.words.map((w) => w.id) };
}

// ---------- Gün paketli kanallar (açılışta hepsi okunur) ----------
function buildContent(manifest, readPack, log = console) {
  const words = {};
  const exams = {};
  const sets = {};
  const report = { errors: [], warnings: [], packs: [] };

  Object.entries(manifest.exams || {}).forEach(([exam, cfg]) => {
    if (cfg.mode === 'units') return; // ünite kanalları createContentStore ile tembel yüklenir
    exams[exam] = { days: [] };
    const entries = [...(cfg.days || [])].sort((a, b) => a.day - b.day);
    for (const raw of entries) {
      const entry = { exam, day: raw.day, file: raw.file };
      let pack;
      try {
        const n = normalizePack(readPack(entry));
        pack = n.pack;
        n.problems.forEach((p) => report.errors.push(`${exam} gün ${entry.day}: ${p}`));
        if (n.problems.length) break;
      } catch (err) {
        report.errors.push(`${exam} gün ${entry.day}: ${err.message}`);
        break; // sıra bozulmasın: eksik günden sonrası yüklenmez
      }
      const { errors, warnings } = validatePack(pack, entry);
      report.warnings.push(...warnings);
      if (errors.length) {
        report.errors.push(...errors);
        break;
      }
      const setKey = `${exam}-day-${pad(pack.day, 2)}`;
      const part = adaptPack(pack, setKey);
      Object.keys(part.words).forEach((id) => {
        if (words[id]) report.warnings.push(`${exam} gün ${entry.day}: kelime id başka bir pakette de var: ${id}`);
      });
      Object.assign(words, part.words);
      sets[setKey] = part.set;
      exams[exam].days.push({
        day: pack.day,
        title: pack.title,
        dailyTarget: pack.dailyTarget || pack.words.length,
        questionSet: setKey,
        words: part.wordIds
      });
      report.packs.push(setKey);
    }
  });

  report.errors.forEach((e) => log.error('[içerik] ' + e));
  return { data: { words: { words, exams }, questions: { sets } }, report };
}

// ---------- Ünite kanalları (tembel yükleme) ----------
// readFile(relPath) -> ayrıştırılmış JSON. Sonuçlar önbelleğe alınır; her dosya en fazla bir kez okunur.
function createContentStore(manifest, readFile, log = console) {
  const unitCache = {}; // `${exam}:${n}` -> { ok, words, set, info, errors, warnings }
  const reviewCache = {};

  const unitExams = Object.entries(manifest.exams || {}).filter(([, cfg]) => cfg.mode === 'units');
  const unitEntry = (exam, n) => {
    const cfg = manifest.exams[exam];
    return cfg && cfg.mode === 'units' ? (cfg.units || []).find((u) => u.unit === n) : null;
  };

  // Arayüze giden hafif dizin: ünite listesi + küratörlü tekrar dosyaları (dosya okumadan).
  function index() {
    const out = {};
    unitExams.forEach(([exam, cfg]) => {
      out[exam] = {
        mode: 'units',
        unitSize: cfg.unitSize || 10,
        units: [...(cfg.units || [])].sort((a, b) => a.unit - b.unit).map((u) => ({ unit: u.unit, title: u.title || `Ünite ${u.unit}` })),
        reviews: (cfg.reviews || []).map((r) => ({ type: r.type, index: r.index, title: r.title || '' }))
      };
    });
    return out;
  }

  function loadUnit(exam, n) {
    const key = `${exam}:${n}`;
    if (unitCache[key]) return unitCache[key];
    const entry = unitEntry(exam, n);
    let result;
    if (!entry) {
      // İçeriğin sonu: hata değil, önbelleğe de alınmaz (ileride manifest güncellenebilir).
      return { ok: false, missing: true, errors: [], warnings: [] };
    } else {
      try {
        const { pack, problems } = normalizePack(readFile(entry.file));
        const { errors, warnings } = validatePack(pack, { exam, unit: n });
        problems.forEach((p) => errors.push(`${exam} ünite ${n}: ${p}`));
        if (errors.length) {
          result = { ok: false, errors, warnings };
        } else {
          const setKey = `${exam}-unit-${pad(n, 3)}`;
          const part = adaptPack(pack, setKey, { unit: n });
          result = {
            ok: true,
            words: part.words,
            set: part.set,
            setKey,
            info: { unit: n, title: pack.title || entry.title || `Ünite ${n}`, words: part.wordIds, questionSet: setKey },
            errors: [],
            warnings
          };
        }
      } catch (err) {
        result = { ok: false, errors: [`${exam} ünite ${n}: ${err.message}`], warnings: [] };
      }
    }
    result.errors.forEach((e) => log.error('[içerik] ' + e));
    unitCache[key] = result;
    return result;
  }

  // Arayüze gönderilecek parça: { words, sets, units: { n: info }, failed: [n], errors }
  function loadUnits(exam, nums) {
    const chunk = { words: {}, sets: {}, units: {}, failed: [], errors: [], warnings: [] };
    [...new Set(nums)].filter((n) => Number.isInteger(n) && n > 0).forEach((n) => {
      const r = loadUnit(exam, n);
      if (r.missing) return;
      chunk.warnings.push(...r.warnings);
      if (!r.ok) { chunk.failed.push(n); chunk.errors.push(...r.errors); return; }
      Object.assign(chunk.words, r.words);
      chunk.sets[r.setKey] = r.set;
      chunk.units[n] = r.info;
    });
    return chunk;
  }

  // Küratörlü haftalık/aylık tekrar dosyası. Yoksa null (arayüz dinamik test üretir).
  // Dönen yapı: { id, title, tests: { cp1: [soru], cp2: [soru] }, units: [ünite], chunk }
  function loadReview(exam, type, idx) {
    const cfg = manifest.exams[exam];
    if (!cfg || cfg.mode !== 'units') return null;
    const entry = (cfg.reviews || []).find((r) => r.type === type && r.index === idx);
    if (!entry) return null;
    const key = `${exam}:${type}:${idx}`;
    if (reviewCache[key] !== undefined) return reviewCache[key];
    let result = null;
    try {
      const raw = readFile(entry.file);
      const where = `${exam} ${type} tekrar ${idx}`;
      const problems = [];
      const t = raw.tests || {};
      const lists = { cp1: (t.checkpointTest1 || []).map((q) => normalizeQuestion(q, problems)), cp2: (t.checkpointTest2 || []).map((q) => normalizeQuestion(q, problems)) };
      const all = [...lists.cp1, ...lists.cp2];
      // Hedef kelimelerin üniteleri yüklenir (kelime kimliğinden).
      const units = [...new Set(all.flatMap((q) => (q.targetWordIds || [q.targetWordId])).map(unitOfWordId).filter(Boolean))];
      const chunk = loadUnits(exam, units);
      const wordIds = new Set(Object.keys(chunk.words));
      const idByWord = {};
      Object.values(chunk.words).forEach((w) => { idByWord[w.word.toLowerCase()] = w.id; });
      const errors = [...problems.map((p) => `${where}: ${p}`), ...chunk.errors];
      const warnings = [];
      const seen = new Set();
      Object.entries(lists).forEach(([k, list]) => {
        if (list.length !== CHECKPOINT_COUNT) errors.push(`${where}: ${k} ${list.length} soru (beklenen ${CHECKPOINT_COUNT})`);
        list.forEach((q) => {
          if (seen.has(q.id)) errors.push(`${where}: tekrarlanan soru id ${q.id}`);
          seen.add(q.id);
          validateQuestion(q, where, idByWord, wordIds, errors, warnings);
        });
      });
      if (errors.length) {
        errors.forEach((e) => log.error('[içerik] ' + e));
        result = { ok: false, errors, warnings };
      } else {
        result = {
          ok: true,
          id: raw.reviewId || `${exam.toLowerCase()}-${type}-${idx}`,
          title: raw.title || entry.title || '',
          tests: { cp1: lists.cp1.map((q) => adaptQuestion(q, idByWord, wordIds)), cp2: lists.cp2.map((q) => adaptQuestion(q, idByWord, wordIds)) },
          units,
          chunk,
          warnings
        };
      }
    } catch (err) {
      log.error(`[içerik] ${exam} ${type} tekrar ${idx}: ${err.message}`);
      result = { ok: false, errors: [err.message], warnings: [] };
    }
    reviewCache[key] = result;
    return result;
  }

  return { index, loadUnits, loadReview, unitEntry };
}

module.exports = {
  buildContent, createContentStore, validatePack, normalizePack, unitOfWordId, wordForms, TYPE_LABELS, CHECKPOINT_COUNT
};
