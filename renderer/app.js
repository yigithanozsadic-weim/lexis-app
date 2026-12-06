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
    ui: { activating: false, actMsg: null, actOk: false, keyDraft: '', examDraft: null, resultFilter: 'all', hardIndex: 0 }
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
    const day = Study.currentDay(S.data, S.progress);
    if (!day) return null;
    const set = Study.questionSet(S.data, day);
    return {
      day,
      dayNo: examState().dayIndex + 1,
      words: Study.dayWords(S.data, day, S.dailyGoal),
      set,
      qmap: Study.questionMap(set)
    };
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
          <div class="card" style="box-shadow:none;background:var(--surface-soft);margin-top:16px;padding:16px 18px">
            <div class="stat-label">Günlük kelime hedefi</div>
            <div style="font-weight:700;color:var(--navy);margin-top:2px">${S.dailyGoal} kelime / gün</div>
          </div>
          <div class="next-bar">
            <button class="btn btn-primary btn-lg" data-action="confirm-exam" ${d ? '' : 'disabled'}>Devam Et</button>
          </div>
        </div>
      </div>`;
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
    const hero = ctx
      ? `<div class="card hero">
           <div>
             <h2>Gün ${ctx.dayNo} · ${ctx.words.length} yeni kelime</h2>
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
        <div class="card"><div class="stat-label">Tamamlanan gün</div><div class="stat-value">${st.history.length}</div><div class="stat-sub">${st.history.length * S.dailyGoal} kelime çalışıldı</div></div>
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
        <div class="fc-section-label">Örnek cümle</div>
        <div class="fc-example"><div class="en">${esc(w.example)}</div><div class="tr">${esc(w.exampleTr)}</div></div>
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
  const TEST_TITLES = { test1: '1. Test', test2: '2. Test', review: 'Tekrar Testi' };

  function viewTest(ctx, sess, key) {
    const t = sess.tests[key];
    const q = ctx.qmap[t.ids[t.current]];
    const chosen = t.answers[q.id];
    const answered = Object.keys(t.answers).length;
    const subtitle = key === 'review'
      ? 'Hâlâ zorlandığın kelimelere odaklanan 10 soru. Cevap anahtarı test sonunda gösterilir.'
      : `Günün ${ctx.words.length} kelimesini içeren ${t.ids.length} soru. Cevap anahtarı test sonunda gösterilir.`;
    return `
      <div class="page-head"><div><h1>${TEST_TITLES[key]}</h1><p>${subtitle}</p></div>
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

  function finishTest() {
    const ctx = dayContext();
    const sess = session();
    const key = sess.stage;
    const t = sess.tests[key];
    const empty = t.ids.length - Object.keys(t.answers).length;
    const doFinish = () => {
      t.finished = true;
      sess.stage = key === 'test1' ? 'result1' : key === 'test2' ? 'result2' : 'result3';
      S.ui.resultFilter = 'all';
      save();
      render(true);
    };
    if (empty > 0) {
      confirmModal('Testi bitirmek istiyor musun?', `${empty} soru boş. Boş sorular yanlış olarak değerlendirilir ve analizde gösterilir.`, 'Testi Bitir', doFinish);
    } else {
      confirmModal('Testi bitir', 'Cevap anahtarı ve hata analizi gösterilecek.', 'Sonuçları Gör', doFinish);
    }
    void ctx;
  }

  // ---------- Sonuç / Hata analizi ----------
  function viewResult(ctx, sess, key) {
    const t = sess.tests[key];
    const sc = Study.score(t, ctx.qmap);
    const missed = Study.missedIds(t, ctx.qmap);
    const missedWords = [...new Set(missed.flatMap((id) => ctx.qmap[id].target))];
    const filter = S.ui.resultFilter;
    const shown = filter === 'wrong' ? missed : t.ids;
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

    return `
      <div class="page-head"><div><h1>${TEST_TITLES[key]} · Cevap Anahtarı</h1><p>Toplu sonuçlar ve hata analizi.</p></div></div>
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
        ${missedWords.length ? `<button class="btn btn-soft btn-sm" data-action="add-hard-list" data-words="${missedWords.join(',')}">★ Tüm hatalı kelimeleri Zor Kelimelerim'e ekle (${missedWords.length})</button>` : ''}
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
    const ctx = dayContext();
    if (!ctx) {
      return `<div class="card empty-state"><div class="big">✓</div><h2>Tüm kelime setleri tamamlandı</h2>
        <p>${esc(S.progress.exam)} için mevcut tüm günleri bitirdin. Yeni setler eklendiğinde kaldığın yerden devam edeceksin.</p>
        <button class="btn btn-primary" data-action="nav" data-view="hard">Zor Kelimelerimi Çalış</button></div>`;
    }
    const sess = session();
    if (!sess) {
      return `
        <div class="page-head"><div><h1>Gün ${ctx.dayNo}</h1><p>${esc(S.progress.exam)} · ${ctx.words.length} kelime</p></div></div>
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
        <div class="settings-row"><div><h3>Günlük kelime hedefi</h3><p>V1 sürümünde günlük hedef sabittir.</p></div><span class="badge badge-navy">${S.dailyGoal} kelime</span></div>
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
    'confirm-exam': () => { S.progress.exam = S.ui.examDraft; Study.examState(S.progress, S.progress.exam); save(); S.view = 'home'; render(true); },
    'switch-exam': (el) => {
      if (S.progress.exam === el.dataset.exam) return;
      S.progress.exam = el.dataset.exam; Study.examState(S.progress, S.progress.exam); save();
      toast(`${el.dataset.exam} seçildi`); render();
    },
    'reset-progress': () => confirmModal('İlerleme sıfırlansın mı?', `${S.progress.exam} için tüm günler ve yarım kalan çalışma silinecek. Bu işlem geri alınamaz.`, 'Sıfırla', () => {
      S.progress.exams[S.progress.exam] = { dayIndex: 0, session: null, history: [] };
      save(); toast('İlerleme sıfırlandı'); render();
    }),
    'start-day': () => { examState().session = Study.newSession(examState().dayIndex); save(); render(true); },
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
    'complete-day': () => {
      const ctx = dayContext();
      Study.completeDay(S.progress, session(), ctx.qmap);
      save(); toast(`Gün ${ctx.dayNo} tamamlandı. Tebrikler!`); S.view = 'home'; render(true);
    },
    answer: (el) => { const t = session().tests[session().stage]; t.answers[t.ids[t.current]] = el.dataset.letter; save(); render(); },
    'q-prev': () => { const t = session().tests[session().stage]; if (t.current > 0) { t.current--; save(); render(); } },
    'q-next': () => { const t = session().tests[session().stage]; if (t.current < t.ids.length - 1) { t.current++; save(); render(); } },
    'q-go': (el) => { const t = session().tests[session().stage]; t.current = Number(el.dataset.index); save(); render(); },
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
    const sess = S.view === 'study' ? session() : null;
    if (sess && ['test1', 'test2', 'review'].includes(sess.stage)) {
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
    S.version = init.version;
    S.progress = init.progress || Study.defaultProgress(init.dailyGoal);
    if (!S.progress.hardWords) S.progress.hardWords = [];
    render();

    window.lexis.onUpdate(applyUpdateState);
    window.lexis.getUpdate().then((u) => {
      const { notice, ...state } = u || {};
      applyUpdateState(state);
      if (notice && notice.type === 'success') toast(notice.message);
      else if (notice) alertModal('Güncelleme', notice.message);
    });
  });
})();
