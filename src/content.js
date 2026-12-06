// İçerik katmanı: manifest + gün paketleri (day-01, day-02, ...) -> arayüzün kullandığı iç yapı.
//
// Gün paketi biçimi (data/days/<sınav>/day-XX.json):
//   { day, exam, title, dailyTarget, words: [...], tests: { test1: [25], test2: [25], reviewTest: [>=10] } }
// Manifest (data/manifest.json):
//   { schemaVersion, contentVersion, dailyGoalOptions, exams: { YDS: { days: [{ day, file, dailyTarget }] } } }
//
// buildContent paketlerin nereden geldiğini bilmez (yerel dosya veya ileride uzak sunucu);
// sadece readPack(entry) fonksiyonunu çağırır.

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const TYPE_LABELS = {
  vocabulary: 'Kelime Bilgisi',
  sentence_completion: 'Cümle Tamamlama',
  context_cloze: 'Bağlamda Kelime',
  synonym_context: 'Eş Anlam',
  exam_mini: 'Sınav Tipi'
};

// Sorunun hedef kelime kimlikleri. targetWordId(s) varsa doğrudan kullanılır,
// yoksa (eski paketler) targetWord(s) metni paketteki kelimeyle eşleştirilir.
function targetIds(q, idByWord, wordIds) {
  const direct = q.targetWordIds || (q.targetWordId ? [q.targetWordId] : null);
  if (direct) return direct.map((id) => (wordIds.has(id) ? id : null));
  const texts = q.targetWords || (q.targetWord ? [q.targetWord] : []);
  return texts.map((t) => idByWord[String(t).toLowerCase()] || null);
}
const REQUIRED_COUNTS = { test1: 25, test2: 25 };
const MIN_REVIEW = 10;

// Soru metninde/şıklarda kelimenin çekimli hallerini yakalamak için basit biçimler.
function wordForms(word) {
  const w = word.toLowerCase();
  const stem = w.replace(/e$/, '');
  return [...new Set([w, w + 's', w + 'es', w + 'd', w + 'ed', stem + 'ing', w + 'ly', stem + 'ion', stem + 'ions'])];
}

function validatePack(pack, entry) {
  const errors = [];
  const warnings = [];
  const where = `${entry.exam || pack.exam} gün ${entry.day}`;

  if (!pack || typeof pack !== 'object') return { errors: [`${where}: paket okunamadı`], warnings };
  if (pack.day !== entry.day) errors.push(`${where}: paket içindeki gün (${pack.day}) manifestle uyuşmuyor`);
  if (pack.exam && entry.exam && pack.exam !== entry.exam) errors.push(`${where}: paket sınavı (${pack.exam}) manifestle uyuşmuyor`);
  if (!Array.isArray(pack.words) || !pack.words.length) errors.push(`${where}: kelime listesi boş`);

  const byWord = {};
  const idByWord = {};
  const wordIds = new Set();
  (pack.words || []).forEach((w) => {
    if (!w.id || !w.word || !w.meaning_tr || !Array.isArray(w.synonyms) || !w.example_en || !w.example_tr) {
      errors.push(`${where}: eksik kelime alanı (${w.id || w.word || '?'})`);
    }
    if (wordIds.has(w.id)) errors.push(`${where}: tekrarlanan kelime id ${w.id}`);
    wordIds.add(w.id);
    byWord[String(w.word).toLowerCase()] = w;
    idByWord[String(w.word).toLowerCase()] = w.id;
  });
  if (pack.dailyTarget && pack.words && pack.words.length !== pack.dailyTarget) {
    errors.push(`${where}: dailyTarget ${pack.dailyTarget} ama ${pack.words.length} kelime var`);
  }

  const tests = pack.tests || {};
  const sections = { test1: tests.test1, test2: tests.test2, reviewTest: tests.reviewTest };
  const seen = new Set();
  Object.entries(sections).forEach(([key, list]) => {
    if (!Array.isArray(list)) return errors.push(`${where}: ${key} yok`);
    if (REQUIRED_COUNTS[key] && list.length !== REQUIRED_COUNTS[key]) errors.push(`${where}: ${key} ${list.length} soru (beklenen ${REQUIRED_COUNTS[key]})`);
    if (key === 'reviewTest' && list.length < MIN_REVIEW) errors.push(`${where}: reviewTest ${list.length} soru (en az ${MIN_REVIEW})`);
    const covered = new Set();
    list.forEach((q) => {
      const id = q.id || '?';
      if (seen.has(id)) errors.push(`${where}: tekrarlanan soru id ${id}`);
      seen.add(id);
      if (!q.stem || !q.explanation) errors.push(`${where}: ${id} eksik alan`);
      if (!q.options || LETTERS.some((l) => !q.options[l])) errors.push(`${where}: ${id} A-E şıkları eksik`);
      if (!LETTERS.includes(q.answer)) errors.push(`${where}: ${id} geçersiz cevap`);
      if (!TYPE_LABELS[q.type]) errors.push(`${where}: ${id} bilinmeyen soru tipi '${q.type}'`);
      const targets = targetIds(q, idByWord, wordIds);
      if (!targets.length) errors.push(`${where}: ${id} hedef kelime yok`);
      targets.forEach((t) => {
        if (!t) errors.push(`${where}: ${id} hedef kelime pakette yok: ${q.targetWordId || q.targetWord}`);
        else covered.add(t);
      });
      // YDS standardı uyarıları (paketi engellemez)
      const blanks = (String(q.stem).match(/----/g) || []).length;
      if (blanks !== 1) warnings.push(`${where}: ${id} ${blanks} boşluk içeriyor (standart: tek boşluk)`);
      if (/closest in meaning/i.test(q.stem)) warnings.push(`${where}: ${id} 'closest in meaning' kalıbı`);
      if (q.options && LETTERS.some((l) => String(q.options[l]).includes(' / '))) warnings.push(`${where}: ${id} ikili (A / B) şık içeriyor`);
    });
    const dist = {};
    list.forEach((q) => { dist[q.answer] = (dist[q.answer] || 0) + 1; });
    const unused = LETTERS.filter((l) => !dist[l]);
    if (list.length >= 10 && unused.length) warnings.push(`${where}: ${key} içinde doğru cevap hiç ${unused.join(', ')} değil (dağılım ${JSON.stringify(dist)})`);
    if (key !== 'reviewTest') {
      const missing = Object.keys(byWord).filter((w) => !covered.has(idByWord[w]));
      if (missing.length) warnings.push(`${where}: ${key} şu kelimeleri hedeflemiyor: ${missing.join(', ')}`);
    }
  });
  return { errors, warnings };
}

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
    distractor: q.distractorNote || ''
  };
}

function buildContent(manifest, readPack, log = console) {
  const words = {};
  const exams = {};
  const sets = {};
  const report = { errors: [], warnings: [], packs: [] };

  Object.entries(manifest.exams || {}).forEach(([exam, cfg]) => {
    exams[exam] = { days: [] };
    const entries = [...(cfg.days || [])].sort((a, b) => a.day - b.day);
    for (const raw of entries) {
      const entry = { ...raw, exam };
      let pack;
      try {
        pack = readPack(entry);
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
      const idByWord = {};
      const wordIds = new Set(pack.words.map((w) => w.id));
      pack.words.forEach((w) => {
        if (words[w.id]) report.warnings.push(`${exam} gün ${entry.day}: kelime id başka bir pakette de var: ${w.id}`);
        idByWord[w.word.toLowerCase()] = w.id;
        words[w.id] = {
          id: w.id,
          word: w.word,
          pos: w.pos,
          meaning: w.meaning_tr,
          synonyms: w.synonyms,
          example: w.example_en,
          exampleTr: w.example_tr,
          forms: w.forms || wordForms(w.word)
        };
      });
      const setKey = `${exam}-day-${String(pack.day).padStart(2, '0')}`;
      sets[setKey] = {
        test1: pack.tests.test1.map((q) => adaptQuestion(q, idByWord, wordIds)),
        test2: pack.tests.test2.map((q) => adaptQuestion(q, idByWord, wordIds)),
        review: pack.tests.reviewTest.map((q) => adaptQuestion(q, idByWord, wordIds))
      };
      exams[exam].days.push({
        day: pack.day,
        title: pack.title,
        dailyTarget: pack.dailyTarget || pack.words.length,
        questionSet: setKey,
        words: pack.words.map((w) => w.id)
      });
      report.packs.push(setKey);
    }
  });

  report.errors.forEach((e) => log.error('[içerik] ' + e));
  return { data: { words: { words, exams }, questions: { sets } }, report };
}

module.exports = { buildContent, validatePack, wordForms, TYPE_LABELS };
