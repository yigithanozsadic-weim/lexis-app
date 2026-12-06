// Çalışma mantığı: ilerleme modeli, puanlama, zayıf kelime analizi, tekrar testi seçimi.
// Arayüzden bağımsızdır; app.js bunu kullanır.
(function () {
  const STAGES = ['flashcards', 'test1', 'result1', 'test2', 'result2', 'review', 'result3'];
  const LETTERS = ['A', 'B', 'C', 'D', 'E'];
  const REVIEW_COUNT = 10;

  function defaultProgress(dailyGoal) {
    return { version: 1, exam: null, dailyGoal, hardWords: [], exams: {} };
  }

  function examState(progress, exam) {
    if (!progress.exams[exam]) progress.exams[exam] = { dayIndex: 0, session: null, history: [] };
    return progress.exams[exam];
  }

  // Günler takvime değil tamamlanan sete bağlıdır: araya gün girse de kaldığı yerden devam eder.
  function currentDay(data, progress) {
    const exam = data.words.exams[progress.exam];
    if (!exam) return null;
    return exam.days[examState(progress, progress.exam).dayIndex] || null;
  }

  function dayWords(data, day, goal) {
    return day.words.slice(0, goal).map((id) => data.words.words[id]).filter(Boolean);
  }

  function questionSet(data, day) {
    return data.questions.sets[day.questionSet];
  }

  function newSession(dayIndex) {
    return { dayIndex, stage: 'flashcards', cardIndex: 0, tests: {}, startedAt: new Date().toISOString() };
  }

  function startTest(session, key, ids) {
    session.tests[key] = { ids, answers: {}, current: 0, finished: false };
  }

  function questionMap(set) {
    const map = {};
    ['test1', 'test2', 'review'].forEach((k) => set[k].forEach((q) => { map[q.id] = q; }));
    return map;
  }

  function score(test, qmap) {
    let correct = 0, wrong = 0, empty = 0;
    test.ids.forEach((id) => {
      const a = test.answers[id];
      if (!a) empty++;
      else if (a === qmap[id].answer) correct++;
      else wrong++;
    });
    const total = test.ids.length;
    return { correct, wrong, empty, total, percent: Math.round((correct / total) * 100) };
  }

  function missedIds(test, qmap) {
    return test.ids.filter((id) => test.answers[id] !== qmap[id].answer);
  }

  // Soru metninde veya şıklarda geçen hedef kelimeleri (çekimli halleriyle) bulur.
  function mentionedWords(q, wordsMap, candidateIds) {
    const hay = (q.text + ' ' + Object.values(q.options).join(' ')).toLowerCase();
    return candidateIds.filter((id) => {
      const w = wordsMap[id];
      const forms = (w.forms && w.forms.length ? w.forms : [w.word]).map((f) => f.toLowerCase());
      return forms.some((f) => new RegExp('\\b' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(hay));
    });
  }

  // Zayıf kelime ağırlıkları: 2. testte hâlâ yanlış > 1. testte yanlış > zor kelime listesi.
  function weakWeights(session, qmap, dayWordIds, hardWords) {
    const weights = {};
    const add = (id, w) => { if (dayWordIds.includes(id)) weights[id] = (weights[id] || 0) + w; };
    ['test1', 'test2'].forEach((key) => {
      const t = session.tests[key];
      if (!t) return;
      const w = key === 'test2' ? 3 : 2;
      missedIds(t, qmap).forEach((qid) => qmap[qid].target.forEach((id) => add(id, w)));
    });
    hardWords.forEach((id) => add(id, 1));
    return weights;
  }

  function selectReview(pool, weights, wordsMap, dayWordIds) {
    const scored = pool.map((q, index) => {
      const mentioned = mentionedWords(q, wordsMap, dayWordIds);
      let s = 0;
      q.target.forEach((id) => { s += (weights[id] || 0) * 2; });
      mentioned.forEach((id) => { if (!q.target.includes(id)) s += weights[id] || 0; });
      return { q, s, index };
    });
    scored.sort((a, b) => b.s - a.s || a.index - b.index);
    const picked = scored.slice(0, REVIEW_COUNT);
    // Sınavdaki sırayı korumak için seçilenleri havuz sırasına göre diz.
    picked.sort((a, b) => a.index - b.index);
    return picked.map((x) => x.q.id);
  }

  function weakWordList(weights) {
    return Object.keys(weights).sort((a, b) => weights[b] - weights[a]);
  }

  function completeDay(progress, session, qmap) {
    const st = examState(progress, progress.exam);
    const summary = {};
    ['test1', 'test2', 'review'].forEach((k) => {
      if (session.tests[k]) summary[k] = score(session.tests[k], qmap);
    });
    st.history.push({ day: session.dayIndex + 1, completedAt: new Date().toISOString(), scores: summary });
    st.dayIndex = session.dayIndex + 1;
    st.session = null;
  }

  window.Study = {
    STAGES, LETTERS, REVIEW_COUNT,
    defaultProgress, examState, currentDay, dayWords, questionSet, newSession, startTest,
    questionMap, score, missedIds, mentionedWords, weakWeights, selectReview, weakWordList, completeDay
  };
})();
