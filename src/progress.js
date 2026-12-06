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
    const sess = st && st.session;
    if (!sess) return;
    const cfg = data.words.exams[exam];
    const day = cfg && cfg.days[sess.dayIndex];
    const set = day && data.questions.sets[day.questionSet];
    let valid = !!set;
    if (valid) {
      const ids = new Set(['test1', 'test2', 'review'].flatMap((k) => set[k].map((q) => q.id)));
      valid = Object.values(sess.tests || {}).every((t) => t.ids.every((id) => ids.has(id)));
      if (sess.cardIndex >= day.words.length) sess.cardIndex = 0;
    }
    if (!valid) {
      st.session = null;
      notes.push(`${exam}: gün içeriği değiştiği için yarım kalan çalışma sıfırlandı`);
    }
  });

  return { progress, changed: JSON.stringify(progress) !== before, notes };
}

module.exports = { migrateProgress, sanitizeDailyGoal };
