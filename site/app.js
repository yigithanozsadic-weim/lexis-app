// Lexis App arayüzü (bağımlılıksız, tek sayfa).
(function () {
  const $app = document.getElementById('app');
  const $modal = document.getElementById('modal-root');
  const $toast = document.getElementById('toast-root');
  const L = Study.LETTERS;

  // ---------- Tema (açık / koyu / sistem) ----------
  // Tercih yalnız arayüzde (localStorage) saklanır; progress.json'a yazılmaz.
  const THEMES = { light: 'Açık', dark: 'Koyu', system: 'Sistem' };
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function themePref() { try { const t = localStorage.getItem('lexis.theme'); return THEMES[t] ? t : 'light'; } catch (e) { return 'light'; } }
  function applyTheme() {
    const t = themePref();
    const dark = t === 'dark' || (t === 'system' && darkQuery && darkQuery.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
  applyTheme();
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', applyTheme);

  const S = {
    data: null,
    license: null,
    progress: null,
    dailyGoal: 10,
    version: '',
    view: 'home',
    update: { phase: 'idle' },
    reviewQ: {}, // küratörlü tekrar soruları: 'weekly-1' -> { tests, qmap } | null (dosya yok -> dinamik)
    ui: { activating: false, actMsg: null, actOk: false, keyDraft: '', examDraft: null, resultFilter: 'all', hardIndex: 0, reviewFilter: 'all', wordsFilter: 'all', freeScope: 'all', freeSize: 10 }
  };

  // ---------- Yardımcılar ----------
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // Soru metni: önce kaçış, sonra **kelime** -> kalın (eş anlam sorularındaki vurgulu kelime).
  const qText = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // ---------- Kelime penceresi (soru metnindeki kelimeler) ----------
  // Sözlük: data/gloss/gloss.json (Princeton WordNet tanımları + Lexis/özgün Türkçe ve örnekler).
  // Cevabı ele verebilecek kelimeler (hedef kelimenin kendisi ya da eş/zıt anlamlısı, tanımında doğru şık geçen) işaretlenmez.
  let GL = null;
  const glossLemma = (tok) => {
    if (!GL) return null;
    const t = tok.toLowerCase();
    return GL.entries[t] ? t : GL.forms[t] || null;
  };
  function answerTerms(q) {
    const terms = new Set();
    const add = (x) => {
      if (!x) return;
      const t = String(x).toLowerCase().trim();
      terms.add(t);
      const l = glossLemma(t);
      if (l) terms.add(l);
    };
    add(q.options[q.answer]);
    (q.target || []).forEach((id) => { const w = words()[id]; if (w) add(w.word); });
    return [...terms];
  }
  function glossSafe(lemma, terms) {
    const e = GL.entries[lemma];
    const has = (txt) => terms.some((t) => new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(txt));
    if (terms.includes(lemma)) return false;
    const list = [...(e.syn || []), ...(e.ant || [])].map((x) => x.toLowerCase());
    if (list.some((x) => terms.includes(x))) return false;
    return !has(e.def || '') && !has(e.ex || '') && !has(list.join(' | '));
  }
  // Aktif test sorusunun metni: sözlükte olan kelimeler üzerine gelinince pencere açan <span> içine alınır.
  // Cevabı ele verebilecek kelimeler soru cevaplanana kadar soluk ve kilitli gösterilir; cevaptan sonra kart açılır.
  function qTextGloss(s, q, unlocked) {
    if (!GL) return qText(s);
    const terms = answerTerms(q);
    const wrap = (l, text, safe) => (safe || unlocked
      ? `<span class="gw" data-gw="${esc(l)}">${esc(text)}</span>`
      : `<span class="gw gw-locked" data-gw="${esc(l)}">${esc(text)}</span>`);
    const plain = (part) => {
      let out = '';
      let last = 0;
      const re = /[A-Za-z]+(?:-[A-Za-z]+)*/g;
      let m;
      while ((m = re.exec(part))) {
        out += esc(part.slice(last, m.index));
        const l = glossLemma(m[0]);
        out += l ? wrap(l, m[0], glossSafe(l, terms)) : esc(m[0]);
        last = m.index + m[0].length;
      }
      return out + esc(part.slice(last));
    };
    // **vurgulu** kelime eş anlam sorusunun hedefidir: her zaman korumalıdır.
    const bold = (w) => { const l = glossLemma(w); return l ? wrap(l, w, false) : esc(w); };
    return s.split(/(\*\*.+?\*\*)/).map((part) => (/^\*\*.+\*\*$/.test(part) ? `<strong>${bold(part.slice(2, -2))}</strong>` : plain(part))).join('');
  }
  let $pop = null;
  // Fare kelimeden baloncuğa geçerken kapanmasın diye kısa gecikmeyle kapanır; baloncuğun üzerindeyken açık kalır.
  let glossTimer = null;
  function glossHide() { clearTimeout(glossTimer); glossTimer = null; if ($pop) $pop.classList.remove('open'); }
  function glossHideSoon() { clearTimeout(glossTimer); glossTimer = setTimeout(glossHide, 220); }
  function glossShow(el) {
    const e = GL && GL.entries[el.dataset.gw];
    if (!e) return;
    clearTimeout(glossTimer);
    if (!$pop) {
      $pop = document.createElement('div'); $pop.className = 'gloss-pop'; $pop.setAttribute('role', 'tooltip'); document.body.appendChild($pop);
      $pop.addEventListener('mouseenter', () => clearTimeout(glossTimer));
      $pop.addEventListener('mouseleave', (ev) => { if (!(ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.gw'))) glossHideSoon(); });
    }
    if ($pop.classList.contains('open') && $pop.dataset.word === el.dataset.gw && $pop.dataset.locked === String(el.classList.contains('gw-locked'))) return;
    $pop.dataset.word = el.dataset.gw;
    $pop.dataset.locked = String(el.classList.contains('gw-locked'));
    $pop.scrollTop = 0;
    const locked = el.classList.contains('gw-locked');
    $pop.classList.toggle('locked', locked);
    const chips = (list, cls) => list.map((x) => `<span class="gp-chip ${cls}">${esc(x)}</span>`).join('');
    $pop.innerHTML = locked ? `<div class="gp-lock"><span class="gp-lock-icon">🔒</span><b>Cevaptan sonra açılır</b><p>Bu kelime cevabı ele verebilir. Soruyu cevaplayınca kartı görebilirsin.</p></div>` : `
      <div class="gp-head"><b>${esc(el.dataset.gw)}</b>${e.pos ? `<span class="gp-pos">${esc(e.pos)}</span>` : ''}</div>
      ${e.tr ? `<div class="gp-tr">${esc(e.tr)}</div>` : ''}
      <div class="gp-sec"><span class="gp-label">İngilizce anlam</span><p>${esc(e.def)}</p></div>
      ${e.ex ? `<div class="gp-sec"><span class="gp-label">Örnek</span><p class="gp-ex">${esc(e.ex)}</p></div>` : ''}
      ${e.syn && e.syn.length ? `<div class="gp-sec"><span class="gp-label">Eş anlamlılar</span><div class="gp-chips">${chips(e.syn, 'syn')}</div></div>` : ''}
      ${e.ant && e.ant.length ? `<div class="gp-sec"><span class="gp-label">Zıt anlamlılar</span><div class="gp-chips">${chips(e.ant, 'ant')}</div></div>` : ''}`;
    const r = el.getBoundingClientRect();
    const W = 300;
    const H = $pop.offsetHeight || 300;
    const left = Math.max(12, Math.min(r.left + r.width / 2 - W / 2, window.innerWidth - W - 12));
    const below = r.bottom + 10 + H < window.innerHeight;
    $pop.style.left = left + 'px';
    $pop.style.top = (below ? r.bottom + 10 : Math.max(12, r.top - 10 - H)) + 'px';
    $pop.classList.add('open');
  }

  function save() {
    window.lexis.saveProgress(S.progress);
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    $toast.appendChild(el);
    setTimeout(() => el.classList.add('out'), 2150);
    setTimeout(() => el.remove(), 2450);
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
    if (u.phase === 'installing') return '<button class="update-btn" disabled>Yeniden açılıyor…</button>';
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
    const free = Study.freeState(st).session;
    if (free) free.units.forEach((n) => need.add(n)); // yarım kalan serbest test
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
          ${brand('brand-lg')}
          <p>Uygulamayı kullanmaya başlamak için ürün anahtarını gir. İlk aktivasyon için internet bağlantısı gerekir; sonrasında uygulama çevrimdışı çalışır.</p>
          <form id="act-form" class="field">
            <label for="key">Ürün anahtarı</label>
            <input id="key" class="input" placeholder="LEXIS-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="characters"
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
        <div class="card exam-card">
          ${brand('brand-lg')}
          <h2 class="exam-title">Hangi sınava hazırlanıyorsun?</h2>
          <p class="muted lead">Seçimini daha sonra Ayarlar'dan değiştirebilirsin. Her sınavın ilerlemesi ayrı tutulur.</p>
          <div class="exam-options">
            <button class="exam-option ${d === 'YDS' ? 'selected' : ''}" data-action="pick-exam" data-exam="YDS">
              <span class="exam-check">${icon('check')}</span><h3>YDS</h3><p>Yabancı Dil Bilgisi Seviye Tespit Sınavı</p>
            </button>
            <button class="exam-option ${d === 'YDT' ? 'selected' : ''}" data-action="pick-exam" data-exam="YDT">
              <span class="exam-check">${icon('check')}</span><h3>YDT</h3><p>Yabancı Dil Testi (YKS 3. Oturum)</p>
            </button>
          </div>
          <div class="goal-card">
            <div><div class="stat-label">Günlük kelime hedefi</div>
              <div class="muted small">${goalHint()}</div></div>
            ${goalSeg()}
          </div>
          <div class="next-bar">
            <button class="btn btn-primary btn-lg" data-action="confirm-exam" ${d ? '' : 'disabled'}>Devam Et</button>
          </div>
          ${window.Transfer ? '<p class="muted small exam-transfer">Başka bir cihazda çalışıyor musun? <button class="link-btn" data-action="tr-import">İlerlemeni kodla yükle</button></p>' : ''}
        </div>
      </div>`;
  }

  // ---------- Günlük hedef (10 / 20 kelime) ----------
  function goalSeg(cls) {
    return `<div class="seg ${cls || ''}">${S.dailyGoalOptions.map((n) => `<button class="${S.dailyGoal === n ? 'active' : ''}" data-action="set-goal" data-goal="${n}">${n} kelime</button>`).join('')}</div>`;
  }

  function goalHint() {
    return '10 kelime: her gün 1 ünite · 20 kelime: her gün 2 ünite (YDS). YDT günlük setleri şimdilik 10 kelimedir.';
  }

  // ---------- Marka ve ikonlar ----------
  function brand(size) {
    return `<div class="brand ${size || ''}"><img class="brand-logo" src="assets/logo.png" alt="">
      <div><div class="brand-name">lexis</div><div class="brand-sub">YDS · YDT Kelime</div></div></div>`;
  }

  const ICON_PATHS = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    study: '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6.5A2.5 2.5 0 0 0 4 20.5 2.5 2.5 0 0 0 6.5 23H19v-5"/><path d="M8 7h7M8 11h5"/>',
    hard: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    book: '<path d="M2 5.5C4.5 4 8 4 12 6c4-2 7.5-2 10-.5V19c-2.5-1.5-6-1.5-10 .5-4-2-7.5-2-10-.5z"/><path d="M12 6v13.5"/>',
    brain: '<path d="M9 4a3 3 0 0 0-3 3v.2A3 3 0 0 0 4 10a3 3 0 0 0 1 2.2A3 3 0 0 0 6 17a3 3 0 0 0 3 3 3 3 0 0 0 3-3V7a3 3 0 0 0-3-3z"/><path d="M15 4a3 3 0 0 1 3 3v.2a3 3 0 0 1 2 2.8 3 3 0 0 1-1 2.2 3 3 0 0 1-1 4.8 3 3 0 0 1-3 3 3 3 0 0 1-3-3"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>',
    flame: '<path d="M12 22c4 0 7-2.7 7-6.8 0-3.6-2.4-5.8-4.2-8.2-.5 2-1.6 3.2-2.8 3.6C12.6 7.2 11 4.3 8.6 2c.2 3.3-3.6 6.4-3.6 11.2C5 19.3 8 22 12 22z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1V16h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/>'
  };
  const icon = (name, cls) => `<svg class="ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;

  // İnce ilerleme çubuğu (satır içi stil kullanmadan; CSP style-src 'self').
  const bar = (pct, cls) => `<svg class="bar ${cls || ''}" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
    <rect class="bar-bg" width="100" height="6" rx="3"/><rect class="bar-fg" width="${Math.max(0, Math.min(100, pct))}" height="6" rx="3"/></svg>`;

  // Dairesel ilerleme halkası.
  function ring(pct, big, small) {
    const r = 54;
    const c = 2 * Math.PI * r;
    const off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
    return `<div class="ring">
      <svg viewBox="0 0 132 132" aria-hidden="true"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#5EF0F7"/><stop offset="1" stop-color="#FF6FAE"/></linearGradient></defs>
        <circle class="ring-bg" cx="66" cy="66" r="${r}"/>
        <circle class="ring-fg" cx="66" cy="66" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 66 66)"/></svg>
      <div class="ring-c"><b>${big}</b><span>${small}</span></div></div>`;
  }

  // ---------- Ana yerleşim ----------
  function viewLayout(inner) {
    const nav = [
      ['home', 'home', 'Ana Sayfa'],
      ['study', 'study', 'Günlük Çalışma'],
      ['words', 'book', 'Kelime Listem'],
      ['hard', 'hard', 'Zor Kelimelerim', S.progress.hardWords.length],
      ['settings', 'settings', 'Ayarlar']
    ];
    return `
      <div class="layout">
        <aside class="sidebar">
          ${brand()}
          <nav class="nav">${nav.map(([id, ic, label, count]) => `
            <button class="nav-item ${S.view === id || (S.view === 'free' && id === 'home') ? 'active' : ''}" data-action="nav" data-view="${id}">
              ${icon(ic, 'nav-icon')}<span>${label}</span>
              ${count ? `<span class="nav-count">${count}</span>` : ''}
            </button>`).join('')}</nav>
          <div class="side-spacer"></div>
          <div class="update-slot" data-update-slot>${updateButton()}</div>
          <div class="side-goal">
            <div class="side-label">Günlük hedef</div>
            ${goalSeg('seg-dark')}
            <div class="side-exam"><span>Sınav</span><strong>${esc(S.progress.exam)}</strong></div>
          </div>
          <div class="side-foot"><span class="live-dot"></span>Lisans etkin · v${esc(S.version)}</div>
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

  // Günün dört adımı: kartlar, 1. test, 2. test, tekrar testi (durum + ilerleme çubuğu).
  function stageFlow(sess, ctx) {
    const order = Study.STAGES;
    const idx = sess ? order.indexOf(sess.stage) : -1;
    const n = ctx ? ctx.words.length : 0;
    const steps = [
      ['flashcards', 'Kelime Kartları', `${n} kart`],
      ['test1', '1. Test', '25 soru'],
      ['test2', '2. Test', '25 soru'],
      ['review', 'Tekrar Testi', '10 soru']
    ];
    return `<div class="flow">${steps.map(([key, label, sub], i) => {
      const k = order.indexOf(key);
      const resultIdx = key === 'flashcards' ? k : k + 1;
      let cls = '';
      let pct = 0;
      let info = sub;
      const t = sess && sess.tests ? sess.tests[key] : null;
      if (idx > resultIdx) {
        cls = 'done'; pct = 100;
        if (t && t.finished && ctx) info = `%${Study.score(t, ctx.qmap).percent} başarı`;
        else if (key === 'flashcards') info = 'Tamamlandı';
      } else if (idx >= k) {
        cls = 'current';
        if (key === 'flashcards') { pct = n ? ((sess.cardIndex + 1) / n) * 100 : 0; info = `${sess.cardIndex + 1} / ${n} kart`; }
        else if (t) { const a = Object.keys(t.answers).length; pct = (a / t.ids.length) * 100; info = `${a} / ${t.ids.length} cevaplandı`; }
        else { pct = 100; info = 'Analiz hazır'; }
      }
      return `<div class="flow-step ${cls}"><div class="flow-n">${cls === 'done' ? icon('check') : i + 1}</div>
        <b>${label}</b><span>${info}</span>${bar(pct)}</div>`;
    }).join('')}</div>`;
  }

  const POS_SHORT = { verb: 'v.', noun: 'n.', adjective: 'adj.', adverb: 'adv.' };
  const posShort = (pos) => POS_SHORT[pos] || (/phrasal|phrase/i.test(pos || '') ? 'phr.' : '');
  const wordChips = (list) => `<div class="word-list">${list.map((w) => `<span class="chip">${esc(w.word)}${posShort(w.pos) ? `<em>${posShort(w.pos)}</em>` : ''}</span>`).join('')}</div>`;

  // Ana sayfa istatistikleri (geçmiş kayıtlarından hesaplanır).
  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  function homeStats(st) {
    const hist = st.history;
    const done = new Set(hist.map((h) => dayKey(new Date(h.completedAt))));
    let streak = 0;
    const cur = new Date();
    if (!done.has(dayKey(cur))) cur.setDate(cur.getDate() - 1);
    while (done.has(dayKey(cur))) { streak++; cur.setDate(cur.getDate() - 1); }
    const today = new Date();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const week = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((label, i) => {
      const d = new Date(monday); d.setDate(monday.getDate() + i);
      return { label, done: done.has(dayKey(d)), today: dayKey(d) === dayKey(today) };
    });
    let solved = 0; let pctSum = 0; let pctN = 0;
    hist.forEach((h) => Object.entries(h.scores || {}).forEach(([k, s]) => {
      solved += s.total || 0;
      if (k === 'test1' || k === 'test2') { pctSum += s.percent || 0; pctN++; }
    }));
    solved += Study.freeState(st).solved;
    const studied = hist.reduce((n, h) => n + (h.wordCount || S.dailyGoal), 0);
    const cfg = S.data.words.exams[S.progress.exam] || {};
    const available = unitMode()
      ? (cfg.units || []).length * 10
      : (cfg.days || []).reduce((n, d) => n + Math.min(S.dailyGoal, (d.words || []).length), 0);
    return { streak, week, solved, avg: pctN ? Math.round(pctSum / pctN) : null, studied, available };
  }

  const unitTitle = (n) => {
    const u = ((S.data.words.exams[S.progress.exam] || {}).units || []).find((x) => x.unit === n);
    return u && u.title ? u.title.replace(/^.*?—\s*/, '') : '';
  };

  // ---------- Ana Sayfa ----------
  function viewHome() {
    const ctx = dayContext();
    const st = examState();
    const sess = st.session;
    const rv = unitMode() ? Study.pendingReview(S.data, S.progress, S.dailyGoal) : null;
    const hs = homeStats(st);
    const pct = hs.available ? Math.min(100, Math.round((hs.studied / hs.available) * 100)) : 0;
    const ringHtml = ring(pct, `%${pct}`, `${esc(S.progress.exam)} yolculuğu<br>${Math.min(hs.studied, hs.available)} / ${hs.available} kelime`);
    const exam = esc(S.progress.exam);
    let hero;
    if (rv) {
      const started = rv.stage && rv.stage !== 'overview';
      hero = `<div class="card hero">
          <div class="hero-body">
            <span class="hero-tag">${Study.REVIEW_LABELS[rv.type].toUpperCase()} GENEL TEKRAR</span>
            <h2>${Study.REVIEW_LABELS[rv.type]} Genel Tekrar hazır</h2>
            <p>${started ? 'Kaldığın yer: ' + REVIEW_STAGE_LABELS[rv.stage] : `Gün ${rv.fromDay}–${rv.toDay} kelimelerini gözden geçir, ardından 2 × 25 soruluk kontrol testini çöz.`}</p>
            <div class="hero-actions"><button class="btn btn-white btn-lg" data-action="nav" data-view="study">${icon('play')}${started ? 'Devam Et' : 'Tekrara Başla'}</button></div>
          </div>${ringHtml}</div>`;
    } else if (ctx) {
      const title = ctx.day.units && ctx.day.units.length === 1 ? unitTitle(ctx.day.units[0]) : '';
      hero = `<div class="card hero">
          <div class="hero-body">
            <span class="hero-tag">GÜN ${ctx.dayNo}${ctx.day.units ? ' · ' + unitsLabel(ctx.day.units).toLocaleUpperCase('tr-TR') : ''}</span>
            <h2>${sess ? 'Kaldığın yerden devam et' : `Bugün ${ctx.words.length} yeni kelime seni bekliyor`}</h2>
            <p>${sess ? `Şu anki adım: ${STAGE_LABELS[sess.stage]}.` : 'Kartlarla öğren, iki testle pekiştir, tekrar testiyle kalıcı hale getir.'}${title ? ` <span class="hero-topic">${esc(title)}</span>` : ''}</p>
            <div class="hero-actions">
              <button class="btn btn-white btn-lg" data-action="nav" data-view="study">${icon('play')}${sess ? 'Devam Et' : 'Çalışmaya Başla'}</button>
              <button class="btn btn-glass btn-lg" data-action="nav" data-view="hard">Zor Kelimelerim</button>
            </div>
          </div>${ringHtml}</div>`;
    } else {
      hero = `<div class="card hero"><div class="hero-body"><span class="hero-tag">TEBRİKLER</span>
          <h2>Tüm setler tamamlandı</h2><p>Yeni kelime setleri eklendiğinde kaldığın yerden devam edeceksin.</p>
          <div class="hero-actions"><button class="btn btn-white btn-lg" data-action="nav" data-view="hard">Zor Kelimelerimi Çalış</button></div>
        </div>${ringHtml}</div>`;
    }

    let nextReview = '';
    if (unitMode()) {
      const rvs = Study.reviewState(st);
      const left = Math.max(0, 7 - (st.history.length - rvs.lastWeeklyAt));
      nextReview = rv ? 'Hazır' : `${left} gün`;
    }
    const weekCard = `<div class="card week-card">
        <h3>Bu hafta</h3>
        <div class="streak"><span class="streak-n">${hs.streak}</span><span class="muted">${hs.streak ? 'gün üst üste çalıştın' : 'gün seri · bugün başla!'}</span></div>
        <div class="week">${hs.week.map((d) => `<div><i class="${d.done ? 'd' : d.today ? 't' : ''}"></i>${d.label}</div>`).join('')}</div>
        <div class="mini">
          <div><b>${hs.avg == null ? '—' : '%' + hs.avg}</b><span>Ortalama başarı</span></div>
          ${unitMode() ? `<div><b>${nextReview}</b><span>Haftalık tekrara</span></div>` : `<div><b>${ctx ? 'Gün ' + ctx.dayNo : '—'}</b><span>Sıradaki set</span></div>`}
        </div>
      </div>`;

    const tiles = [
      ['book', 'cyan', unitMode() ? Study.unitIndexOf(st) : st.history.length, unitMode() ? 'Tamamlanan ünite' : 'Tamamlanan gün'],
      ['brain', 'violet', hs.studied, 'Çalışılan kelime'],
      ['hard', 'pink', S.progress.hardWords.length, 'Zor kelime'],
      ['target', 'amber', hs.solved, 'Çözülen soru']
    ];

    const last = st.history.slice(-4).reverse();
    const pctPill = (label, s) => (s ? `<i class="${s.percent < 70 ? 'low' : ''}">${label} %${s.percent}</i>` : '');
    const reviewBanner = unitMode()
      ? `<div class="review-banner">${icon('calendar')}<div><b>${rv ? `${Study.REVIEW_LABELS[rv.type]} Genel Tekrar hazır` : 'Haftalık Genel Tekrar'}</b>
          <span>${rv ? '2 × 25 soruluk kontrol testi seni bekliyor' : `${nextReview} sonra açılır · 2 × 25 soruluk kontrol testi`}</span></div></div>`
      : '';

    return `
      <div class="page-head home-head"><div><h1>Merhaba!</h1><p>${exam} hazırlığında bugün de bir adım ileri.</p></div>
        <div class="head-chips"><span class="hchip">${icon('flame')}${hs.streak} gün seri</span><span class="hchip">${icon('book')}${hs.studied} kelime</span></div></div>
      <div class="home-top">${hero}${weekCard}</div>
      <div class="tiles">${tiles.map(([ic, tone, v, label]) => `
        <div class="card tile"><div class="tile-ico ${tone}">${icon(ic)}</div><div><div class="stat-value">${v}</div><div class="stat-label">${label}</div></div></div>`).join('')}
      </div>
      ${freeBanner()}
      <div class="home-bottom">
        <div class="card">
          <div class="card-head"><h3>Bugünün akışı</h3>${ctx ? `<span class="card-meta">${ctx.day.units ? unitsLabel(ctx.day.units) + ' · ' : ''}${ctx.words.length} kelime</span>` : ''}</div>
          ${stageFlow(sess, ctx)}
          ${ctx ? wordChips(ctx.words) : ''}
        </div>
        <div class="card">
          ${reviewBanner}
          <div class="card-head ${reviewBanner ? 'spaced' : ''}"><h3>Son çalışmalar</h3></div>
          ${last.length ? `<div class="hist">${last.map((h) => `
            <div class="hist-row"><div class="hist-day">G${h.day}</div>
              <div class="hist-txt"><b>${h.units ? unitsLabel(h.units) : 'Gün ' + h.day}</b><span>${new Date(h.completedAt).toLocaleDateString('tr-TR')}</span></div>
              <div class="hist-sc">${pctPill('T1', h.scores.test1)}${pctPill('T2', h.scores.test2)}</div></div>`).join('')}</div>`
            : '<p class="muted empty-note">Henüz tamamlanmış bir gün yok. İlk gününe başlayınca sonuçların burada görünecek.</p>'}
        </div>
      </div>`;
  }

  // ---------- Serbest karışık test ----------
  const FREE_SCOPES = { all: 'Bitirdiğin tüm kelimeler', recent: 'Son çalıştıkların', hard: 'Zor Kelimelerim' };
  const freeSession = () => Study.freeState(examState()).session;

  // Ana sayfa kartı: en az bir ünite / gün tamamlanınca görünür.
  function freeBanner() {
    const n = Study.completedGroups(S.data, S.progress).length;
    if (!n) return '';
    const s = freeSession();
    const text = !s ? 'Bitirdiğin kelimelerden 10, 25 ya da 50 karışık soru. Günlük planını etkilemez.'
      : s.stage === 'result' ? 'Son testinin analizi hazır.'
        : `Yarım kalan testin var: ${Object.keys(s.test.answers).length} / ${s.test.ids.length} cevaplandı.`;
    return `<div class="card free-card"><div class="tile-ico violet">${icon('target')}</div>
        <div class="free-txt"><h3>Serbest Test</h3><p>${text}</p></div>
        <button class="btn btn-primary" data-action="free-open">${s ? 'Devam Et' : 'Test Çöz'}</button></div>`;
  }

  function freePool(scope) {
    return Study.freePool(S.data, S.progress.exam, Study.freeGroups(S.data, S.progress, scope), scope === 'hard' ? S.progress.hardWords : null);
  }

  // Süren testin soruları; içerik değiştiği için bir soru artık yoksa null.
  function freeQmap() {
    const s = freeSession();
    if (!s) return null;
    const { qmap } = Study.freePool(S.data, S.progress.exam, s.units);
    return s.test.ids.every((id) => qmap[id]) ? qmap : null;
  }

  function viewFree() {
    const s = freeSession();
    if (s) {
      const qmap = freeQmap();
      if (!qmap) {
        return `<div class="card empty-state"><div class="big">!</div><h2>Bu testin soruları açılamadı</h2>
          <p>Ünite içeriği değişmiş ya da okunamamış olabilir. Bu testi kapatıp yenisini başlatabilirsin; günlük ilerlemen etkilenmez.</p>
          <button class="btn btn-primary" data-action="free-close">Yeni Test Hazırla</button></div>`;
      }
      if (s.stage === 'result') return resultView('Serbest Test · Cevap Anahtarı', s.test, qmap, ['free-close', 'Yeni Test Hazırla →'], '');
      return testView('Serbest Test', `${FREE_SCOPES[s.scope] || FREE_SCOPES.all} · ${s.test.ids.length} soru. Cevap anahtarı test sonunda gösterilir.`, s.test, qmap, false)
        + '<div class="next-bar"><button class="btn btn-ghost btn-sm" data-action="free-quit">Testi Bırak</button></div>';
    }
    const pools = Object.keys(FREE_SCOPES).map((k) => { const p = freePool(k); return [k, Object.keys(p.byWord).length, Object.keys(p.qmap).length]; });
    if (!pools[0][1]) {
      return `<div class="card empty-state"><div class="big">${icon('target')}</div><h3>Önce bir ünite bitir</h3>
        <p>Serbest test, tamamladığın ünitelerin kelimelerinden hazırlanır.</p>
        <button class="btn btn-primary" data-action="nav" data-view="study">Günlük Çalışmaya Git</button></div>`;
    }
    const cur = pools.find(([k, n]) => k === S.ui.freeScope && n) || pools[0];
    const total = Math.min(S.ui.freeSize, cur[2]);
    const log = Study.freeState(examState()).log.slice(-5).reverse();
    return `
      <div class="page-head"><div><h1>Serbest Test</h1><p>Bitirdiğin kelimelerden karışık sorular. Bir süredir sorulmayan kelimeler önce gelir.</p></div></div>
      <div class="card">
        <h3>Hangi kelimeler?</h3>
        <div class="free-scopes">${pools.map(([k, n]) => `
          <button class="free-scope ${k === cur[0] ? 'active' : ''}" data-action="free-scope" data-scope="${k}" aria-pressed="${k === cur[0]}" ${n ? '' : 'disabled'}>
            <b>${FREE_SCOPES[k]}</b><span>${n ? `${n} kelime` : k === 'hard' ? 'Listende bitirdiğin ünitelerden kelime yok' : 'Kelime yok'}</span></button>`).join('')}</div>
        <h3>Kaç soru?</h3>
        <div class="seg">${Study.FREE_SIZES.map((n) => `<button class="${n === S.ui.freeSize ? 'active' : ''}" data-action="free-size" data-size="${n}">${n} soru</button>`).join('')}</div>
        ${total < S.ui.freeSize ? `<p class="muted free-note">Bu seçimde ${total} soru var; test ${total} soruyla başlar.</p>` : ''}
        <div class="next-bar"><button class="btn btn-primary btn-lg" data-action="free-start">${icon('play')}${total} Soruyla Başla</button></div>
      </div>
      ${log.length ? `<div class="card free-log"><h3>Son serbest testler</h3><div class="hist">${log.map((x) => `
        <div class="hist-row"><div class="hist-txt"><b>${FREE_SCOPES[x.scope] || FREE_SCOPES.all}</b><span>${new Date(x.completedAt).toLocaleDateString('tr-TR')}</span></div>
          <div class="hist-sc"><i class="${x.score.percent < 70 ? 'low' : ''}">${x.score.correct} / ${x.score.total}</i></div></div>`).join('')}</div></div>` : ''}`;
  }

  // ---------- İlerleme aktarımı (kod / dosya, sunucusuz) ----------
  const UNDO_KEY = 'lexis.transfer.undo';
  const undoCopy = () => { try { const u = JSON.parse(localStorage.getItem(UNDO_KEY)); return u && u.progress ? u : null; } catch (e) { return null; } };
  const fmtDate = (x) => new Date(x).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

  function transferRow() {
    if (!window.Transfer) return '';
    const u = undoCopy();
    return `<div class="settings-row"><div><h3>İlerlemeni başka cihaza taşı</h3>
          <p>Bu cihazdan kodu al, diğer cihazdaki Lexis'te "Kodla yükle"ye yapıştır. İnternet gerekmez; lisansın koda girmez.</p></div>
          <div class="btn-row"><button class="btn btn-ghost" data-action="tr-export">Kodu al</button><button class="btn btn-ghost" data-action="tr-import">Kodla yükle</button></div></div>
        ${u ? `<div class="settings-row"><div><h3>Son yüklemeyi geri al</h3><p>${fmtDate(u.at)} tarihinde kod yüklenmeden önceki ilerlemene döner.</p></div>
          <button class="btn btn-danger-soft" data-action="tr-undo">Geri al</button></div>` : ''}`;
  }

  // Özel içerikli pencere. actions: { ad: async () => kapansın mı }
  function sheet(title, html, buttons, handlers) {
    $modal.innerHTML = `<div class="modal-backdrop"><div class="card modal modal-sheet" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${html}
      <div class="modal-actions">${buttons.map(([label, id, cls]) => `<button class="btn ${cls || 'btn-ghost'}" data-m="${id}">${esc(label)}</button>`).join('')}</div></div></div>`;
    const close = () => { $modal.innerHTML = ''; $modal.onclick = null; };
    let busy = false;
    $modal.onclick = async (e) => {
      const b = e.target.closest('[data-m]');
      if (!b || busy) return;
      if (b.dataset.m === 'close') { close(); return; }
      busy = true;
      try { if (await handlers[b.dataset.m](b)) close(); } finally { busy = false; }
    };
    return close;
  }

  // Android uygulamasında (WebView) dosya indirme yok; iPhone'da paylaşma menüsü, diğerlerinde indirme.
  const CODE_FILE = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `lexis-ilerleme-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.txt`; };
  function fileMode() {
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return null;
    if (window.matchMedia('(pointer: coarse)').matches) {
      try { if (navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.txt', { type: 'text/plain' })] })) return 'share'; } catch (e) { /* desteklenmiyor */ }
      return null;
    }
    return 'download';
  }

  async function transferExport() {
    let code;
    try { code = await Transfer.encode(S.progress, { version: S.version }); } catch (e) { alertModal('Kod hazırlanamadı', 'Lütfen tekrar dene.'); return; }
    const mode = fileMode();
    sheet('Aktarım kodu', `<p>Kodu kopyalayıp kendine gönder. Diğer cihazda <b>Ayarlar > Kodla yükle</b>'ye yapıştır. Kod uzunsa birkaç mesaja bölünebilir; hepsini sırayla yapıştırman yeterli.</p>
      <textarea class="input code-box" readonly rows="5" aria-label="Aktarım kodu">${esc(code)}</textarea>`,
    [['Kapat', 'close'], ...(mode ? [[mode === 'share' ? 'Dosya olarak paylaş' : 'Dosyaya kaydet', 'file']] : []), ['Kodu kopyala', 'copy', 'btn-primary']], {
      copy: async (b) => {
        const ta = $modal.querySelector('textarea');
        let ok = false;
        try { await navigator.clipboard.writeText(code); ok = true; } catch (e) {
          ta.focus(); ta.select(); ta.setSelectionRange(0, code.length);
          try { ok = document.execCommand('copy'); } catch (e2) { /* elle kopyalanır */ }
        }
        if (b.isConnected) b.textContent = ok ? 'Kopyalandı ✓' : 'Kodu seçip elle kopyala';
      },
      file: async () => {
        if (mode === 'share') {
          try { await navigator.share({ files: [new File([code], CODE_FILE(), { type: 'text/plain' })] }); } catch (e) { if (e.name !== 'AbortError') toast('Paylaşılamadı; kodu kopyalayabilirsin'); }
          return;
        }
        const url = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
        const a = document.createElement('a');
        a.href = url; a.download = CODE_FILE();
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    });
  }

  function transferImport() {
    sheet('Kodla yükle', `<p>Diğer cihazda <b>Ayarlar > Kodu al</b> ile aldığın kodu yapıştır ya da kaydettiğin dosyayı seç.</p>
      <textarea class="input code-box" rows="5" aria-label="Aktarım kodu" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="LXP2…"></textarea>
      <label class="file-pick">Dosyadan seç<input type="file" accept=".txt,text/plain"></label>
      <p class="form-error" role="alert"></p>`,
    [['Vazgeç', 'close'], ['Devam', 'next', 'btn-primary']], {
      next: async () => {
        const err = $modal.querySelector('.form-error');
        err.textContent = '';
        try {
          const got = await Transfer.decode($modal.querySelector('textarea').value);
          transferConfirm(got);
        } catch (e) { err.textContent = e.message || 'Kod açılamadı.'; }
      }
    });
    $modal.querySelector('input[type=file]').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const err = $modal.querySelector('.form-error');
      const box = $modal.querySelector('textarea');
      err.textContent = '';
      try { if (f.size > 2000000) throw new Error('büyük'); box.value = (await f.text()).trim(); } catch (x) { err.textContent = 'Dosya okunamadı.'; }
    });
  }

  function summaryHtml(label, progress) {
    const s = Transfer.summary(progress);
    return `<div class="tr-side"><b>${label}</b>
      ${s.exams.length ? s.exams.map((x) => `<span>${esc(x.exam)}: ${x.days} gün tamamlandı${x.open ? ' + yarım kalan çalışma' : ''}</span>`).join('') : '<span>Tamamlanan gün yok</span>'}
      <span>${s.hard} zor kelime</span><span>${s.last ? 'Son çalışma: ' + fmtDate(s.last) : ''}</span></div>`;
  }

  function transferConfirm(got) {
    const days = (p) => Transfer.summary(p).exams.reduce((n, x) => n + x.days, 0);
    const warn = [];
    if (days(got.progress) < days(S.progress)) warn.push('Bu cihazda daha fazla tamamlanmış gün var. Yüklersen kodun içindeki daha eski ilerlemeye dönersin.');
    if (got.version && Transfer.newer(got.version, S.version)) warn.push('Kod Lexis\'in daha yeni bir sürümünden. Yeni ünitelerin kelimeleri kaybolmasın diye önce bu cihazdaki Lexis\'i güncelle.');
    const text = JSON.stringify({ at: new Date().toISOString(), progress: S.progress });
    sheet('Bu ilerleme yüklensin mi?', `<div class="tr-compare">${summaryHtml('Bu cihaz (değişecek)', S.progress)}${summaryHtml('Koddaki ilerleme' + (got.at ? ' · ' + fmtDate(got.at) : ''), got.progress)}</div>
      ${warn.map((w) => `<p class="tr-warn">${esc(w)}</p>`).join('')}
      <p>İki ilerleme birleştirilmez; bu cihazdakinin yerine koddaki geçer. Sonradan Ayarlar'dan geri alabilirsin.</p><p class="form-error" role="alert"></p>`,
    [['Vazgeç', 'close'], ['Yükle', 'ok', 'btn-primary']], {
      ok: async () => {
        const err = $modal.querySelector('.form-error');
        // Geri alma kopyası yazılamıyorsa mevcut ilerlemenin üstüne yazılmaz.
        const before = localStorage.getItem(UNDO_KEY);
        try { localStorage.setItem(UNDO_KEY, text); } catch (e) { err.textContent = 'Bu cihazda yer kalmadığı için geri alma kopyası saklanamadı; ilerlemen değiştirilmedi.'; return false; }
        if (await replaceProgress(got.progress)) { toast('İlerleme yüklendi'); return false; }
        if (before) localStorage.setItem(UNDO_KEY, before); else localStorage.removeItem(UNDO_KEY);
        err.textContent = 'İlerleme kaydedilemedi; bu cihazdaki ilerlemen değişmedi.';
        return false;
      }
    });
  }

  // Yeni ilerlemeyi kaydeder ve uygulamayı (yeniden yüklemeden) onunla baştan açar; init içeriği ve kayıtları uyumlar.
  async function replaceProgress(progress) {
    try {
      const r = await window.lexis.saveProgress(progress);
      if (!r || !r.ok) return false;
    } catch (e) { return false; }
    $modal.innerHTML = ''; $modal.onclick = null;
    applyInit(await window.lexis.init());
    S.view = 'home';
    S.reviewQ = {};
    Object.assign(S.ui, { examDraft: null, resultFilter: 'all', hardIndex: 0, reviewFilter: 'all', wordsFilter: 'all', wordsQuery: '', freeScope: 'all' });
    await refresh(true).catch(() => render(true));
    return true;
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
        ${w.antonyms && w.antonyms.length ? `<div class="fc-section-label">Zıt anlamlılar</div>
        <div class="chips">${w.antonyms.map((s) => `<span class="chip chip-ant">${esc(s)}</span>`).join('')}</div>` : ''}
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
      ${bar(((i + 1) / ctx.words.length) * 100, 'bar-page')}
      ${flashcard(w)}
      <div class="flash-nav">
        <button class="btn btn-ghost" data-action="card-prev" ${i === 0 ? 'disabled' : ''}>← Önceki</button>
        <div class="dots">${ctx.words.map((x, k) => `<span class="${k <= i ? 'on' : ''} ${k === i ? 'cur' : ''} ${isHard(x.id) ? 'hard' : ''}"></span>`).join('')}</div>
        ${lastCard
          ? '<button class="btn btn-primary" data-action="go-test1">Sorulara Geç →</button>'
          : '<button class="btn btn-navy" data-action="card-next">Sonraki →</button>'}
      </div>`;
  }

  // ---------- İpucu ----------
  // Sorunun kendi ipucu (hint) varsa o; yoksa hedef kelimenin Türkçe anlamından üretilir.
  // Doğru şıkkı doğrudan söylemez: aranan anlamı ve varsa zıt anlamlı çeldiriciyi gösterir.
  const POS_TR = { verb: 'fiil', noun: 'isim', adjective: 'sıfat', adverb: 'zarf' };
  const posTr = (pos) => POS_TR[pos] || (/phrasal|phrase/i.test(pos || '') ? 'kalıp (phrasal verb)' : 'kelime');
  function shortMeaning(m) {
    const parts = [];
    let cur = '';
    let depth = 0;
    for (const ch of String(m || '')) {
      if (ch === '(') depth++;
      if (ch === ')') depth = Math.max(0, depth - 1);
      if ((ch === ',' || ch === ';') && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    return parts.map((p) => p.trim()).filter(Boolean).slice(0, 2).join(', ');
  }
  const stem4 = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 4);
  function hintFor(q) {
    if (q.hint) return q.hint;
    const ws = (q.target || []).map((id) => words()[id]).filter((w) => w && w.meaning);
    const bold = /\*\*(.+?)\*\*/.exec(q.text || '');
    const correct = q.options[q.answer];
    const w = (bold && ws.find((x) => stem4(x.word) === stem4(bold[1]))) || ws.find((x) => stem4(x.word) === stem4(correct)) || ws[0];
    const wrong = L.filter((l) => l !== q.answer);
    if (!w) {
      const h = [...String(q.id)].reduce((a, c) => a + c.charCodeAt(0), 0);
      const a = wrong[h % 4];
      const b = wrong[(h + 2) % 4];
      return `“${q.options[a]}” ve “${q.options[b]}” şıklarını gönül rahatlığıyla eleyebilirsin.`;
    }
    const meaning = shortMeaning(w.meaning);
    let text = bold
      ? `Kalın yazılan kelime “${meaning}” anlamına geliyor. Şıklarda bu anlamı karşılayan kelimeyi ara.`
      : `Boşluğa “${meaning}” anlamında bir ${posTr(w.pos)} gelmeli.`;
    const ants = (w.antonyms || []).map((a) => String(a).toLowerCase());
    const trap = wrong.find((l) => ants.includes(String(q.options[l]).toLowerCase()));
    if (trap) text += ` “${q.options[trap]}” ise tam tersi anlama geliyor; onu eleyebilirsin.`;
    return text;
  }

  // ---------- Test ----------
  const TEST_TITLES = { test1: '1. Test', test2: '2. Test', review: 'Tekrar Testi', cp1: 'Kontrol Testi 1', cp2: 'Kontrol Testi 2' };

  function viewTest(ctx, sess, key) {
    const t = sess.tests[key];
    const subtitle = key === 'review'
      ? 'Hâlâ zorlandığın kelimelere odaklanan 10 soru. Cevap anahtarı test sonunda gösterilir.'
      : `Günün ${ctx.words.length} kelimesini içeren ${t.ids.length} soru. Cevap anahtarı test sonunda gösterilir.`;
    return testView(TEST_TITLES[key], subtitle, t, ctx.qmap, true);
  }

  function testView(title, subtitle, t, qmap, canPeek) {
    const q = qmap[t.ids[t.current]];
    const chosen = t.answers[q.id];
    const answered = Object.keys(t.answers).length;
    const hintOpen = !!(t.hints && t.hints[q.id]);
    return `
      <div class="page-head"><div><h1>${title}</h1><p>${subtitle}</p></div>
        <span class="badge badge-navy">${answered} / ${t.ids.length} cevaplandı</span></div>
      ${bar((answered / t.ids.length) * 100, 'bar-page')}
      <div class="test-layout">
        <div>
          <div class="card question-card">
            <div class="q-meta"><span class="badge">${esc(q.type)}</span>
              <div class="q-meta-r"><span class="muted">Soru ${t.current + 1} / ${t.ids.length}</span>
                <button class="btn btn-sm hint-btn ${hintOpen ? 'open' : ''}" data-action="hint" ${hintOpen ? 'disabled' : ''} title="İpucu (H)">${icon('bulb')}${hintOpen ? 'İpucu açık' : 'İpucu'}</button></div></div>
            <div class="q-body">
            <div class="q-text">${qTextGloss(q.text, q, !!chosen)}</div>
            ${hintOpen ? `<div class="hint-box">${icon('bulb')}<div><b>İpucu</b>${esc(hintFor(q))}</div></div>` : ''}
            <div class="options">
              ${L.map((letter) => `
                <button class="option ${chosen === letter ? 'selected' : ''}" data-action="answer" data-letter="${letter}">
                  <span class="letter">${letter}</span><span class="otext">${esc(q.options[letter])}</span>
                </button>`).join('')}
            </div>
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
          <div class="legend">Klavye: A–E ile şık seç, ← → ile gezin, H ile ipucu al${canPeek ? ', K ile kelimelere bak' : ''}.</div>
          ${canPeek ? `<button class="btn btn-soft peek-btn" data-action="peek-words" title="Günün kelimeleri (K)">${icon('book')}Kelimelere Bak</button>` : ''}
          <button class="btn btn-primary" data-action="finish-test">Testi Bitir</button>
        </div>
      </div>`;
  }

  // Şu an çözülen test: günlük testler ya da haftalık/aylık kontrol testleri.
  function activeTest() {
    if (S.view === 'free' && S.progress.exam) {
      const s = freeSession();
      const qmap = s && s.stage === 'test' ? freeQmap() : null;
      return qmap ? { t: s.test, done: () => { Study.finishFree(examState(), qmap); } } : null;
    }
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
      weakInfo = `<div class="card weak-card">
        <h3>Tekrar testinin odaklanacağı kelimeler</h3>
        ${list.length
          ? `<div class="word-list">${list.map((id) => `<span class="chip">${esc(words()[id].word)}</span>`).join('')}</div>`
          : '<p class="muted empty-note">Hiç hatan yok! Tekrar testi günün kelimelerini genel olarak pekiştirecek.</p>'}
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
    const hints = t.hints || {};
    const hintCount = t.ids.filter((id) => hints[id]).length;

    return `
      <div class="page-head"><div><h1>${title}</h1><p>Toplu sonuçlar ve hata analizi.${hintCount ? ` ${hintCount} soruda ipucu kullandın.` : ''}</p></div></div>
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
        ${shown.length ? shown.map((id) => reviewItem(ctx.qmap[id], t.answers[id], t.ids.indexOf(id) + 1, hints[id])).join('')
          : '<div class="card empty-state"><div class="big">🎉</div><h3>Yanlışın yok</h3><p>Bu testteki tüm soruları doğru cevapladın.</p></div>'}
      </div>
      <div class="next-bar"><button class="btn btn-primary btn-lg" data-action="${next[0]}">${next[1]}</button></div>`;
  }

  function reviewItem(q, chosen, no, usedHint) {
    const status = !chosen ? 'empty' : chosen === q.answer ? 'ok' : 'bad';
    const statusText = { ok: 'Doğru', bad: 'Yanlış', empty: 'Boş' }[status];
    const cls = status === 'ok' ? '' : status === 'bad' ? 'wrong' : 'empty';
    const allHard = q.target.every(isHard);
    return `
      <div class="card review-item ${cls}">
        <div class="ri-head"><span class="badge">${no}. soru · ${esc(q.type)}</span>${usedHint ? `<span class="ri-hint">${icon('bulb')}İpucu kullanıldı</span>` : ''}<span class="ri-status ${status}">${statusText}</span></div>
        <div class="q-text q-text-sm">${qText(q.text)}</div>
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
          <span>Doğru cevap: <strong class="ok-text">${q.answer}</strong></span>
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
          <div class="card-head"><h3>Bugünün planı</h3>${ctx.day.units && ctx.day.units.length === 1 && unitTitle(ctx.day.units[0]) ? `<span class="card-meta">${esc(unitTitle(ctx.day.units[0]))}</span>` : ''}</div>
          <p class="muted lead">Önce ${ctx.words.length} kelimelik kartları incele, ardından 25 soruluk iki test ve hatalarına odaklanan 10 soruluk tekrar testini çöz.</p>
          ${stageFlow(null, ctx)}
          ${wordChips(ctx.words)}
          <div class="next-bar"><button class="btn btn-primary btn-lg" data-action="start-day">${icon('play')}Çalışmaya Başla</button></div>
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
      <div class="grid-3 mb">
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
          : '<div class="card empty-state full-row"><p>Bu filtrede kelime yok.</p></div>'}
      </div>
      <div class="next-bar">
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
        <div class="dots">${list.map((x, k) => `<span class="${k === i ? 'on cur' : ''}"></span>`).join('')}</div>
        <button class="btn btn-navy" data-action="hard-next" ${i === list.length - 1 ? 'disabled' : ''}>Sonraki →</button>
      </div>`;
  }

  // ---------- Kelime Listem ----------
  // Bir kelimenin liste kartı: anlam, eş anlamlılar ve açılır örnek cümleler.
  function wordEntry(w, withStar) {
    const ex = Array.isArray(w.examples) && w.examples.length ? w.examples : (w.example ? [{ en: w.example, tr: w.exampleTr }] : []);
    const search = [w.word, w.meaning, ...(w.synonyms || []), ...(w.antonyms || [])].join(' ').toLocaleLowerCase('tr-TR');
    return `
      <div class="card rv-word wl-word ${isHard(w.id) ? 'hard' : ''}" data-search="${esc(search)}">
        <div class="rv-head">
          <div><div class="rv-term">${esc(w.word)}</div><div class="fc-pos">${esc(w.pos)}</div></div>
          ${withStar ? `<button class="rv-star" data-action="toggle-hard" data-word="${w.id}" title="${isHard(w.id) ? 'Zor Kelimelerimden çıkar' : 'Zor Kelimelerime ekle'}">${isHard(w.id) ? '★' : '☆'}</button>` : ''}
        </div>
        <div class="rv-meaning">${esc(w.meaning)}</div>
        <div class="rv-syn">${(w.synonyms || []).slice(0, 4).map(esc).join(' · ')}</div>
        ${w.antonyms && w.antonyms.length ? `<div class="rv-ant"><span>Zıt:</span> ${w.antonyms.slice(0, 4).map(esc).join(' · ')}</div>` : ''}
        ${ex.length ? `<details class="wl-ex"><summary>Örnek cümleler (${ex.length})</summary>${ex.map((e) => `
          <div class="wl-ex-item"><div class="en">${esc(e.en)}</div><div class="tr">${esc(e.tr)}</div></div>`).join('')}</details>` : ''}
      </div>`;
  }

  // Testteyken günün kelimelerine göz atma penceresi (cevapları etkilemez).
  function wordsModal(title, list) {
    $modal.innerHTML = `
      <div class="modal-backdrop">
        <div class="card modal modal-wide">
          <div class="modal-head"><h3>${esc(title)}</h3><button class="btn btn-ghost btn-sm" data-m="ok">Kapat</button></div>
          <p>Kelimeleri hatırlamak için göz atabilirsin. Kapatınca teste kaldığın yerden devam edersin.</p>
          <div class="modal-scroll"><div class="rv-grid">${list.map((w) => wordEntry(w, false)).join('')}</div></div>
        </div>
      </div>`;
    const close = () => { $modal.innerHTML = ''; $modal.onclick = null; document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape' || e.key.toUpperCase() === 'K') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    $modal.onclick = (e) => {
      if (e.target.closest('[data-m]') || e.target.classList.contains('modal-backdrop')) close();
    };
  }

  // Çalışılan (tamamlanan + yarım kalan) ünite ya da günler.
  function studiedGroups() {
    const st = examState();
    if (unitMode()) {
      // Üniteler sırayla çalışılır: tamamlanan ünite sayısı + yarım kalan günün üniteleri (eski kayıtlarda h.units olmayabilir).
      const set = new Set();
      const done = Study.unitIndexOf(st);
      const known = (S.data.words.exams[S.progress.exam].units || []).map((u) => u.unit);
      for (let n = 1; n <= done; n++) if (!known.length || known.includes(n)) set.add(n);
      (st.history || []).forEach((h) => (h.units || []).forEach((u) => set.add(u)));
      if (st.session) Study.plannedUnits(S.data, S.progress, S.dailyGoal).forEach((u) => set.add(u));
      return [...set].sort((a, b) => a - b).map((u) => ({ key: 'u' + u, unit: u, label: `Ünite ${u}` }));
    }
    const exam = S.data.words.exams[S.progress.exam];
    const last = st.dayIndex + (st.session ? 1 : 0);
    return (exam.days || []).slice(0, last).map((d, i) => ({ key: 'd' + (i + 1), day: d, label: `Gün ${i + 1}` }));
  }

  function groupWords(g) {
    if (g.unit != null) {
      const ud = S.data.words.exams[S.progress.exam].unitData[g.unit];
      return ud ? ud.words.map((id) => words()[id]).filter(Boolean) : [];
    }
    return Study.dayWords(S.data, g.day, S.dailyGoal);
  }

  function viewWords() {
    const groups = studiedGroups().map((g) => ({ ...g, list: groupWords(g) })).filter((g) => g.list.length);
    const head = `<div class="page-head"><div><h1>Kelime Listem</h1><p>Çalıştığın tüm kelimeler, anlamları ve örnek cümleleriyle.</p></div>${groups.length ? `<span class="badge">${groups.reduce((a, g) => a + g.list.length, 0)} kelime</span>` : ''}</div>`;
    if (!groups.length) {
      return `${head}<div class="card empty-state"><div class="big">${icon('book')}</div><h3>Listen şimdilik boş</h3>
        <p>Günlük çalışmaya başladığında o günün kelimeleri burada birikmeye başlar.</p>
        <button class="btn btn-primary" data-action="nav" data-view="study">Günlük Çalışmaya Git</button></div>`;
    }
    let f = S.ui.wordsFilter;
    if (f !== 'all' && f !== 'hard' && !groups.some((g) => g.key === f)) f = S.ui.wordsFilter = 'all';
    const shown = f === 'all' || f === 'hard' ? groups : groups.filter((g) => g.key === f);
    const sections = shown.map((g) => {
      const list = f === 'hard' ? g.list.filter((w) => isHard(w.id)) : g.list;
      if (!list.length) return '';
      const title = g.unit != null ? unitTitle(g.unit) : '';
      return `<section class="wl-group"><div class="wl-group-head"><h3>${esc(g.label)}</h3>${title ? `<span class="card-meta">${esc(String(title).replace(/^.*?—\s*/, ''))}</span>` : ''}</div>
        <div class="rv-grid">${list.map((w) => wordEntry(w, true)).join('')}</div></section>`;
    }).join('');
    return `${head}
      <div class="toolbar">
        <div class="tabs">
          <button class="${f === 'all' ? 'active' : ''}" data-action="words-filter" data-filter="all">Tümü</button>
          <button class="${f === 'hard' ? 'active' : ''}" data-action="words-filter" data-filter="hard">Zor</button>
          ${groups.map((g) => `<button class="${f === g.key ? 'active' : ''}" data-action="words-filter" data-filter="${g.key}">${esc(g.label)}</button>`).join('')}
        </div>
        <input id="word-search" class="input wl-search" type="search" placeholder="Kelime, anlam ya da eş anlam ara…" autocomplete="off" spellcheck="false">
      </div>
      <div class="wl-list">${sections || '<div class="card empty-state"><p>Bu filtrede kelime yok.</p></div>'}</div>
      <div class="card empty-state is-hidden" id="word-none"><p>Aramana uyan kelime yok.</p></div>`;
  }

  // Arama: yeniden çizmeden kartları gizler (yazarken odak kaybolmasın).
  function bindWordSearch() {
    const input = document.getElementById('word-search');
    if (!input) return;
    input.value = S.ui.wordsQuery || '';
    const apply = () => {
      const q = input.value.trim().toLocaleLowerCase('tr-TR');
      S.ui.wordsQuery = input.value;
      let any = false;
      document.querySelectorAll('.wl-group').forEach((sec) => {
        let n = 0;
        sec.querySelectorAll('.wl-word').forEach((c) => { const ok = !q || c.dataset.search.includes(q); c.classList.toggle('is-hidden', !ok); if (ok) n++; });
        sec.classList.toggle('is-hidden', !n);
        if (n) any = true;
      });
      const none = document.getElementById('word-none');
      if (none) none.classList.toggle('is-hidden', any || !document.querySelector('.wl-group'));
    };
    input.addEventListener('input', apply);
    apply();
  }

  // ---------- Ayarlar ----------
  function viewSettings() {
    const lic = S.license;
    return `
      <div class="page-head"><div><h1>Ayarlar</h1><p>Sınav tercihi, günlük hedef ve lisans bilgileri.</p></div></div>
      <div class="card">
        <div class="settings-row"><div><h3>Sınav</h3><p>Her sınavın ilerlemesi ayrı saklanır.</p></div>
          <div class="seg">${['YDS', 'YDT'].map((e) => `<button class="${S.progress.exam === e ? 'active' : ''}" data-action="switch-exam" data-exam="${e}">${e}</button>`).join('')}</div></div>
        <div class="settings-row"><div><h3>Görünüm</h3><p>Koyu tema göz yorgunluğunu azaltır. "Sistem" telefonun ayarını izler.</p></div>
          <div class="seg">${Object.keys(THEMES).map((t) => `<button class="${themePref() === t ? 'active' : ''}" data-action="set-theme" data-theme="${t}">${THEMES[t]}</button>`).join('')}</div></div>
        <div class="settings-row"><div><h3>Günlük kelime hedefi</h3><p>${goalHint()}</p></div>${goalSeg()}</div>
        <div class="settings-row"><div><h3>${esc(S.progress.exam)} ilerlemesini sıfırla</h3><p>Tamamlanan günler ve yarım kalan çalışma silinir. Zor Kelimelerim korunur.</p></div>
          <button class="btn btn-danger-soft" data-action="reset-progress">Sıfırla</button></div>
        ${transferRow()}
        <div class="settings-row"><div><h3>Lisans</h3><p>${lic ? `Aktif · ${esc(lic.keyHint)} · ${new Date(lic.activatedAt).toLocaleDateString('tr-TR')}` : '—'}</p></div>
          <span class="badge">Sürüm ${esc(S.version)}</span></div>
        ${window.lexisWeb ? window.lexisWeb.settingsHtml() : ''}
        <div class="settings-row settings-col"><div><h3>Sözlük verisi</h3><p>Testlerde kelimelerin üzerine gelince açılan penceredeki İngilizce tanımlar Princeton WordNet 3.1'den alınmıştır. Türkçe karşılıklar ve örnek cümleler Lexis'e aittir.</p></div>
          ${GL && GL.license ? `<details class="license"><summary>WordNet lisansını göster</summary><pre>${esc(GL.license)}</pre></details>` : ''}</div>
      </div>`;
  }

  // ---------- Render ----------
  // Tek seferlik geçiş animasyonu: render çağrısından önce anim('fwd') gibi ayarlanır.
  // Sayfa değişimlerinde (scrollTop) varsayılan 'page'; yerinde güncellemelerde (şık seçimi vb.) animasyon yok.
  let nextAnim = '';
  const anim = (kind) => { nextAnim = kind; };
  function applyAnim(scrollTop) {
    $app.dataset.anim = nextAnim || (scrollTop ? 'page' : '');
    nextAnim = '';
  }

  function render(scrollTop) {
    glossHide();
    applyAnim(scrollTop);
    if (!S.license) { $app.innerHTML = viewActivation(); bindActivation(); return; }
    if (!S.progress.exam) { $app.innerHTML = viewExamSelect(); return; }
    const views = { home: viewHome, study: viewStudy, words: viewWords, hard: viewHard, settings: viewSettings, free: viewFree };
    const prev = document.getElementById('content');
    const keep = prev && !scrollTop ? prev.scrollTop : 0;
    $app.innerHTML = viewLayout(views[S.view]());
    const c = document.getElementById('content');
    if (c) c.scrollTop = keep;
    if (S.view === 'words') bindWordSearch();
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
    nav: async (el) => {
      S.view = el.dataset.view;
      if (S.view === 'words' && unitMode()) await ensureUnits(studiedGroups().map((g) => g.unit)).catch(() => {});
      render(true);
    },
    'free-open': async () => {
      S.view = 'free';
      if (unitMode()) await ensureUnits(Study.completedGroups(S.data, S.progress)).catch(() => {});
      render(true);
    },
    'free-scope': (el) => { S.ui.freeScope = el.dataset.scope; render(); },
    'free-size': (el) => { S.ui.freeSize = Number(el.dataset.size); render(); },
    'free-start': () => {
      const f = Study.freeState(examState());
      if (f.session) return;
      let scope = S.ui.freeScope;
      let pool = freePool(scope);
      if (!Object.keys(pool.qmap).length) { scope = 'all'; pool = freePool(scope); }
      const ids = Study.pickFree(pool, S.ui.freeSize, f.recent);
      if (!ids.length) return;
      f.session = Study.newFreeSession(pool, ids, scope);
      S.ui.resultFilter = 'all';
      save(); render(true);
    },
    'free-quit': () => confirmModal('Test bırakılsın mı?', 'Bu serbest test kaydedilmeden kapanacak. Günlük ilerlemen etkilenmez.', 'Testi Bırak', () => actions['free-close']()),
    'free-close': () => { Study.freeState(examState()).session = null; save(); return actions['free-open'](); },
    'tr-export': () => transferExport(),
    'tr-import': () => transferImport(),
    'tr-undo': () => {
      const u = undoCopy();
      if (!u) return;
      confirmModal('Son yükleme geri alınsın mı?', `${fmtDate(u.at)} tarihindeki ilerlemene dönülecek. Yüklemeden sonra bu cihazda yaptığın çalışmalar silinir.`, 'Geri Al', async () => {
        if (await replaceProgress(u.progress)) { localStorage.removeItem(UNDO_KEY); toast('Önceki ilerlemene dönüldü'); }
        else alertModal('Geri alınamadı', 'İlerleme kaydedilemedi. Lütfen tekrar dene.');
      });
    },
    'words-filter': (el) => { S.ui.wordsFilter = el.dataset.filter; anim('list'); render(); },
    'peek-words': () => {
      const ctx = dayContext();
      if (ctx) wordsModal(`Gün ${ctx.dayNo} kelimeleri`, ctx.words);
    },
    'pick-exam': (el) => { S.ui.examDraft = el.dataset.exam; render(); },
    'confirm-exam': () => { S.progress.exam = S.ui.examDraft; Study.examState(S.progress, S.progress.exam); save(); S.view = 'home'; refresh(true); },
    'switch-exam': (el) => {
      if (S.progress.exam === el.dataset.exam) return;
      S.progress.exam = el.dataset.exam; Study.examState(S.progress, S.progress.exam); save();
      toast(`${el.dataset.exam} seçildi`); anim('page'); refresh();
    },
    'set-theme': (el) => {
      const t = el.dataset.theme;
      if (!THEMES[t] || t === themePref()) return;
      try { localStorage.setItem('lexis.theme', t); } catch (e) { /* yok say */ }
      applyTheme();
      refresh();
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
    'rv-filter': (el) => { S.ui.reviewFilter = el.dataset.filter; anim('list'); render(); },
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
    'card-prev': () => { const s = session(); if (s.cardIndex > 0) { s.cardIndex--; save(); anim('back'); render(); } },
    'card-next': () => { const s = session(); s.cardIndex++; save(); anim('fwd'); render(); },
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
    answer: (el) => {
      const a = activeTest(); if (!a) return;
      const id = a.t.ids[a.t.current];
      if (a.t.answers[id] === el.dataset.letter) return;
      a.t.answers[id] = el.dataset.letter; save(); anim('pick'); render();
    },
    hint: () => {
      const a = activeTest(); if (!a) return;
      const id = a.t.ids[a.t.current];
      if (a.t.hints && a.t.hints[id]) return;
      a.t.hints = { ...(a.t.hints || {}), [id]: true }; save(); anim('hint'); render();
    },
    'q-prev': () => { const a = activeTest(); if (a && a.t.current > 0) { a.t.current--; save(); anim('back'); render(); } },
    'q-next': () => { const a = activeTest(); if (a && a.t.current < a.t.ids.length - 1) { a.t.current++; save(); anim('fwd'); render(); } },
    'q-go': (el) => {
      const a = activeTest(); if (!a) return;
      const k = Number(el.dataset.index);
      if (k === a.t.current) return;
      anim(k > a.t.current ? 'fwd' : 'back'); a.t.current = k; save(); render();
    },
    'finish-test': finishTest,
    filter: (el) => { S.ui.resultFilter = el.dataset.filter; anim('list'); render(); },
    'hard-prev': () => { if (S.ui.hardIndex > 0) { S.ui.hardIndex--; anim('back'); render(); } },
    'hard-next': () => { S.ui.hardIndex++; anim('fwd'); render(); },
    'install-update': () => confirmModal(
      'Güncelleme Var',
      `Lexis'in yeni sürümü (${S.update.latest}) yüklenecek ve uygulama yeniden açılacak. Çalışmaların, Zor Kelimelerim listen ve lisansın korunur.`,
      'Güncelle',
      () => window.lexis.installUpdate()
    )
  };

  $app.addEventListener('mouseover', (e) => {
    const el = e.target.closest && e.target.closest('.gw');
    if (el) glossShow(el);
  });
  $app.addEventListener('mouseout', (e) => {
    const rt = e.relatedTarget;
    if (e.target.closest && e.target.closest('.gw') && !(rt && rt.closest && (rt.closest('.gw') === e.target.closest('.gw') || rt.closest('.gloss-pop')))) glossHideSoon();
  });
  // Baloncuğun kendi içinde kaydırma kapatmaz; sayfa kayınca kapanır.
  window.addEventListener('scroll', (e) => { if (!($pop && e.target instanceof Node && $pop.contains(e.target))) glossHide(); }, true);
  window.addEventListener('resize', glossHide);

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
      else if (k === 'H') actions.hint();
      else if (k === 'K' && S.view === 'study' && session() && ['test1', 'test2', 'review'].includes(session().stage) && !(unitMode() && reviewSession())) actions['peek-words']();
      else if (e.key === 'ArrowRight') actions['q-next']();
      else if (e.key === 'ArrowLeft') actions['q-prev']();
    } else if (sess && sess.stage === 'flashcards') {
      const ctx = dayContext();
      if (e.key === 'ArrowRight' && sess.cardIndex < ctx.words.length - 1) actions['card-next']();
      else if (e.key === 'ArrowLeft') actions['card-prev']();
    }
  });

  // ---------- Başlangıç ----------
  function applyInit(init) {
    S.data = init.data;
    S.license = init.license;
    S.dailyGoal = init.dailyGoal;
    S.dailyGoalOptions = init.dailyGoalOptions && init.dailyGoalOptions.length ? init.dailyGoalOptions : [10, 20];
    S.version = init.version;
    S.progress = init.progress || Study.defaultProgress(init.dailyGoal);
    if (!S.progress.hardWords) S.progress.hardWords = [];
    S.progress.dailyGoal = S.dailyGoal;
  }
  window.lexis.init().then((init) => {
    applyInit(init);
    // Ünite kanalı: ana süreç gerekli üniteleri zaten gönderir; eksik kalan (ör. bekleyen tekrar) varsa önce yüklenir.
    // Tek çizim: açılış animasyonu ikinci bir render ile yarıda kesilmesin.
    if (S.license && S.progress.exam) refresh(true).catch(() => render(true));
    else render(true);
    // Sözlük arka planda yüklenir; o sırada bir test açıksa kelimeler işaretlensin diye yeniden çizilir.
    if (window.lexis.loadGloss) {
      window.lexis.loadGloss().then((g) => {
        GL = g && g.entries ? g : null;
        if (GL && activeTest()) render(false);
      }).catch(() => {});
    }

    window.lexis.onUpdate(applyUpdateState);
    window.lexis.getUpdate().then((u) => {
      const { notice, ...state } = u || {};
      applyUpdateState(state);
      if (notice && notice.type === 'success') toast(notice.message);
      else if (notice) alertModal('Güncelleme', notice.message);
    });
  });
})();
