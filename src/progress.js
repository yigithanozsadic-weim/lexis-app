// İlerleme kaydını mevcut içerikle uyumlu tutar (içerik değiştiğinde uygulama çökmesin).
//
// - Günlük hedef yalnızca izin verilen seçeneklerden biri olabilir (10 / 20).
// - Zor Kelimelerim: eski sürümlerde kelime kimliği kelimenin kendisiydi ("mitigate");
//   bunlar yeni paket kimliklerine ("ydt-d01-w10") çevrilir. Bulunamayanlar listeden çıkarılır.
// - Yarım kalan oturumdaki sorular artık o günün paketinde yoksa (gün içeriği değişmişse)
//   oturum sıfırlanır; kullanıcı o günü baştan başlar. Tamamlanan gün sayısı korunur.

// Eski (V1 demo) kelimeler artık YDT paketinde; eski kimlikler önce orada aranır.
const LEGACY_WORD_EXAM_PREFIX = 'ydt-';

// 1.0.2 öncesi paketlerin kelime kimlikleri (YDS Gün 1 ilk sürümü + YDT demo). Bu kelime yeni
// içerikte aynı sınavda hâlâ varsa Zor Kelimelerim kaydı yeni kimliğe taşınır, yoksa çıkarılır.
const RETIRED_WORD_IDS = {
  'yds-d01-w01': 'mitigate', 'yds-d01-w02': 'exacerbate', 'yds-d01-w03': 'corroborate',
  'yds-d01-w04': 'unprecedented', 'yds-d01-w05': 'ambiguous', 'yds-d01-w06': 'ubiquitous',
  'yds-d01-w07': 'viable', 'yds-d01-w08': 'detrimental', 'yds-d01-w09': 'constrain',
  'yds-d01-w10': 'proliferate',
  'ydt-d01-w01': 'abundant', 'ydt-d01-w02': 'alleviate', 'ydt-d01-w03': 'ambiguous',
  'ydt-d01-w04': 'consequence', 'ydt-d01-w05': 'deteriorate', 'ydt-d01-w06': 'discrepancy',
  'ydt-d01-w07': 'enhance', 'ydt-d01-w08': 'feasible', 'ydt-d01-w09': 'hinder',
  'ydt-d01-w10': 'mitigate'
};

function findRetired(id, words) {
  const text = RETIRED_WORD_IDS[id];
  if (!text) return null;
  const prefix = id.slice(0, 4); // 'yds-' / 'ydt-'
  const match = Object.values(words).find((w) => w.id.startsWith(prefix) && w.word.toLowerCase() === text);
  return match ? match.id : null;
}

function sanitizeDailyGoal(value, options, fallback) {
  return options.includes(value) ? value : fallback;
}

function migrateProgress(progress, data, { dailyGoalOptions, defaultDailyGoal }) {
  if (!progress || typeof progress !== 'object') return { progress, changed: false, notes: [] };
  const notes = [];
  const words = data.words.words;
  const before = JSON.stringify(progress);

  progress.dailyGoal = sanitizeDailyGoal(progress.dailyGoal, dailyGoalOptions, defaultDailyGoal);

  const mapped = [];
  (progress.hardWords || []).forEach((id) => {
    let target = words[id] ? id : null;
    if (!target && RETIRED_WORD_IDS[id]) {
      target = findRetired(id, words);
    } else if (!target) {
      const matches = Object.values(words).filter((w) => w.word.toLowerCase() === String(id).toLowerCase());
      const preferred = matches.find((w) => w.id.startsWith(LEGACY_WORD_EXAM_PREFIX)) || matches[0];
      if (preferred) target = preferred.id;
    }
    if (target && !mapped.includes(target)) mapped.push(target);
    else if (!target) notes.push(`Zor Kelimelerim'den çıkarıldı (içerikte yok): ${id}`);
  });
  progress.hardWords = mapped;

  Object.entries(progress.exams || {}).forEach(([exam, st]) => {
    if (!st) return;
    const cfg = data.words.exams[exam];
    const unitMode = cfg && cfg.mode === 'units';
    // Ünite kanalı: ilerleme tamamlanan ünite sayısıyla tutulur. Eski kayıtlarda gün = ünite (10 kelime/gün).
    if (unitMode && !Number.isInteger(st.unitIndex)) st.unitIndex = Number(st.dayIndex) || 0;
    const sess = st.session;
    if (!sess) return;
    let set = null;
    let wordCount = 0;
    if (unitMode) {
      if (!Array.isArray(sess.units)) sess.units = [(Number(sess.dayIndex) || 0) + 1];
      const infos = sess.units.map((n) => cfg.unitData && cfg.unitData[n]);
      if (infos.length && infos.every(Boolean)) {
        set = { ids: new Set(infos.flatMap((u) => ['test1', 'test2', 'review'].flatMap((k) => data.questions.sets[u.questionSet][k].map((q) => q.id)))) };
        wordCount = infos.reduce((n, u) => n + u.words.length, 0);
      }
    } else {
      const day = cfg && cfg.days && cfg.days[sess.dayIndex];
      const s = day && data.questions.sets[day.questionSet];
      if (s) {
        set = { ids: new Set(['test1', 'test2', 'review'].flatMap((k) => s[k].map((q) => q.id))) };
        wordCount = day.words.length;
      }
    }
    let valid = !!set;
    if (valid) {
      valid = Object.values(sess.tests || {}).every((t) => t.ids.every((id) => set.ids.has(id)));
      if (sess.cardIndex >= wordCount) sess.cardIndex = 0;
    }
    if (!valid) {
      st.session = null;
      notes.push(`${exam}: gün içeriği değiştiği için yarım kalan çalışma sıfırlandı`);
    }
  });

  return { progress, changed: JSON.stringify(progress) !== before, notes };
}

// Ünite kanalında açılışta yüklenmesi gereken üniteler: sıradaki gün (10 ve 20 kelime modu için),
// yarım kalan gün/tekrar ve Zor Kelimelerim'deki kelimelerin üniteleri.
function neededUnits(progress, exam, unitOfWordId, unitCount) {
  const out = new Set();
  const st = progress && progress.exams && progress.exams[exam];
  const base = st ? (Number.isInteger(st.unitIndex) ? st.unitIndex : Number(st.dayIndex) || 0) : 0;
  out.add(base + 1);
  out.add(base + 2);
  if (st && st.session) (Array.isArray(st.session.units) ? st.session.units : [(Number(st.session.dayIndex) || 0) + 1]).forEach((n) => out.add(n));
  if (st && st.reviewSession && Array.isArray(st.reviewSession.units)) st.reviewSession.units.forEach((n) => out.add(n));
  const prefix = exam.toLowerCase() + '-';
  ((progress && progress.hardWords) || []).forEach((id) => {
    if (!String(id).startsWith(prefix)) return;
    if (RETIRED_WORD_IDS[id]) {
      // 1.0.2 öncesi kimlik: kelime hangi ünitede olduğu bilinmediği için ilk üniteler taranır.
      for (let n = 1; n <= Math.min(unitCount, 10); n++) out.add(n);
      return;
    }
    const u = unitOfWordId(id);
    if (u) out.add(u);
  });
  return [...out].filter((n) => n >= 1 && n <= unitCount);
}

module.exports = { migrateProgress, sanitizeDailyGoal, neededUnits };
