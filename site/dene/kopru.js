// Deneme köprüsü: uygulamanın beklediği window.lexis arayüzü. İçerik icerik.js'ten gelir;
// ağ isteği yapmaz, ilerlemeyi yalnız bellekte tutar (sayfa yenilenince deneme baştan başlar).
(() => {
  const D = window.LEXIS_DENE;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const none = { words: {}, sets: {}, units: {}, failed: [], errors: [] };
  window.lexisDene = { progress: null };
  window.lexis = {
    init: async () => ({
      data: copy(D.data),
      license: { activated: true, keyHint: 'DENEME', activatedAt: new Date().toISOString() },
      progress: { version: 1, exam: 'YDS', dailyGoal: 10, hardWords: [], exams: {} },
      dailyGoal: 10, dailyGoalOptions: [10, 20], version: D.version, contentVersion: 'dene'
    }),
    saveProgress: async (p) => { window.lexisDene.progress = p; return { ok: true }; },
    loadUnits: async () => copy(none),
    loadReview: async () => null,
    loadGloss: async () => copy(D.gloss),
    activate: async () => ({ ok: false, message: '' }),
    getUpdate: async () => ({ phase: 'idle', notice: null }),
    installUpdate: async () => ({ ok: false }),
    onUpdate: () => {}
  };
})();
