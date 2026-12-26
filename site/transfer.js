// İlerleme aktarımı: ilerlemeyi sunucusuz, kod ya da dosya olarak başka cihaza taşır.
// Masaüstü, Android ve iPhone aynı dosyayı kullanır. Arayüzden bağımsızdır; app.js bunu kullanır.
//
// Kod: "LXP2" + G|R (gzip | ham) + 8 haneli CRC32 + yük. Yük yalnız harf ve rakamdır: mesajlaşma
// uygulamaları "_" ve "--" işaretlerini biçimlendirme sanıp kodu bozabiliyor.
// iPhone'un eski yedek kodları (LXP0 / LXP1) da okunur. Koda lisans ya da cihaz bilgisi girmez.
(function () {
  const FORMAT = 2;
  const MAX_CODE = 2000000;
  const EXAMS = ['YDS', 'YDT'];
  const fail = (msg) => { throw new Error(msg); };
  const MSG = {
    unknown: 'Kod tanınmadı. "LXP" ile başlayan kodun tamamını yapıştır.',
    broken: 'Kod eksik ya da bozuk kopyalanmış. Diğer cihazdan yeniden kopyalayıp dene.',
    invalid: 'Bu kod geçerli bir Lexis ilerlemesi içermiyor.',
    newer: 'Bu kod Lexis\'in daha yeni bir sürümünde alınmış. Önce bu cihazdaki Lexis\'i güncelle.',
    gzip: 'Bu cihazın sistemi kodu açmak için çok eski. Sistemi güncelleyip tekrar dene.'
  };

  // ---------- Bayt / metin ----------
  const toB64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s).replace(/=+$/, '');
  };
  const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const ESC = { z: 'z0', '+': 'z1', '/': 'z2' };
  const UNESC = { z0: 'z', z1: '+', z2: '/' };
  const pack = (bytes) => toB64(bytes).replace(/[z+/]/g, (c) => ESC[c]);
  const unpack = (text) => fromB64(text.replace(/z(.?)/g, (m) => UNESC[m] || fail(MSG.broken)));

  function crc32(text) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < text.length; i++) {
      c ^= text.charCodeAt(i);
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0);
    }
    return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
  }
  async function pipe(bytes, stream) {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }

  // ---------- Doğrulama ----------
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const isCount = (x) => Number.isInteger(x) && x >= 0 && x < 100000;

  // Gelen metinler ekranda gösterildiği için işaretleme karakteri içeren hiçbir değer kabul edilmez.
  function assertSafe(x, depth) {
    if (depth > 12) fail(MSG.invalid);
    if (typeof x === 'string') { if (/[<>&"'`]/.test(x)) fail(MSG.invalid); return; }
    if (typeof x === 'number' && !Number.isFinite(x)) fail(MSG.invalid);
    if (!x || typeof x !== 'object') return;
    Object.keys(x).forEach((k) => {
      if (k === '__proto__' || /[<>&"'`]/.test(k)) fail(MSG.invalid);
      assertSafe(x[k], depth + 1);
    });
  }

  const isTest = (t) => isObj(t) && Array.isArray(t.ids) && t.ids.length > 0 && t.ids.every((i) => typeof i === 'string')
    && isObj(t.answers) && isCount(t.current) && t.current < t.ids.length;

  // Yarım kalan oturum açılabilir durumda değilse yalnız o oturum bırakılır; tamamlanan günler korunur.
  const DAY_STAGE_TEST = { test1: 'test1', result1: 'test1', test2: 'test2', result2: 'test2', review: 'review', result3: 'review' };
  function sessionOk(s) {
    if (!isObj(s) || !isObj(s.tests) || !isCount(s.cardIndex) || !isCount(s.dayIndex)) return false;
    if (s.units !== undefined && !(Array.isArray(s.units) && s.units.length && s.units.every(isCount))) return false;
    if (!Object.values(s.tests).every(isTest)) return false;
    if (s.stage === 'flashcards') return true;
    if (!DAY_STAGE_TEST[s.stage]) return false;
    const order = ['test1', 'test2', 'review'];
    return order.slice(0, order.indexOf(DAY_STAGE_TEST[s.stage]) + 1).every((k) => s.tests[k]);
  }
  function reviewOk(s) {
    return isObj(s) && ['weekly', 'monthly'].includes(s.type) && isCount(s.index) && isCount(s.fromDay) && isCount(s.toDay)
      && ['overview', 'cp1', 'cpresult1', 'cp2', 'cpresult2'].includes(s.stage)
      && Array.isArray(s.units) && s.units.every(isCount) && isObj(s.tests)
      && ['cp1', 'cp2'].every((k) => isObj(s.tests[k]) && Array.isArray(s.tests[k].ids) && isObj(s.tests[k].answers) && isCount(s.tests[k].current));
  }
  const freeOk = (s) => isObj(s) && ['test', 'result'].includes(s.stage) && isTest(s.test) && Array.isArray(s.units) && s.units.every(isCount);

  function checkProgress(input) {
    if (!isObj(input)) fail(MSG.invalid);
    const p = JSON.parse(JSON.stringify(input));
    assertSafe(p, 0);
    if (!isObj(p.exams)) fail(MSG.invalid);
    p.exam = EXAMS.includes(p.exam) ? p.exam : null;
    p.hardWords = [...new Set((Array.isArray(p.hardWords) ? p.hardWords : []).filter((x) => typeof x === 'string'))];
    Object.keys(p.exams).forEach((exam) => {
      const st = p.exams[exam];
      if (!EXAMS.includes(exam) || st == null) { delete p.exams[exam]; return; }
      if (!isObj(st) || !isCount(st.dayIndex) || (st.unitIndex !== undefined && !isCount(st.unitIndex))) fail(MSG.invalid);
      if (st.history === undefined) st.history = [];
      if (!Array.isArray(st.history)) fail(MSG.invalid);
      st.history.forEach((h) => {
        if (!isObj(h) || Number.isNaN(Date.parse(h.completedAt)) || !isCount(h.day)) fail(MSG.invalid);
        if (h.units !== undefined && !(Array.isArray(h.units) && h.units.length && h.units.every(isCount))) fail(MSG.invalid);
        if (h.missed !== undefined && !Array.isArray(h.missed)) fail(MSG.invalid);
        if (h.scores === undefined) h.scores = {};
        if (!isObj(h.scores) || !Object.values(h.scores).every((s) => isObj(s) && isCount(s.percent) && isCount(s.total))) fail(MSG.invalid);
      });
      if (st.reviews && !(isObj(st.reviews) && Array.isArray(st.reviews.log)
        && ['weeklyDone', 'monthlyDone', 'lastWeeklyAt', 'lastMonthlyAt'].every((k) => isCount(st.reviews[k])))) fail(MSG.invalid);
      if (!sessionOk(st.session)) st.session = null;
      if (st.reviewSession && !reviewOk(st.reviewSession)) st.reviewSession = null;
      if (st.free !== undefined) {
        if (!isObj(st.free)) delete st.free;
        else {
          if (st.free.session && !freeOk(st.free.session)) st.free.session = null;
          st.free.recent = (Array.isArray(st.free.recent) ? st.free.recent : []).filter((x) => typeof x === 'string');
          st.free.log = (Array.isArray(st.free.log) ? st.free.log : []).filter((x) => isObj(x) && !Number.isNaN(Date.parse(x.completedAt))
            && isObj(x.score) && ['correct', 'total', 'percent'].every((k) => isCount(x.score[k])));
          if (!isCount(st.free.solved)) st.free.solved = 0;
        }
      }
    });
    if (p.exam && !p.exams[p.exam]) p.exams[p.exam] = { dayIndex: 0, session: null, history: [] };
    return p;
  }

  // ---------- Kod ----------
  async function encode(progress, info) {
    const raw = new TextEncoder().encode(JSON.stringify({ v: FORMAT, app: 'lexis', at: new Date().toISOString(), ...(info || {}), progress }));
    const gzip = typeof CompressionStream === 'function';
    const body = pack(gzip ? await pipe(raw, new CompressionStream('gzip')) : raw);
    return `LXP${FORMAT}${gzip ? 'G' : 'R'}${crc32(body)}${body}`;
  }

  // Dönen: { at, version, progress } ya da anlaşılır bir hata mesajı.
  async function decode(code) {
    const text = String(code || '').replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, '');
    if (text.length > MAX_CODE) fail(MSG.unknown);
    let gzip;
    let bytes;
    const m = /^LXP(\d)([GR])([0-9a-f]{8})([A-Za-z0-9]+)$/.exec(text);
    const old = /^LXP([01])\.([A-Za-z0-9_-]+)$/.exec(text);
    if (m) {
      if (Number(m[1]) > FORMAT) fail(MSG.newer);
      if (Number(m[1]) !== FORMAT) fail(MSG.unknown);
      if (crc32(m[4]) !== m[3]) fail(MSG.broken);
      gzip = m[2] === 'G';
    } else if (!old) fail(/^LXP/.test(text) ? MSG.broken : MSG.unknown);
    if (gzip === undefined) gzip = old[1] === '1';
    if (gzip && typeof DecompressionStream !== 'function') fail(MSG.gzip);
    let obj;
    try {
      bytes = m ? unpack(m[4]) : fromB64(old[2].replace(/-/g, '+').replace(/_/g, '/'));
      if (gzip) bytes = await pipe(bytes, new DecompressionStream('gzip'));
      obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch (e) { fail(MSG.broken); }
    if (!isObj(obj) || obj.app !== 'lexis') fail(MSG.invalid);
    if (Number(obj.v) > FORMAT) fail(MSG.newer);
    return {
      at: Number.isNaN(Date.parse(obj.at)) ? null : new Date(obj.at).toISOString(),
      version: /^\d+\.\d+\.\d+$/.test(obj.version) ? obj.version : null,
      progress: checkProgress(obj.progress)
    };
  }

  // Karşılaştırma için kısa özet (sınav başına tamamlanan gün, son çalışma, zor kelime sayısı).
  function summary(progress) {
    const exams = Object.entries((progress && progress.exams) || {}).filter(([, st]) => st).map(([exam, st]) => ({
      exam,
      days: (st.history || []).length,
      units: Number.isInteger(st.unitIndex) ? st.unitIndex : st.dayIndex || 0,
      open: !!(st.session || st.reviewSession)
    })).filter((x) => x.days || x.units || x.open);
    const last = Object.values((progress && progress.exams) || {}).filter(Boolean)
      .flatMap((st) => (st.history || []).map((h) => Date.parse(h.completedAt))).filter(Number.isFinite);
    return { exams, hard: ((progress && progress.hardWords) || []).length, last: last.length ? Math.max(...last) : null };
  }

  const newer = (a, b) => {
    const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  };

  window.Transfer = { encode, decode, checkProgress, summary, newer };
})();
