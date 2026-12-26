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
    const st = progress.exams[exam];
    if (!Array.isArray(st.history)) st.history = [];
    return st;
  }

  // ---------- Ünite kanalı (YDS) ----------
  // Gün N: 10 kelime modunda 1 ünite, 20 kelime modunda ardışık 2 ünite. İlerleme tamamlanan ünite
  // sayısıyla (unitIndex) tutulur; mod değişse de ünite atlanmaz veya tekrar edilmez.
  const isUnitExam = (data, exam) => !!(data.words.exams[exam] && data.words.exams[exam].mode === 'units');

  function unitIndexOf(st) {
    if (!Number.isInteger(st.unitIndex)) st.unitIndex = Number(st.dayIndex) || 0;
    return st.unitIndex;
  }

  function unitExists(data, exam, n) {
    return data.words.exams[exam].units.some((u) => u.unit === n);
  }

  // Sıradaki günün üniteleri (yarım kalan gün varsa onunkiler). Boş dizi: içerik bitti.
  function plannedUnits(data, progress, goal) {
    const exam = progress.exam;
    const st = examState(progress, exam);
    if (st.session && Array.isArray(st.session.units)) return st.session.units;
    const base = unitIndexOf(st);
    const count = goal === 20 ? 2 : 1;
    const out = [];
    for (let n = base + 1; n <= base + count; n++) if (unitExists(data, exam, n)) out.push(n);
    return out;
  }

  // Bir listeden n soru seçer: önce her kelimeyi en az bir kez kapsar, sonra sıradakilerle tamamlar; sıra korunur.
  function pickCovering(list, n) {
    const chosen = new Set();
    const seen = new Set();
    list.forEach((q, i) => {
      if (chosen.size < n && q.target.some((t) => !seen.has(t))) { chosen.add(i); q.target.forEach((t) => seen.add(t)); }
    });
    for (let i = 0; i < list.length && chosen.size < n; i++) chosen.add(i);
    return [...chosen].sort((a, b) => a - b).map((i) => list[i]);
  }

  // 20 kelime modu: iki ünitenin havuzundan dengeli seçim (25 = 13 + 12; 2. testte 12 + 13), tekrar havuzu birleşik.
  function combinedSet(data, exam, units) {
    const key = `${exam}-units-${units.join('-')}`;
    if (data.questions.sets[key]) return key;
    const parts = units.map((n) => data.questions.sets[data.words.exams[exam].unitData[n].questionSet]);
    const [a, b] = parts;
    data.questions.sets[key] = {
      test1: [...pickCovering(a.test1, 13), ...pickCovering(b.test1, 12)],
      test2: [...pickCovering(a.test2, 12), ...pickCovering(b.test2, 13)],
      review: [...a.review, ...b.review]
    };
    return key;
  }

  // Günler takvime değil tamamlanan sete bağlıdır: araya gün girse de kaldığı yerden devam eder.
  // Ünite kanalında dönen gün: { day, dayNo, units, title, words, questionSet } ya da { loading: true, units }.
  function currentDay(data, progress, goal) {
    const exam = data.words.exams[progress.exam];
    if (!exam) return null;
    const st = examState(progress, progress.exam);
    if (!isUnitExam(data, progress.exam)) return exam.days[st.dayIndex] || null;
    const units = plannedUnits(data, progress, goal);
    if (!units.length) return null;
    if (units.some((n) => !exam.unitData[n])) return { loading: true, units };
    const infos = units.map((n) => exam.unitData[n]);
    const dayNo = st.session && st.session.dayNo ? st.session.dayNo : st.history.length + 1;
    return {
      day: dayNo,
      dayNo,
      units,
      title: infos.map((u) => u.title).join(' · '),
      words: infos.flatMap((u) => u.words),
      questionSet: units.length === 1 ? infos[0].questionSet : combinedSet(data, progress.exam, units)
    };
  }

  function dayWords(data, day, goal) {
    return day.words.slice(0, goal).map((id) => data.words.words[id]).filter(Boolean);
  }

  function questionSet(data, day) {
    return data.questions.sets[day.questionSet];
  }

  // extra (ünite kanalı): { units, dayNo }
  function newSession(dayIndex, extra) {
    return { dayIndex, stage: 'flashcards', cardIndex: 0, tests: {}, startedAt: new Date().toISOString(), ...(extra || {}) };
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

  function completeDay(progress, session, qmap, wordCount) {
    const st = examState(progress, progress.exam);
    const summary = {};
    const missed = new Set();
    ['test1', 'test2', 'review'].forEach((k) => {
      if (!session.tests[k]) return;
      summary[k] = score(session.tests[k], qmap);
      missedIds(session.tests[k], qmap).forEach((id) => qmap[id].target.forEach((w) => missed.add(w)));
    });
    const entry = { day: session.dayIndex + 1, completedAt: new Date().toISOString(), scores: summary };
    if (Array.isArray(session.units)) {
      // Ünite kanalı: dayIndex eski sürümlerle uyum için tamamlanan ünite sayısına eşit tutulur.
      entry.day = session.dayNo || st.history.length + 1;
      entry.units = session.units.slice();
      entry.wordCount = wordCount;
      entry.missed = [...missed];
      st.unitIndex = unitIndexOf(st) + session.units.length;
      st.dayIndex = st.unitIndex;
    } else {
      st.dayIndex = session.dayIndex + 1;
    }
    st.history.push(entry);
    st.session = null;
  }

  // ---------- Haftalık / Aylık Genel Tekrar ----------
  // Haftalık: son haftalık tekrardan bu yana 7 çalışma günü tamamlanınca açılır (içerik bittiyse
  // tamamlanan günlerle daha erken açılır). Aylık: son aylık tekrardan bu yana 30 gün. Aylık öncelikli.
  const REVIEW_RULES = { weekly: 7, monthly: 30 };
  const CHECKPOINT_SIZE = 25;
  const REVIEW_LABELS = { weekly: 'Haftalık', monthly: 'Aylık' };

  function reviewState(st) {
    if (!st.reviews) st.reviews = { weeklyDone: 0, monthlyDone: 0, lastWeeklyAt: 0, lastMonthlyAt: 0, log: [] };
    return st.reviews;
  }

  // Bekleyen tekrar: { type, index, fromDay, toDay } ya da null.
  function pendingReview(data, progress, goal) {
    if (!isUnitExam(data, progress.exam)) return null;
    const st = examState(progress, progress.exam);
    if (st.reviewSession) return st.reviewSession;
    if (st.session) return null; // yarım kalan gün önce bitirilir
    const rv = reviewState(st);
    const days = st.history.length;
    const sinceMonth = days - rv.lastMonthlyAt;
    if (sinceMonth >= REVIEW_RULES.monthly) return { type: 'monthly', index: rv.monthlyDone + 1, fromDay: rv.lastMonthlyAt + 1, toDay: days };
    const sinceWeek = days - rv.lastWeeklyAt;
    const contentFinished = plannedUnits(data, progress, goal).length === 0;
    // İçerik bittiyse erken haftalık tekrar; ancak bu günler az önce aylık tekrarda kapsandıysa açılmaz.
    const earlyWeekly = sinceWeek > 0 && contentFinished && days > rv.lastMonthlyAt;
    if (sinceWeek >= REVIEW_RULES.weekly || earlyWeekly) {
      return { type: 'weekly', index: rv.weeklyDone + 1, fromDay: rv.lastWeeklyAt + 1, toDay: days };
    }
    return null;
  }

  // Tekrarın kapsadığı üniteler ve o günlerde yanlış yapılan kelimeler (eski kayıtlarda gün = ünite).
  function reviewScope(st, fromDay, toDay) {
    const units = new Set();
    const missed = new Set();
    st.history.slice(fromDay - 1, toDay).forEach((h) => {
      (Array.isArray(h.units) ? h.units : [h.day]).forEach((n) => units.add(n));
      (h.missed || []).forEach((w) => missed.add(w));
    });
    return { units: [...units].sort((a, b) => a - b), missed: [...missed] };
  }

  // Küratörlü dosya yoksa: kapsanan ünitelerin tüm sorularından 2 x 25 tekrar etmeyen soru.
  // Zor Kelimelerim ve o günlerde yanlış yapılan kelimeler önce ve iki kez seçilir; sonra diğer kelimeler sırayla.
  function buildDynamicCheckpoints(data, exam, units, priorityWords) {
    const byWord = {};
    const order = [];
    units.forEach((n) => {
      const info = data.words.exams[exam].unitData[n];
      const set = data.questions.sets[info.questionSet];
      info.words.forEach((w) => { if (!byWord[w]) { byWord[w] = []; order.push(w); } });
      ['review', 'test2', 'test1'].forEach((k) => set[k].forEach((q) => { const w = q.target[0]; if (byWord[w]) byWord[w].push(q.id); }));
    });
    const prio = order.filter((w) => priorityWords.includes(w));
    const rest = order.filter((w) => !priorityWords.includes(w));
    const used = new Set();
    const picked = [];
    const take = (w) => {
      const id = (byWord[w] || []).find((q) => !used.has(q));
      if (id && picked.length < CHECKPOINT_SIZE * 2) { used.add(id); picked.push(id); return true; }
      return false;
    };
    // 1. tur: öncelikli kelimeler iki kez, diğerleri bir kez; sonra herkes sırayla, havuz bitene kadar.
    prio.forEach((w) => { take(w); take(w); });
    rest.forEach((w) => take(w));
    let progressMade = true;
    while (picked.length < CHECKPOINT_SIZE * 2 && progressMade) {
      progressMade = false;
      [...prio, ...rest].forEach((w) => { if (take(w)) progressMade = true; });
    }
    // Dengeli dağıtım: sırayla 1. ve 2. teste.
    const cp1 = picked.filter((_, i) => i % 2 === 0);
    const cp2 = picked.filter((_, i) => i % 2 === 1);
    return { cp1, cp2 };
  }

  function newReviewSession(pending, scope, source, tests) {
    return {
      type: pending.type, index: pending.index, fromDay: pending.fromDay, toDay: pending.toDay,
      units: scope.units, source, stage: 'overview', tests: {
        cp1: { ids: tests.cp1, answers: {}, current: 0, finished: false },
        cp2: { ids: tests.cp2, answers: {}, current: 0, finished: false }
      }, startedAt: new Date().toISOString()
    };
  }

  function completeReview(progress, qmap, skipped) {
    const st = examState(progress, progress.exam);
    const rs = st.reviewSession;
    const rv = reviewState(st);
    const scores = {};
    if (!skipped) ['cp1', 'cp2'].forEach((k) => { if (rs.tests[k].finished) scores[k] = score(rs.tests[k], qmap); });
    if (rs.type === 'monthly') { rv.monthlyDone = rs.index; rv.lastMonthlyAt = rs.toDay; }
    else { rv.weeklyDone = rs.index; rv.lastWeeklyAt = rs.toDay; }
    rv.log.push({ type: rs.type, index: rs.index, fromDay: rs.fromDay, toDay: rs.toDay, source: rs.source, skipped: !!skipped, completedAt: new Date().toISOString(), scores });
    st.reviewSession = null;
  }

  // ---------- Serbest karışık test ----------
  // Yalnız tamamlanan ünitelerin / günlerin sorularından kurulur; günlük akışı ve seriyi etkilemez.
  // Kayıt: examState.free = { session, recent, solved, log }. Eski sürümler bu alanı görmezden gelir ve korur.
  const FREE_SIZES = [10, 25, 50];
  const FREE_RECENT_UNITS = 5;
  const FREE_KEEP = { recent: 200, log: 50 };

  function freeState(st) {
    const f = st.free && typeof st.free === 'object' ? st.free : (st.free = {});
    if (!Array.isArray(f.recent)) f.recent = [];
    if (!Array.isArray(f.log)) f.log = [];
    if (!Number.isFinite(f.solved)) f.solved = 0;
    if (!f.session) f.session = null;
    return f;
  }

  // Tamamlanan ünite (ya da gün paketli kanalda gün) numaraları.
  function completedGroups(data, progress) {
    const st = examState(progress, progress.exam);
    const cfg = data.words.exams[progress.exam];
    if (!cfg) return [];
    if (isUnitExam(data, progress.exam)) return cfg.units.map((u) => u.unit).filter((n) => n <= unitIndexOf(st));
    return (cfg.days || []).slice(0, Number(st.dayIndex) || 0).map((_, i) => i + 1);
  }

  function groupSet(data, exam, n) {
    const cfg = data.words.exams[exam];
    const g = isUnitExam(data, exam) ? (cfg.unitData || {})[n] : (cfg.days || [])[n - 1];
    return g ? data.questions.sets[g.questionSet] || null : null;
  }

  // Verilen ünitelerin soruları: { qmap, unitOf: soru -> ünite, byWord: kelime -> [soru kimliği] }.
  function freePool(data, exam, groups, onlyWords) {
    const qmap = {}; const unitOf = {}; const byWord = {};
    groups.forEach((n) => {
      const set = groupSet(data, exam, n);
      if (!set) return;
      Object.values(questionMap(set)).forEach((q) => {
        const w = q.target.find((t) => data.words.words[t] && (!onlyWords || onlyWords.includes(t)));
        if (!w) return;
        qmap[q.id] = q; unitOf[q.id] = n;
        (byWord[w] = byWord[w] || []).push(q.id);
      });
    });
    return { qmap, unitOf, byWord };
  }

  function freeGroups(data, progress, scope) {
    const all = completedGroups(data, progress);
    return scope === 'recent' ? all.slice(-FREE_RECENT_UNITS) : all;
  }

  function shuffle(list, rng) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // Aynı kelime art arda gelmez, aynı cevap harfi en çok 2 kez üst üste gelir (havuz izin verdiği sürece).
  // Sırada en çok sorusu kalan kelime öne alınır; yoksa sona aynı kelimenin soruları yığılabilir.
  function spreadFree(ids, qmap, wordOf) {
    const left = ids.slice();
    const out = [];
    while (left.length) {
      const prev = out[out.length - 1];
      const two = out.length > 1 && qmap[prev].answer === qmap[out[out.length - 2]].answer ? qmap[prev].answer : null;
      const count = {};
      left.forEach((id) => { count[wordOf[id]] = (count[wordOf[id]] || 0) + 1; });
      const other = left.filter((id) => !prev || wordOf[id] !== wordOf[prev]);
      const base = other.length ? other : left;
      const max = Math.max(...base.map((id) => count[wordOf[id]]));
      const must = max * 2 > left.length ? base.filter((id) => count[wordOf[id]] === max) : base;
      const pick = must.find((id) => qmap[id].answer !== two) || must[0];
      out.push(pick);
      left.splice(left.indexOf(pick), 1);
    }
    return out;
  }

  // Önce hiç sorulmamış ya da en uzun süredir sorulmamış kelimeler; bir kelimenin ikinci sorusu
  // ancak her kelimeden bir soru alındıktan sonra gelir.
  function pickFree(pool, count, recent, rng) {
    const random = rng || Math.random;
    const age = {};
    recent.forEach((id, i) => { age[id] = i + 1; });
    const wordOf = {};
    const words = shuffle(Object.keys(pool.byWord), random).map((w) => {
      const ids = shuffle(pool.byWord[w], random).sort((a, b) => (age[a] || 0) - (age[b] || 0));
      ids.forEach((id) => { wordOf[id] = w; });
      return { ids, last: Math.max(...ids.map((id) => age[id] || 0)) };
    }).sort((a, b) => a.last - b.last);
    const picked = [];
    for (let round = 0; picked.length < count; round++) {
      const before = picked.length;
      words.forEach((w) => { if (picked.length < count && w.ids[round]) picked.push(w.ids[round]); });
      if (picked.length === before) break;
    }
    // Sona aynı harfler kaldıysa başka bir karışım denenir; en az tekrarlı dizilim seçilir.
    const runs = (ids) => ids.filter((id, i) => (i && wordOf[id] === wordOf[ids[i - 1]])
      || (i > 1 && [1, 2].every((k) => pool.qmap[ids[i - k]].answer === pool.qmap[id].answer))).length;
    let best = null;
    for (let i = 0; i < 25 && (!best || runs(best)); i++) {
      const order = spreadFree(shuffle(picked, random), pool.qmap, wordOf);
      if (!best || runs(order) < runs(best)) best = order;
    }
    return best;
  }

  function newFreeSession(pool, ids, scope) {
    return {
      scope, stage: 'test', startedAt: new Date().toISOString(),
      units: [...new Set(ids.map((id) => pool.unitOf[id]))].sort((a, b) => a - b),
      test: { ids, answers: {}, current: 0, finished: false }
    };
  }

  function finishFree(st, qmap) {
    const f = freeState(st);
    const s = f.session;
    const sc = score(s.test, qmap);
    f.solved += sc.total;
    f.log = [...f.log, { completedAt: new Date().toISOString(), scope: s.scope, score: sc }].slice(-FREE_KEEP.log);
    const ids = new Set(s.test.ids);
    f.recent = [...f.recent.filter((id) => !ids.has(id)), ...s.test.ids].slice(-FREE_KEEP.recent);
    s.stage = 'result';
    return sc;
  }

  window.Study = {
    FREE_SIZES, FREE_RECENT_UNITS, freeState, completedGroups, freeGroups, freePool, pickFree, newFreeSession, finishFree,
    STAGES, LETTERS, REVIEW_COUNT, CHECKPOINT_SIZE, REVIEW_LABELS,
    defaultProgress, examState, currentDay, dayWords, questionSet, newSession, startTest,
    questionMap, score, missedIds, mentionedWords, weakWeights, selectReview, weakWordList, completeDay,
    isUnitExam, plannedUnits, unitIndexOf, pickCovering,
    reviewState, pendingReview, reviewScope, buildDynamicCheckpoints, newReviewSession, completeReview
  };
})();
