// Lexis App arayüzü (bağımlılıksız, tek sayfa).
(function () {
  const $app = document.getElementById('app');
  const $modal = document.getElementById('modal-root');
  const $toast = document.getElementById('toast-root');
  const L = Study.LETTERS;

  const S = {
    data: null,
    license: null,
    progress: null,
    dailyGoal: 10,
    version: '',
    view: 'home',
    update: { phase: 'idle' },
    reviewQ: {}, // küratörlü tekrar soruları: 'weekly-1' -> { tests, qmap } | null (dosya yok -> dinamik)
    ui: { activating: false, actMsg: null, actOk: false, keyDraft: '', examDraft: null, resultFilter: 'all', hardIndex: 0, reviewFilter: 'all' }
  };

  // ---------- Yardımcılar ----------
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // Soru metni: önce kaçış, sonra **kelime** -> kalın (eş anlam sorularındaki vurgulu kelime).
  const qText = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  function save() {
    window.lexis.saveProgress(S.progress);
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    $toast.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  function confirmModal(title, text, okLabel, onOk) {
    $modal.innerHTML = `
      <div class="modal-backdrop">
        <div class="card modal">
          <h3>${esc(title)}</h3>
          <p>${esc(text)}</p>
          <div class="modal-actions">
            <button class="btn btn-ghost" data-m="cancel">Vazgeç</button>
            <button class="btn btn-primary" data-m="ok">${esc(okLabel)}</button>
          </div>
        </div>
      </div>`;
    $modal.onclick = (e) => {
      const m = e.target.closest('[data-m]');
      if (!m && !e.target.classList.contains('modal-backdrop')) return;
      $modal.innerHTML = '';
      $modal.onclick = null;
      if (m && m.dataset.m === 'ok') onOk();
    };
  }

  function alertModal(title, text) {
    $modal.innerHTML = `
      <div class="modal-backdrop">
        <div class="card modal">
          <h3>${esc(title)}</h3>
          <p>${esc(text)}</p>
          <div class="modal-actions"><button class="btn btn-primary" data-m="ok">Tamam</button></div>
        </div>
      </div>`;
    $modal.onclick = (e) => {
      if (!e.target.closest('[data-m]')) return;
      $modal.innerHTML = '';
      $modal.onclick = null;
    };
  }

  // ---------- Güncelleme butonu ----------
  function updateButton() {
    const u = S.update;
    if (u.phase === 'available') {
      return `<button class="update-btn" data-action="install-update" title="Yeni sürüm: ${esc(u.latest)}">⬆ Güncelleme Var</button>`;
    }
    if (u.phase === 'downloading') return `<button class="update-btn" disabled>İndiriliyor… %${u.percent || 0}</button>`;
    if (u.phase === 'installing') return '<button class="update-btn" disabled>Yeniden başlatılıyor…</button>';
    return '';
  }

  function patchUpdateSlots() {
    document.querySelectorAll('[data-update-slot]').forEach((el) => { el.innerHTML = updateButton(); });
  }

  let lastUpdateError = null;
  function applyUpdateState(state) {
    S.update = state;
    patchUpdateSlots();
    if (state.error && state.error !== lastUpdateError) alertModal('Güncelleme', state.error);
    lastUpdateError = state.error || null;
  }

  const words = () => S.data.words.words;
  const isHard = (id) => S.progress.hardWords.includes(id);
  const examState = () => Study.examState(S.progress, S.progress.exam);
  const session = () => examState().session;

  function toggleHard(id) {
    const list = S.progress.hardWords;
    const i = list.indexOf(id);
    if (i >= 0) { list.splice(i, 1); toast(`"${words()[id].word}" Zor Kelimelerim'den çıkarıldı`); }
    else { list.push(id); toast(`"${words()[id].word}" Zor Kelimelerim'e eklendi`); }
    save();
  }

  function addHard(ids) {
    let added = 0;
    ids.forEach((id) => { if (!isHard(id)) { S.progress.hardWords.push(id); added++; } });
    save();
    toast(added ? `${added} kelime Zor Kelimelerim'e eklendi` : 'Bu kelimeler zaten listende');
  }

  function dayContext() {
    const day = Study.currentDay(S.data, S.progress, S.dailyGoal);
    if (!day || day.loading) return null;
    const set = Study.questionSet(S.data, day);
    return {
      day,
      dayNo: day.dayNo || examState().dayIndex + 1,
      // Ünite kanalında gün zaten 10 ya da 20 kelimedir; gün paketli kanalda hedef kadar kelime alınır.
      words: Study.dayWords(S.data, day, day.units ? day.words.length : S.dailyGoal),
      set,
      qmap: Study.questionMap(set)
    };
  }

  // ---------- Ünite kanalı: tembel yükleme ----------
  const unitMode = () => Study.isUnitExam(S.data, S.progress.exam);
  const unitOfWordId = (id) => { const m = /^[a-z]+-(?:u|d)(\d+)-w\d+$/i.exec(String(id)); return m ? Number(m[1]) : null; };
  const unitsLabel = (units) => (units.length > 1 ? `Ünite ${units[0]}–${units[units.length - 1]}` : `Ünite ${units[0]}`);

  function mergeChunk(exam, chunk) {
    if (!chunk) return;
    Object.assign(S.data.words.words, chunk.words || {});
    Object.assign(S.data.questions.sets, chunk.sets || {});
    const cfg = S.data.words.exams[exam];
    cfg.unitData = { ...(cfg.unitData || {}), ...(chunk.units || {}) };
    cfg.failedUnits = [...new Set([...(cfg.failedUnits || []), ...(chunk.failed || [])])];
  }

  async function ensureUnits(nums) {
    const exam = S.progress.exam;
    const cfg = S.data.words.exams[exam];
    const missing = nums.filter((n) => !cfg.unitData[n] && !(cfg.failedUnits || []).includes(n));
    if (missing.length) mergeChunk(exam, await window.lexis.loadUnits(exam, missing));
  }

  const reviewSession = () => examState().reviewSession || null;
  const reviewKey = (r) => `${r.type}-${r.index}`;

  // Ekrana çizmeden önce: sıradaki günün, bekleyen tekrarın ve Zor Kelimelerim'in üniteleri yüklenir;
  // tekrar zamanı geldiyse tekrar oturumu (küratörlü dosya ya da dinamik 2 x 25) oluşturulur.
  async function prepare() {
    if (!S.progress || !S.progress.exam || !unitMode()) return;
    const exam = S.progress.exam;
    const st = examState();
    const need = new Set(Study.plannedUnits(S.data, S.progress, S.dailyGoal));
    const prefix = exam.toLowerCase() + '-';
    S.progress.hardWords.forEach((id) => { const u = unitOfWordId(id); if (u && id.startsWith(prefix)) need.add(u); });
    const pending = Study.pendingReview(S.data, S.progress, S.dailyGoal);
    let scope = null;
    if (pending) {
      scope = st.reviewSession ? { units: st.reviewSession.units, missed: [] } : Study.reviewScope(st, pending.fromDay, pending.toDay);
      scope.units.forEach((n) => need.add(n));
    }
    await ensureUnits([...need]);
    if (!pending) return;
    const key = reviewKey(pending);
    if (!(key in S.reviewQ)) {
      const r = await window.lexis.loadReview(exam, pending.type, pending.index);
      if (r) {
        mergeChunk(exam, r.chunk);
        const qmap = {};
        [...r.tests.cp1, ...r.tests.cp2].forEach((q) => { qmap[q.id] = q; });
        S.reviewQ[key] = { tests: r.tests, qmap, title: r.title };
      } else {
        S.reviewQ[key] = null;
      }
    }
    if (!st.reviewSession) {
      const cur = S.reviewQ[key];
      const units = scope.units.filter((n) => S.data.words.exams[exam].unitData[n]);
      const tests = cur
        ? { cp1: cur.tests.cp1.map((q) => q.id), cp2: cur.tests.cp2.map((q) => q.id) }
        : Study.buildDynamicCheckpoints(S.data, exam, units, [...new Set([...S.progress.hardWords, ...scope.missed])]);
      st.reviewSession = Study.newReviewSession(pending, { units }, cur ? 'curated' : 'dynamic', tests);
      save();
    }
  }

  // Tekrar oturumunun soru haritası ve kelimeleri.
  function reviewContext() {
    const rs = reviewSession();
    if (!rs) return null;
    const cfg = S.data.words.exams[S.progress.exam];
    let qmap = {};
    if (rs.source === 'curated') {
      const cur = S.reviewQ[reviewKey(rs)];
      if (!cur) return null;
      qmap = cur.qmap;
    } else {
      rs.units.forEach((n) => { if (cfg.unitData[n]) Object.assign(qmap, Study.questionMap(S.data.questions.sets[cfg.unitData[n].questionSet])); });
    }
    const valid = ['cp1', 'cp2'].every((k) => rs.tests[k].ids.every((id) => qmap[id]));
    if (!valid) return null;
    const wordIds = rs.units.flatMap((n) => (cfg.unitData[n] ? cfg.unitData[n].words : []));
    return { rs, qmap, wordIds, label: Study.REVIEW_LABELS[rs.type] };
  }

  async function refresh(scrollTop) {
    await prepare();
    render(scrollTop);
  }

  // ---------- Aktivasyon ----------
  function viewActivation() {
    const u = S.ui;
    return `
      <div class="activation-wrap">
        <div class="card activation-card">
          <div class="brand"><div class="brand-mark">L<span>.</span></div><div class="brand-name">Lexis App</div></div>
          <p>Uygulamayı kullanmaya başlamak için ürün anahtarını gir. İlk aktivasyon için internet bağlantısı gerekir; sonrasında uygulama çevrimdışı çalışır.</p>
          <form id="act-form" class="field">
            <label for="key">Ürün anahtarı</label>
            <input id="key" class="input" placeholder="LEXIS-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"
              value="${esc(u.keyDraft)}" ${u.activating ? 'disabled' : ''} maxlength="64">
            ${u.actMsg ? `<div class="alert ${u.actOk ? 'alert-ok' : 'alert-error'}">${esc(u.actMsg)}</div>` : ''}
            <button class="btn btn-primary btn-lg" type="submit" ${u.activating ? 'disabled' : ''}>
              ${u.activating ? 'Doğrulanıyor…' : 'Aktif Et'}
            </button>
          </form>
          <div class="update-slot update-slot-act" data-update-slot>${updateButton()}</div>
        </div>
      </div>`;
  }

  async function doActivate() {
    const input = document.getElementById('key');
    S.ui.keyDraft = input.value;
    S.ui.activating = true;
    S.ui.actMsg = null;
    render();
    const res = await window.lexis.activate(S.ui.keyDraft);
    S.ui.activating = false;
    if (res.ok) {
      S.license = res.license;
      S.ui.actOk = true;
      S.ui.actMsg = 'Aktivasyon başarılı. Hoş geldin!';
      render();
      setTimeout(() => { S.ui.actMsg = null; save(); render(); }, 900);
    } else {
      S.ui.actOk = false;
      S.ui.actMsg = res.message;
      render();
    }
  }

  // ---------- Sınav seçimi ----------
  function viewExamSelect() {
    const d = S.ui.examDraft;
    return `
      <div class="activation-wrap">
        <div class="card" style="width:620px;max-width:100%;padding:40px">
          <div class="brand"><div class="brand-mark">L<span>.</span></div><div class="brand-name">Lexis App</div></div>
          <h2 style="margin-top:26px">Hangi sınava hazırlanıyorsun?</h2>
          <p class="muted" style="margin:6px 0 0">Seçimini daha sonra Ayarlar'dan değiştirebilirsin. Her sınavın ilerlemesi ayrı tutulur.</p>
          <div class="exam-options">
            <button class="exam-option ${d === 'YDS' ? 'selected' : ''}" data-action="pick-exam" data-exam="YDS">
              <h3>YDS</h3><p>Yabancı Dil Bilgisi Seviye Tespit Sınavı</p>
            </button>
            <button class="exam-option ${d === 'YDT' ? 'selected' : ''}" data-action="pick-exam" data-exam="YDT">
              <h3>YDT</h3><p>Yabancı Dil Testi (YKS 3. Oturum)</p>
            </button>
          </div>
          <div class="card goal-card" style="box-shadow:none;background:var(--surface-soft);margin-top:16px;padding:16px 18px">
            <div><div class="stat-label">Günlük kelime hedefi</div>
              <div class="muted" style="font-size:13px;margin-top:2px">${goalHint()}</div></div>
            ${goalSeg()}
          </div>
          <div class="next-bar">
            <button class="btn btn-primary btn-lg" data-action="confirm-exam" ${d ? '' : 'disabled'}>Devam Et</button>
          </div>
        </div>
      </div>`;
  }

  // ---------- Günlük hedef (10 / 20 kelime) ----------
  function goalSeg() {
    return `<div class="seg">${S.dailyGoalOptions.map((n) => `<button class="${S.dailyGoal === n ? 'active' : ''}" data-action="set-goal" data-goal="${n}">${n} kelime</button>`).join('')}</div>`;
  }

  function goalHint() {
    return '10 kelime: her gün 1 ünite · 20 kelime: her gün 2 ünite (YDS). YDT günlük setleri şimdilik 10 kelimedir.';
  }

  // ---------- Ana yerleşim ----------
  function viewLayout(inner) {
    const nav = [
      ['home', '⌂', 'Ana Sayfa'],
      ['study', '✎', 'Günlük Çalışma'],
      ['hard', '★', 'Zor Kelimelerim', S.progress.hardWords.length],
      ['settings', '⚙', 'Ayarlar']
    ];
    return `
      <div class="layout">
        <aside class="sidebar">
          <div class="brand"><div class="brand-mark">L<span>.</span></div><div class="brand-name">Lexis App</div></div>
          ${nav.map(([id, icon, label, count]) => `
            <button class="nav-item ${S.view === id ? 'active' : ''}" data-action="nav" data-view="${id}">
              <span class="nav-icon">${icon}</span>${label}
              ${count ? `<span class="nav-count">${count}</span>` : ''}
            </button>`).join('')}
          <div class="update-slot" data-update-slot>${updateButton()}</div>
          <div class="sidebar-foot">
            Sınav: <strong>${esc(S.progress.exam)}</strong><br>
            Günlük hedef: <strong>${S.dailyGoal} kelime</strong>
          </div>
        </aside>
        <main class="content" id="content"><div class="page">${inner}</div></main>
      </div>`;
  }

  const STAGE_LABELS = {
    flashcards: 'Kelime Kartları',
    test1: '1. Test',
    result1: '1. Test Analizi',
    test2: '2. Test',
    result2: '2. Test Analizi',
    review: 'Tekrar Testi',
    result3: 'Tekrar Analizi'
  };

  function stageChips(stage) {
    const groups = [['flashcards', 'Kelime Kartları'], ['test1', '1. Test'], ['test2', '2. Test'], ['review', 'Tekrar Testi']];
    const order = Study.STAGES;
    const idx = stage ? order.indexOf(stage) : -1;
    return `<div class="steps">${groups.map(([key, label]) => {
      const k = order.indexOf(key);
      const resultIdx = key === 'flashcards' ? k : k + 1;
      let cls = '';
      if (idx > resultIdx) cls = 'done';
      else if (idx >= k) cls = 'current';
      return `<div class="step-chip ${cls}"><span class="dot"></span>${label}</div>`;
    }).join('')}</div>`;
  }

  // ---------- Ana Sayfa ----------
  function viewHome() {
    const ctx = dayContext();
    const st = examState();
    const sess = st.session;
    const rv = unitMode() ? Study.pendingReview(S.data, S.progress, S.dailyGoal) : null;
    const studied = st.history.reduce((n, h) => n + (h.wordCount || S.dailyGoal), 0);
    const hero = rv
      ? `<div class="card hero">
           <div>
             <h2>${Study.REVIEW_LABELS[rv.type]} Genel Tekrar hazır</h2>
             <p>${rv.stage && rv.stage !== 'overview' ? 'Kaldığın yer: ' + REVIEW_STAGE_LABELS[rv.stage] : `Gün ${rv.fromDay}–${rv.toDay} kelimeleri · ardından 2 × 25 soruluk kontrol testi.`}</p>
           </div>
           <button class="btn btn-lg" data-action="nav" data-view="study">${rv.stage && rv.stage !== 'overview' ? 'Devam Et' : 'Tekrara Başla'}</button>
         </div>`
      : ctx
      ? `<div class="card hero">
           <div>
             <h2>Gün ${ctx.dayNo} · ${ctx.words.length} yeni kelime${ctx.day.units ? ` · ${unitsLabel(ctx.day.units)}` : ''}</h2>
             <p>${sess ? `Kaldığın yer: ${STAGE_LABELS[sess.stage]}` : 'Bugünkü çalışma seni bekliyor: kartlar, iki test ve tekrar.'}</p>
           </div>
           <button class="btn btn-lg" data-action="nav" data-view="study">${sess ? 'Devam Et' : 'Çalışmaya Başla'}</button>
         </div>`
      : `<div class="card hero"><div><h2>Tüm setler tamamlandı</h2><p>Yeni kelime setleri eklendiğinde kaldığın yerden devam edeceksin.</p></div></div>`;

    const last = st.history.slice(-5).reverse();
    return `
      <div class="page-head"><div><h1>Merhaba!</h1><p>${esc(S.progress.exam)} hazırlığında bugün de bir adım ileri.</p></div></div>
      ${hero}
      <div class="grid-3" style="margin-bottom:16px">
        <div class="card"><div class="stat-label">Tamamlanan gün</div><div class="stat-value">${st.history.length}</div><div class="stat-sub">${studied} kelime çalışıldı</div></div>
        <div class="card"><div class="stat-label">Zor kelimelerim</div><div class="stat-value">${S.progress.hardWords.length}</div><div class="stat-sub">Kartlarla tekrar et</div></div>
        <div class="card"><div class="stat-label">Sıradaki set</div><div class="stat-value">${ctx ? 'Gün ' + ctx.dayNo : '—'}</div><div class="stat-sub">Kaldığın yerden devam eder</div></div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3 style="font-size:16px">Bugünün akışı</h3>
          ${stageChips(sess ? sess.stage : null)}
          ${ctx ? `<div class="word-list" style="margin-top:18px">${ctx.words.map((w) => `<span class="chip">${esc(w.word)}</span>`).join('')}</div>` : ''}
        </div>
        <div class="card">
          <h3 style="font-size:16px;margin-bottom:6px">Son çalışmalar</h3>
          ${last.length ? last.map((h) => `
            <div class="history-row"><span><strong>Gün ${h.day}</strong> · ${new Date(h.completedAt).toLocaleDateString('tr-TR')}</span>
            <span class="muted">1. Test %${h.scores.test1 ? h.scores.test1.percent : 0} · 2. Test %${h.scores.test2 ? h.scores.test2.percent : 0}</span></div>`).join('')
            : '<p class="muted" style="margin:8px 0 0">Henüz tamamlanmış bir gün yok. İlk gününe başlayınca sonuçların burada görünecek.</p>'}
        </div>
      </div>`;
  }

  // ---------- Flashcard ----------
  function flashcard(w) {
    const hard = isHard(w.id);
    return `
      <div class="card flashcard">
        <div class="fc-head">
          <div><div class="fc-word">${esc(w.word)}</div><div class="fc-pos">${esc(w.pos)}</div></div>
          <button class="btn ${hard ? 'btn-danger-soft' : 'btn-soft'}" data-action="toggle-hard" data-word="${w.id}">
            ${hard ? '★ Zor Kelimelerimden Çıkar' : '☆ Zor Kelimelerime Ekle'}
          </button>
        </div>
        <div class="fc-meaning">${esc(w.meaning)}</div>
        <div class="fc-section-label">Eş anlamlılar</div>
        <div class="chips">${w.synonyms.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>
        ${exampleBlock(w)}
      </div>`;
  }

  // 1 veya daha fazla örnek cümle (yeni ünitelerde 3 tane). Eski kartlarda example / exampleTr kullanılır.
  function exampleBlock(w) {
    const list = Array.isArray(w.examples) && w.examples.length ? w.examples : (w.example ? [{ en: w.example, tr: w.exampleTr }] : []);
    if (!list.length) return '';
    return `
      <div class="fc-section-label">${list.length > 1 ? `Örnek cümleler (${list.length})` : 'Örnek cümle'}</div>
      <div class="fc-examples">${list.map((e, i) => `
        <div class="fc-example">${list.length > 1 ? `<span class="fc-ex-no">${i + 1}</span>` : ''}<div class="en">${esc(e.en)}</div><div class="tr">${esc(e.tr)}</div></div>`).join('')}
      </div>`;
  }

  function viewFlashcards(ctx, sess) {
    const i = sess.cardIndex;
    const w = ctx.words[i];
    const lastCard = i === ctx.words.length - 1;
    return `
      <div class="page-head"><div><h1>Gün ${ctx.dayNo} · Kelime Kartları</h1><p>Kelimeleri sırayla incele; bittiğinde sorulara geç.</p></div>
        <span class="badge">${i + 1} / ${ctx.words.length}</span></div>
      <div class="progress" style="margin-bottom:16px"><div style="width:${((i + 1) / ctx.words.length) * 100}%"></div></div>
      ${flashcard(w)}
      <div class="flash-nav">
        <button class="btn btn-ghost" data-action="card-prev" ${i === 0 ? 'disabled' : ''}>← Önceki</button>
        <div class="dots">${ctx.words.map((x, k) => `<span class="${k <= i ? 'on' : ''} ${isHard(x.id) ? 'hard' : ''}"></span>`).join('')}</div>
        ${lastCard
          ? '<button class="btn btn-primary" data-action="go-test1">Sorulara Geç →</button>'
          : '<button class="btn btn-navy" data-action="card-next">Sonraki →</button>'}
      </div>`;
  }

  // ---------- Test ----------
  const TEST_TITLES = { test1: '1. Test', test2: '2. Test', review: 'Tekrar Testi', cp1: 'Kontrol Testi 1', cp2: 'Kontrol Testi 2' };

  function viewTest(ctx, sess, key) {
    const t = sess.tests[key];
    const subtitle = key === 'review'
      ? 'Hâlâ zorlandığın kelimelere odaklanan 10 soru. Cevap anahtarı test sonunda gösterilir.'
      : `Günün ${ctx.words.length} kelimesini içeren ${t.ids.length} soru. Cevap anahtarı test sonunda gösterilir.`;
    return testView(TEST_TITLES[key], subtitle, t, ctx.qmap);
  }

  function testView(title, subtitle, t, qmap) {
    const q = qmap[t.ids[t.current]];
    const chosen = t.answers[q.id];
    const answered = Object.keys(t.answers).length;
    return `
      <div class="page-head"><div><h1>${title}</h1><p>${subtitle}</p></div>
        <span class="badge badge-navy">${answered} / ${t.ids.length} cevaplandı</span></div>
      <div class="test-layout">
        <div>
          <div class="card question-card">
            <div class="q-meta"><span class="badge">${esc(q.type)}</span><span class="muted">Soru ${t.current + 1} / ${t.ids.length}</span></div>
            <div class="q-text">${qText(q.text)}</div>
            <div class="options">
              ${L.map((letter) => `
                <button class="option ${chosen === letter ? 'selected' : ''}" data-action="answer" data-letter="${letter}">
                  <span class="letter">${letter}</span><span class="otext">${esc(q.options[letter])}</span>
                </button>`).join('')}
            </div>
            <div class="q-actions">
              <button class="btn btn-ghost" data-action="q-prev" ${t.current === 0 ? 'disabled' : ''}>← Önceki</button>
              ${t.current < t.ids.length - 1
                ? '<button class="btn btn-navy" data-action="q-next">Sonraki →</button>'
                : '<button class="btn btn-primary" data-action="finish-test">Testi Bitir</button>'}
            </div>
          </div>
        </div>
        <div class="card navigator">
          <h3>Sorular</h3>
          <div class="nav-grid">
            ${t.ids.map((id, k) => `<button class="${t.answers[id] ? 'answered' : ''} ${k === t.current ? 'current' : ''}" data-action="q-go" data-index="${k}">${k + 1}</button>`).join('')}
          </div>
          <div class="legend">Klavye: A–E ile şık seç, ← → ile gezin.</div>
          <button class="btn btn-primary" data-action="finish-test">Testi Bitir</button>
        </div>
      </div>`;
  }

  // Şu an çözülen test: günlük testler ya da haftalık/aylık kontrol testleri.
  function activeTest() {
    if (S.view !== 'study' || !S.progress.exam) return null;
    const rs = reviewSession();
    if (rs && (rs.stage === 'cp1' || rs.stage === 'cp2')) {
      return {
        t: rs.tests[rs.stage],
        done: () => {
          const rc = reviewContext();
          const t = rs.tests[rs.stage];
          rs.stage = rs.stage === 'cp1' ? 'cpresult1' : 'cpresult2';
          // Kontrol testinde yanlış/boş bırakılan soruların kelimeleri otomatik olarak Zor Kelimelerim'e eklenir.
          const missedWords = [...new Set(Study.missedIds(t, rc.qmap).flatMap((id) => rc.qmap[id].target))];
          const added = missedWords.filter((id) => !isHard(id));
          added.forEach((id) => S.progress.hardWords.push(id));
          if (added.length) toast(`${added.length} kelime Zor Kelimelerim'e eklendi`);
        }
      };
    }
    const sess = session();
    if (sess && ['test1', 'test2', 'review'].includes(sess.stage)) {
      return {
        t: sess.tests[sess.stage],
        done: () => { sess.stage = sess.stage === 'test1' ? 'result1' : sess.stage === 'test2' ? 'result2' : 'result3'; }
      };
    }
    return null;
  }

  function finishTest() {
    const a = activeTest();
    if (!a) return;
    const empty = a.t.ids.length - Object.keys(a.t.answers).length;
    const doFinish = () => {
      a.t.finished = true;
      a.done();
      S.ui.resultFilter = 'all';
      save();
      render(true);
    };
    if (empty > 0) {
      confirmModal('Testi bitirmek istiyor musun?', `${empty} soru boş. Boş sorular yanlış olarak değerlendirilir ve analizde gösterilir.`, 'Testi Bitir', doFinish);
    } else {
      confirmModal('Testi bitir', 'Cevap anahtarı ve hata analizi gösterilecek.', 'Sonuçları Gör', doFinish);
    }
  }

  // ---------- Sonuç / Hata analizi ----------
  function viewResult(ctx, sess, key) {
    const t = sess.tests[key];
    const next = {
      test1: ['go-test2', '2. Teste Geç →'],
      test2: ['go-review', 'Tekrar Testine Geç →'],
      review: ['complete-day', 'Günü Tamamla ✓']
    }[key];
    let weakInfo = '';
    if (key === 'test2') {
      const weights = Study.weakWeights(sess, ctx.qmap, ctx.words.map((w) => w.id), S.progress.hardWords);
      const list = Study.weakWordList(weights);
      weakInfo = `<div class="card" style="margin-bottom:14px">
        <h3 style="font-size:16px">Tekrar testinin odaklanacağı kelimeler</h3>
        ${list.length
          ? `<div class="word-list">${list.map((id) => `<span class="chip">${esc(words()[id].word)}</span>`).join('')}</div>`
          : '<p class="muted" style="margin:6px 0 0">Hiç hatan yok! Tekrar testi günün kelimelerini genel olarak pekiştirecek.</p>'}
      </div>`;
    }
    return resultView(`${TEST_TITLES[key]} · Cevap Anahtarı`, t, ctx.qmap, next, weakInfo);
  }

  function resultView(title, t, qmap, next, weakInfo) {
    const sc = Study.score(t, qmap);
    const missed = Study.missedIds(t, qmap);
    const missedWords = [...new Set(missed.flatMap((id) => qmap[id].target))];
    const filter = S.ui.resultFilter;
    const shown = filter === 'wrong' ? missed : t.ids;
    const ctx = { qmap };

    return `
      <div class="page-head"><div><h1>${title}</h1><p>Toplu sonuçlar ve hata analizi.</p></div></div>
      <div class="score-row">
        <div class="card score-box"><div class="stat-label">Başarı</div><div class="stat-value">%${sc.percent}</div></div>
        <div class="card score-box ok"><div class="stat-label">Doğru</div><div class="stat-value">${sc.correct}</div></div>
        <div class="card score-box bad"><div class="stat-label">Yanlış</div><div class="stat-value">${sc.wrong}</div></div>
        <div class="card score-box"><div class="stat-label">Boş</div><div class="stat-value">${sc.empty}</div></div>
      </div>
      ${weakInfo}
      <div class="toolbar">
        <div class="tabs">
          <button class="${filter === 'all' ? 'active' : ''}" data-action="filter" data-filter="all">Tüm sorular (${t.ids.length})</button>
          <button class="${filter === 'wrong' ? 'active' : ''}" data-action="filter" data-filter="wrong">Yanlış ve boşlar (${missed.length})</button>
        </div>
        ${missedWords.some((id) => !isHard(id)) ? `<button class="btn btn-soft btn-sm" data-action="add-hard-list" data-words="${missedWords.join(',')}">★ Tüm hatalı kelimeleri Zor Kelimelerim'e ekle (${missedWords.length})</button>` : ''}
      </div>
      <div class="review-list">
        ${shown.length ? shown.map((id) => reviewItem(ctx.qmap[id], t.answers[id], t.ids.indexOf(id) + 1)).join('')
          : '<div class="card empty-state"><div class="big">🎉</div><h3>Yanlışın yok</h3><p>Bu testteki tüm soruları doğru cevapladın.</p></div>'}
      </div>
      <div class="next-bar"><button class="btn btn-primary btn-lg" data-action="${next[0]}">${next[1]}</button></div>`;
  }

  function reviewItem(q, chosen, no) {
    const status = !chosen ? 'empty' : chosen === q.answer ? 'ok' : 'bad';
    const statusText = { ok: 'Doğru', bad: 'Yanlış', empty: 'Boş' }[status];
    const cls = status === 'ok' ? '' : status === 'bad' ? 'wrong' : 'empty';
    const allHard = q.target.every(isHard);
    return `
      <div class="card review-item ${cls}">
        <div class="ri-head"><span class="badge">${no}. soru · ${esc(q.type)}</span><span class="ri-status ${status}">${statusText}</span></div>
        <div class="q-text" style="font-size:16px;margin-bottom:0">${qText(q.text)}</div>
        <div class="ri-options">
          ${L.map((l) => {
            let c = '';
            if (l === q.answer) c = 'correct';
            else if (l === chosen) c = 'chosen-wrong';
            return `<div class="ri-opt ${c}"><strong>${l})</strong> ${esc(q.options[l])}</div>`;
          }).join('')}
        </div>
        <div class="ri-answers">
          <span>Senin cevabın: <strong>${chosen || '—'}</strong></span>
          <span>Doğru cevap: <strong style="color:var(--success)">${q.answer}</strong></span>
        </div>
        <div class="ri-box exp"><b>Açıklama</b>${esc(q.explanation)}</div>
        ${q.distractor ? `<div class="ri-box trap"><b>Çeldirici notu</b>${esc(q.distractor)}</div>` : ''}
        ${status !== 'ok' ? `<div class="ri-foot">
          <button class="btn btn-sm ${allHard ? 'btn-ghost' : 'btn-soft'}" data-action="add-hard-list" data-words="${q.target.join(',')}" ${allHard ? 'disabled' : ''}>
            ${allHard ? '★ Zor Kelimelerimde' : '☆ ' + q.target.map((id) => esc(words()[id].word)).join(', ') + ' → Zor Kelimelerim'}
          </button></div>` : ''}
      </div>`;
  }

  // ---------- Günlük Çalışma ----------
  function viewStudy() {
    if (unitMode() && reviewSession()) return viewReview();
    if (unitMode() && Study.pendingReview(S.data, S.progress, S.dailyGoal)) {
      return '<div class="card empty-state"><div class="big">…</div><h2>Genel tekrar hazırlanıyor</h2></div>';
    }
    const ctx = dayContext();
    if (!ctx) {
      const pending = unitMode() && Study.plannedUnits(S.data, S.progress, S.dailyGoal).length > 0;
      if (pending) {
        return `<div class="card empty-state"><div class="big">!</div><h2>Bu günün içeriği yüklenemedi</h2>
          <p>Ünite dosyası okunamadı veya hatalı. Uygulamayı güncelledikten sonra kaldığın yerden devam edebilirsin.</p></div>`;
      }
      return `<div class="card empty-state"><div class="big">✓</div><h2>Tüm kelime setleri tamamlandı</h2>
        <p>${esc(S.progress.exam)} için mevcut tüm günleri bitirdin. Yeni setler eklendiğinde kaldığın yerden devam edeceksin.</p>
        <button class="btn btn-primary" data-action="nav" data-view="hard">Zor Kelimelerimi Çalış</button></div>`;
    }
    const sess = session();
    if (!sess) {
      const unitInfo = ctx.day.units ? ` · ${unitsLabel(ctx.day.units)}` : '';
      return `
        <div class="page-head"><div><h1>Gün ${ctx.dayNo}</h1><p>${esc(S.progress.exam)} · ${ctx.words.length} kelime${unitInfo}</p></div></div>
        <div class="card">
          <h3 style="font-size:17px">Bugünün planı</h3>
          <p class="muted" style="margin:6px 0 0">Önce ${ctx.words.length} kelimelik kartları incele, ardından 25 soruluk iki test ve hatalarına odaklanan 10 soruluk tekrar testini çöz.</p>
          ${stageChips(null)}
          <div class="word-list" style="margin-top:18px">${ctx.words.map((w) => `<span class="chip">${esc(w.word)}</span>`).join('')}</div>
          <div class="next-bar"><button class="btn btn-primary btn-lg" data-action="start-day">Çalışmaya Başla</button></div>
        </div>`;
    }
    switch (sess.stage) {
      case 'flashcards': return viewFlashcards(ctx, sess);
      case 'test1': case 'test2': case 'review': return viewTest(ctx, sess, sess.stage);
      case 'result1': return viewResult(ctx, sess, 'test1');
      case 'result2': return viewResult(ctx, sess, 'test2');
      case 'result3': return viewResult(ctx, sess, 'review');
      default: return '';
    }
  }

  // ---------- Haftalık / Aylık Genel Tekrar ----------
  const REVIEW_STAGE_LABELS = {
    overview: 'Genel Tekrar', cp1: 'Kontrol Testi 1', cpresult1: 'Kontrol Testi 1 Analizi', cp2: 'Kontrol Testi 2', cpresult2: 'Kontrol Testi 2 Analizi'
  };
  const POS_LABELS = { verb: 'Fiil', noun: 'İsim', adjective: 'Sıfat', adverb: 'Zarf' };
  const posLabel = (pos) => POS_LABELS[pos] || (/verb|phrase/i.test(pos || '') ? 'Kalıp' : 'Diğer');

  function viewReview() {
    const rc = reviewContext();
    if (!rc) {
      return `<div class="card empty-state"><div class="big">!</div><h2>Tekrar içeriği yüklenemedi</h2>
        <p>Bu tekrarın soruları okunamadı. Tekrarı atlayıp günlük çalışmaya devam edebilirsin.</p>
        <button class="btn btn-ghost" data-action="rv-skip">Tekrarı Atla</button></div>`;
    }
    const { rs, qmap, label } = rc;
    const testNote = 'Yanlış ya da boş bıraktığın soruların kelimeleri otomatik olarak Zor Kelimelerim\'e eklenir.';
    switch (rs.stage) {
      case 'cp1': case 'cp2':
        return testView(`${label} ${TEST_TITLES[rs.stage]}`, `${rs.tests[rs.stage].ids.length} soruluk kontrol testi. ${testNote}`, rs.tests[rs.stage], qmap);
      case 'cpresult1':
        return resultView(`${label} Kontrol Testi 1 · Cevap Anahtarı`, rs.tests.cp1, qmap, ['rv-go-cp2', 'Kontrol Testi 2\'ye Geç →'], '');
      case 'cpresult2':
        return resultView(`${label} Kontrol Testi 2 · Cevap Anahtarı`, rs.tests.cp2, qmap, ['rv-complete', `${label} Tekrarı Tamamla ✓`], '');
      default:
        return reviewOverview(rc);
    }
  }

  // Genel tekrar ekranı: haftanın/ayın kelimeleri, zor kelimeler önce; tür / zorluk filtresi.
  function reviewOverview(rc) {
    const { rs, wordIds, label } = rc;
    const all = wordIds.map((id) => words()[id]).filter(Boolean);
    const sorted = [...all.filter((w) => isHard(w.id)), ...all.filter((w) => !isHard(w.id))];
    const cats = [...new Set(all.map((w) => posLabel(w.pos)))];
    const f = S.ui.reviewFilter;
    const shown = sorted.filter((w) => f === 'all' || (f === 'hard' ? isHard(w.id) : posLabel(w.pos) === f));
    const hardCount = all.filter((w) => isHard(w.id)).length;
    const period = rs.type === 'weekly' ? `Hafta ${rs.index}` : `Ay ${rs.index}`;
    const total = rs.tests.cp1.ids.length + rs.tests.cp2.ids.length;
    return `
      <div class="page-head"><div><h1>${label} Genel Tekrar · ${period}</h1>
        <p>Gün ${rs.fromDay}–${rs.toDay} · ${unitsLabel(rs.units)} · Önce kelimeleri gözden geçir, ardından 2 × 25 soruluk kontrol testini çöz.</p></div></div>
      <div class="grid-3" style="margin-bottom:16px">
        <div class="card"><div class="stat-label">Tekrar edilecek kelime</div><div class="stat-value">${all.length}</div><div class="stat-sub">${unitsLabel(rs.units)}</div></div>
        <div class="card"><div class="stat-label">Zor kelimeler</div><div class="stat-value">${hardCount}</div><div class="stat-sub">Listenin başında gösterilir</div></div>
        <div class="card"><div class="stat-label">Kontrol testi</div><div class="stat-value">${total} soru</div><div class="stat-sub">${rs.source === 'curated' ? 'Hazır kontrol seti' : 'Bu dönemin sorularından seçildi'}</div></div>
      </div>
      <div class="toolbar">
        <div class="tabs">
          <button class="${f === 'all' ? 'active' : ''}" data-action="rv-filter" data-filter="all">Tümü (${all.length})</button>
          <button class="${f === 'hard' ? 'active' : ''}" data-action="rv-filter" data-filter="hard">Zor (${hardCount})</button>
          ${cats.map((c) => `<button class="${f === c ? 'active' : ''}" data-action="rv-filter" data-filter="${esc(c)}">${esc(c)}</button>`).join('')}
        </div>
      </div>
      <div class="rv-grid">
        ${shown.length ? shown.map((w) => `
          <div class="card rv-word ${isHard(w.id) ? 'hard' : ''}">
            <div class="rv-head">
              <div><div class="rv-term">${esc(w.word)}</div><div class="fc-pos">${esc(w.pos)}</div></div>
              <button class="rv-star" data-action="toggle-hard" data-word="${w.id}" title="${isHard(w.id) ? 'Zor Kelimelerimden çıkar' : 'Zor Kelimelerime ekle'}">${isHard(w.id) ? '★' : '☆'}</button>
            </div>
            <div class="rv-meaning">${esc(w.meaning)}</div>
            <div class="rv-syn">${w.synonyms.slice(0, 4).map(esc).join(' · ')}</div>
          </div>`).join('')
          : '<div class="card empty-state" style="grid-column:1/-1"><p>Bu filtrede kelime yok.</p></div>'}
      </div>
      <div class="next-bar" style="gap:12px">
        <button class="btn btn-ghost" data-action="rv-skip">Tekrarı Atla</button>
        <button class="btn btn-primary btn-lg" data-action="rv-go-cp1">Kontrol Testi 1'e Geç →</button>
      </div>`;
  }

  // ---------- Zor Kelimelerim ----------
  function viewHard() {
    const list = S.progress.hardWords.map((id) => words()[id]).filter(Boolean);
    if (!list.length) {
      return `
        <div class="page-head"><div><h1>Zor Kelimelerim</h1><p>Zorlandığın kelimeler burada flashcard olarak tekrar edilir.</p></div></div>
        <div class="card empty-state"><div class="big">☆</div><h3>Listen şimdilik boş</h3>
        <p>Kelime kartlarında "Zor Kelimelerime Ekle" butonunu kullanabilir ya da test analizinden hatalı kelimeleri buraya atabilirsin.</p></div>`;
    }
    if (S.ui.hardIndex >= list.length) S.ui.hardIndex = list.length - 1;
    const i = S.ui.hardIndex;
    return `
      <div class="page-head"><div><h1>Zor Kelimelerim</h1><p>Zorlandığın kelimeleri kartlarla tekrar et. Öğrendiklerini listeden çıkarabilirsin.</p></div>
        <span class="badge">${i + 1} / ${list.length}</span></div>
      ${flashcard(list[i])}
      <div class="flash-nav">
        <button class="btn btn-ghost" data-action="hard-prev" ${i === 0 ? 'disabled' : ''}>← Önceki</button>
        <div class="dots">${list.map((x, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
        <button class="btn btn-navy" data-action="hard-next" ${i === list.length - 1 ? 'disabled' : ''}>Sonraki →</button>
      </div>`;
  }

  // ---------- Ayarlar ----------
  function viewSettings() {
    const lic = S.license;
    return `
      <div class="page-head"><div><h1>Ayarlar</h1><p>Sınav tercihi, günlük hedef ve lisans bilgileri.</p></div></div>
      <div class="card">
        <div class="settings-row"><div><h3>Sınav</h3><p>Her sınavın ilerlemesi ayrı saklanır.</p></div>
          <div class="seg">${['YDS', 'YDT'].map((e) => `<button class="${S.progress.exam === e ? 'active' : ''}" data-action="switch-exam" data-exam="${e}">${e}</button>`).join('')}</div></div>
        <div class="settings-row"><div><h3>Günlük kelime hedefi</h3><p>${goalHint()}</p></div>${goalSeg()}</div>
        <div class="settings-row"><div><h3>${esc(S.progress.exam)} ilerlemesini sıfırla</h3><p>Tamamlanan günler ve yarım kalan çalışma silinir. Zor Kelimelerim korunur.</p></div>
          <button class="btn btn-danger-soft" data-action="reset-progress">Sıfırla</button></div>
        <div class="settings-row"><div><h3>Lisans</h3><p>${lic ? `Aktif · ${esc(lic.keyHint)} · ${new Date(lic.activatedAt).toLocaleDateString('tr-TR')}` : '—'}</p></div>
          <span class="badge">Sürüm ${esc(S.version)}</span></div>
      </div>`;
  }

  // ---------- Render ----------
  function render(scrollTop) {
    if (!S.license) { $app.innerHTML = viewActivation(); bindActivation(); return; }
    if (!S.progress.exam) { $app.innerHTML = viewExamSelect(); return; }
    const views = { home: viewHome, study: viewStudy, hard: viewHard, settings: viewSettings };
    const prev = document.getElementById('content');
    const keep = prev && !scrollTop ? prev.scrollTop : 0;
    $app.innerHTML = viewLayout(views[S.view]());
    const c = document.getElementById('content');
    if (c) c.scrollTop = keep;
  }

  function bindActivation() {
    const form = document.getElementById('act-form');
    const input = document.getElementById('key');
    if (!form) return;
    form.addEventListener('submit', (e) => { e.preventDefault(); if (!S.ui.activating) doActivate(); });
    input.addEventListener('input', () => { S.ui.keyDraft = input.value; });
    if (!S.ui.activating) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  }

  // ---------- Olaylar ----------
  const actions = {
    nav: (el) => { S.view = el.dataset.view; render(true); },
    'pick-exam': (el) => { S.ui.examDraft = el.dataset.exam; render(); },
    'confirm-exam': () => { S.progress.exam = S.ui.examDraft; Study.examState(S.progress, S.progress.exam); save(); S.view = 'home'; refresh(true); },
    'switch-exam': (el) => {
      if (S.progress.exam === el.dataset.exam) return;
      S.progress.exam = el.dataset.exam; Study.examState(S.progress, S.progress.exam); save();
      toast(`${el.dataset.exam} seçildi`); refresh();
    },
    'set-goal': (el) => {
      const n = Number(el.dataset.goal);
      if (n === S.dailyGoal || !S.dailyGoalOptions.includes(n)) return;
      S.dailyGoal = n;
      S.progress.dailyGoal = n;
      save();
      const active = S.progress.exam && examState().session;
      toast(active ? `Günlük hedef ${n} kelime: yarım kalan gün bittikten sonra geçerli olur` : `Günlük hedef: ${n} kelime`);
      refresh();
    },
    'reset-progress': () => confirmModal('İlerleme sıfırlansın mı?', `${S.progress.exam} için tüm günler, tekrarlar ve yarım kalan çalışma silinecek. Bu işlem geri alınamaz.`, 'Sıfırla', () => {
      S.progress.exams[S.progress.exam] = { dayIndex: 0, session: null, history: [] };
      save(); toast('İlerleme sıfırlandı'); refresh();
    }),
    'start-day': () => {
      const st = examState();
      const day = Study.currentDay(S.data, S.progress, S.dailyGoal);
      if (!day || day.loading) return;
      st.session = Study.newSession(st.dayIndex, day.units ? { units: day.units, dayNo: day.dayNo } : undefined);
      save(); render(true);
    },
    'rv-filter': (el) => { S.ui.reviewFilter = el.dataset.filter; render(); },
    'rv-go-cp1': () => { const rs = reviewSession(); rs.stage = 'cp1'; save(); render(true); },
    'rv-go-cp2': () => { const rs = reviewSession(); rs.stage = 'cp2'; S.ui.resultFilter = 'all'; save(); render(true); },
    'rv-complete': () => {
      const rc = reviewContext();
      Study.completeReview(S.progress, rc.qmap, false);
      S.ui.reviewFilter = 'all';
      save(); toast(`${rc.label} genel tekrar tamamlandı. Tebrikler!`); S.view = 'home'; refresh(true);
    },
    'rv-skip': () => confirmModal('Tekrar atlansın mı?', 'Bu genel tekrar ve kontrol testleri atlanacak; günlük çalışmaya kaldığın yerden devam edeceksin.', 'Tekrarı Atla', () => {
      const rc = reviewContext();
      Study.completeReview(S.progress, rc ? rc.qmap : {}, true);
      S.ui.reviewFilter = 'all';
      save(); toast('Tekrar atlandı'); refresh(true);
    }),
    'toggle-hard': (el) => { toggleHard(el.dataset.word); render(); },
    'add-hard-list': (el) => { addHard(el.dataset.words.split(',')); render(); },
    'card-prev': () => { const s = session(); if (s.cardIndex > 0) { s.cardIndex--; save(); render(); } },
    'card-next': () => { const s = session(); s.cardIndex++; save(); render(); },
    'go-test1': () => {
      const ctx = dayContext(); const s = session();
      Study.startTest(s, 'test1', ctx.set.test1.map((q) => q.id)); s.stage = 'test1'; save(); render(true);
    },
    'go-test2': () => {
      const ctx = dayContext(); const s = session();
      Study.startTest(s, 'test2', ctx.set.test2.map((q) => q.id)); s.stage = 'test2'; save(); render(true);
    },
    'go-review': () => {
      const ctx = dayContext(); const s = session();
      const ids = ctx.words.map((w) => w.id);
      const weights = Study.weakWeights(s, ctx.qmap, ids, S.progress.hardWords);
      Study.startTest(s, 'review', Study.selectReview(ctx.set.review, weights, words(), ids));
      s.stage = 'review'; save(); render(true);
    },
    'complete-day': async () => {
      const ctx = dayContext();
      Study.completeDay(S.progress, session(), ctx.qmap, ctx.words.length);
      save(); toast(`Gün ${ctx.dayNo} tamamlandı. Tebrikler!`); S.view = 'home';
      await refresh(true);
      const rv = unitMode() && Study.pendingReview(S.data, S.progress, S.dailyGoal);
      if (rv) toast(`${Study.REVIEW_LABELS[rv.type]} Genel Tekrar açıldı`);
    },
    answer: (el) => { const a = activeTest(); if (!a) return; a.t.answers[a.t.ids[a.t.current]] = el.dataset.letter; save(); render(); },
    'q-prev': () => { const a = activeTest(); if (a && a.t.current > 0) { a.t.current--; save(); render(); } },
    'q-next': () => { const a = activeTest(); if (a && a.t.current < a.t.ids.length - 1) { a.t.current++; save(); render(); } },
    'q-go': (el) => { const a = activeTest(); if (!a) return; a.t.current = Number(el.dataset.index); save(); render(); },
    'finish-test': finishTest,
    filter: (el) => { S.ui.resultFilter = el.dataset.filter; render(); },
    'hard-prev': () => { S.ui.hardIndex = Math.max(0, S.ui.hardIndex - 1); render(); },
    'hard-next': () => { S.ui.hardIndex++; render(); },
    'install-update': () => confirmModal(
      'Güncelleme Var',
      `Lexis App ${S.update.latest} indirilecek ve uygulama yeniden başlatılacak. Çalışmaların, Zor Kelimelerim listen ve lisansın korunur.`,
      'Güncelle',
      () => window.lexis.installUpdate()
    )
  };

  $app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (fn) fn(el);
  });

  document.addEventListener('keydown', (e) => {
    if ($modal.innerHTML || !S.license || !S.progress || !S.progress.exam || e.target.tagName === 'INPUT') return;
    const sess = S.view === 'study' && !(unitMode() && reviewSession()) ? session() : null;
    if (activeTest()) {
      const k = e.key.toUpperCase();
      if (L.includes(k)) actions.answer({ dataset: { letter: k } });
      else if (e.key === 'ArrowRight') actions['q-next']();
      else if (e.key === 'ArrowLeft') actions['q-prev']();
    } else if (sess && sess.stage === 'flashcards') {
      const ctx = dayContext();
      if (e.key === 'ArrowRight' && sess.cardIndex < ctx.words.length - 1) actions['card-next']();
      else if (e.key === 'ArrowLeft') actions['card-prev']();
    }
  });

  // ---------- Başlangıç ----------
  window.lexis.init().then((init) => {
    S.data = init.data;
    S.license = init.license;
    S.dailyGoal = init.dailyGoal;
    S.dailyGoalOptions = init.dailyGoalOptions && init.dailyGoalOptions.length ? init.dailyGoalOptions : [10, 20];
    S.version = init.version;
    S.progress = init.progress || Study.defaultProgress(init.dailyGoal);
    if (!S.progress.hardWords) S.progress.hardWords = [];
    S.progress.dailyGoal = S.dailyGoal;
    render();
    // Ünite kanalı: ana süreç gerekli üniteleri zaten gönderir; eksik kalan (ör. bekleyen tekrar) varsa yüklenir.
    if (S.license) refresh();

    window.lexis.onUpdate(applyUpdateState);
    window.lexis.getUpdate().then((u) => {
      const { notice, ...state } = u || {};
      applyUpdateState(state);
      if (notice && notice.type === 'success') toast(notice.message);
      else if (notice) alertModal('Güncelleme', notice.message);
    });
  });
})();
