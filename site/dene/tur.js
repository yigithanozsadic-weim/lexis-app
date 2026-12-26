// Deneme turu: gerçek uygulama ekranının üstünde, adım adım ve kullanıcıya yaptırarak özellikleri tanıtır.
// Uygulamanın düğmelerini data-action üzerinden bulur; uygulama ekranı yeniden çizse de hedefi izler.
(() => {
  const D = window.LEXIS_DENE;
  const EMAIL = 'yigithanozsadic@gmail.com';
  const MAILTO = 'mailto:' + EMAIL + '?subject=' + encodeURIComponent('Lexis tam sürümünü almak istiyorum')
    + '&body=' + encodeURIComponent('Merhaba,\n\nLexis\'i denedim ve tam sürümünü almak istiyorum.\n\nKullanacağım cihaz (Windows, Android veya iPhone): \n');
  const INSTAGRAM = 'https://instagram.com/englishwithyigithan';
  const touch = window.matchMedia('(hover: none)').matches;
  const $ = (s) => [...document.querySelectorAll(s)].find((e) => e.getClientRects().length) || null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const progress = () => window.lexisDene.progress;
  const session = () => { const p = progress(); return p && p.exams.YDS && p.exams.YDS.session; };
  const hardCount = () => (progress() ? progress().hardWords.length : 0);
  let sample = false; // test örnek cevaplarla dolduruldu: puan gösterilmez

  const layer = document.createElement('div');
  layer.id = 'tur';
  layer.hidden = true;
  layer.innerHTML = '<div class="tur-isik"></div><div class="tur-balon" role="dialog" aria-labelledby="tur-baslik" aria-describedby="tur-metin"></div>';
  document.body.appendChild(layer);
  const [light, bubble] = layer.children;
  const STEPS = 15;
  let step = null; // { target(), until(), finish(value) }
  let count = 0;
  class Closed extends Error {}

  function place() {
    if (!step) return;
    if (step.until && step.until()) { step.finish('ok'); return; }
    const el = step.target && step.target();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = bubble.offsetWidth;
    const bh = bubble.offsetHeight;
    const arrow = bubble.querySelector('.tur-ok');
    const set = (n, o) => Object.entries(o).forEach(([k, v]) => { const x = Math.round(v) + 'px'; if (n.style[k] !== x) n.style[k] = x; });
    light.classList.toggle('bos', !el);
    if (!el) {
      if (!step.target) { set(light, { left: vw / 2, top: vh / 2, width: 0, height: 0 }); set(bubble, { left: (vw - bw) / 2, top: Math.max(12, (vh - bh) / 2) }); }
      arrow.hidden = true;
    } else {
      const r = el.getBoundingClientRect();
      const p = 6;
      const gap = 18;
      set(light, { left: r.left - p, top: r.top - p, width: r.width + 2 * p, height: r.height + 2 * p });
      const cx = r.left + r.width / 2;
      let left = Math.max(12, Math.min(cx - bw / 2, vw - bw - 12));
      let top;
      let side = '';
      if (r.bottom + gap + bh + 8 <= vh) { top = r.bottom + gap; side = 'alt'; }
      else if (r.top - gap - bh >= 8) { top = r.top - gap - bh; side = 'ust'; }
      else if (r.right + gap + bw + 8 <= vw) { left = r.right + gap; top = Math.max(12, Math.min(r.top, vh - bh - 12)); }
      else if (r.left - gap - bw >= 8) { left = r.left - gap - bw; top = Math.max(12, Math.min(r.top, vh - bh - 12)); }
      else { // hiçbir yana sığmıyorsa hedefi en az örten köşe
        const over = ([x, y]) => Math.max(0, Math.min(x + bw, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + bh, r.bottom) - Math.max(y, r.top));
        [left, top] = [[left, vh - bh - 12], [left, 12], [vw - bw - 12, vh - bh - 12], [vw - bw - 12, 12], [12, vh - bh - 12], [12, 12]]
          .reduce((a, c) => (over(c) < over(a) ? c : a));
      }
      set(bubble, { left, top });
      arrow.hidden = !side;
      if (side) set(arrow, { left: Math.max(18, Math.min(cx - left - 8, bw - 34)), top: side === 'alt' ? -7 : bh - 9 });
    }
    requestAnimationFrame(place);
  }

  // Bir balon gösterir. until varsa kullanıcı işlemi kendisi yapınca, yoksa düğmeye basınca ilerler.
  function show({ sel, title, text, todo, buttons, until, center }) {
    return new Promise((resolve, reject) => {
      count += 1;
      const target = sel ? () => $(sel) : null;
      const btns = buttons || (until ? [] : [['Devam', 'ok']]);
      bubble.innerHTML = `<i class="tur-ok"></i><h2 id="tur-baslik">${title}</h2><div id="tur-metin"><p>${text}</p>${todo ? `<p class="tur-yap">${todo}</p>` : ''}</div>
        <div class="tur-iz" aria-hidden="true"><i></i></div>
        <div class="tur-alt">${btns.map(([label, value], i) => `<button class="btn ${i ? 'btn-ghost' : 'btn-primary'}" data-tur="${value}">${label}</button>`).join('')}
          ${center ? '' : '<button class="tur-gec" data-tur="kapat">Turu kapat</button>'}</div>`;
      bubble.querySelector('.tur-iz i').style.width = Math.min(100, (count / STEPS) * 100) + '%';
      light.classList.toggle('bas', !!until);
      layer.hidden = false;
      const el = target && target();
      if (el) {
        const r = el.getBoundingClientRect();
        const fixed = el.closest('.sidebar, .gloss-pop');
        if (!fixed && (r.top < 70 || r.bottom + bubble.offsetHeight + 30 > window.innerHeight)) {
          el.scrollIntoView({ block: (window.innerHeight - r.height) / 2 < bubble.offsetHeight + 30 ? 'start' : 'center' });
        }
      }
      step = {
        target, until, sel,
        finish: (v) => { step = null; layer.hidden = true; if (v === 'kapat') reject(new Closed()); else resolve(v); }
      };
      place();
      const b = bubble.querySelector('.btn');
      if (b) b.focus({ preventScroll: true });
    });
  }
  const until = async (fn) => { while (!fn()) await sleep(120); };

  bubble.addEventListener('click', (e) => { const b = e.target.closest('[data-tur]'); if (b && step) step.finish(b.dataset.tur); });

  // Balon açıkken yalnız gösterilen yer ve balon çalışır; böylece tur yarıda kopmaz.
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !step || bubble.contains(e.target)) return;
    if (step.until && step.sel && e.target.closest(step.sel)) return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!step) return;
    if (e.key === 'Escape') { e.stopPropagation(); step.finish('kapat'); return; }
    if (!['Tab', 'Enter', ' '].includes(e.key)) e.stopPropagation();
  }, true);
  // Sözlük anlatılırken pencere, fare balona giderken kapanmasın.
  ['mouseout', 'mouseleave'].forEach((t) => document.addEventListener(t, (e) => {
    if (step && step.sel === '.gloss-pop' && e.target.closest && e.target.closest('.gw, .gloss-pop')) e.stopPropagation();
  }, true));
  // Başka bir adım gösterilirken fare kelimenin üstünde kalsa da sözlük yeniden açılmasın.
  document.addEventListener('mouseover', (e) => {
    if (step && !/gw|gloss/.test(step.sel || '') && e.target.closest && e.target.closest('.gw')) e.stopPropagation();
  }, true);
  // Dokunmatik ekranda kelimeye dokununca pencere her tarayıcıda açılsın.
  document.addEventListener('click', (e) => {
    const w = e.target.closest && e.target.closest('.gw');
    if (w) w.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });

  // Tam sürüme ait düğmeler
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-action], [data-dene]');
    if (!b || (step && e.isTrusted)) return;
    const a = b.dataset.action;
    if (b.dataset.dene === 'final' || a === 'dene-final') { e.stopPropagation(); final(); return; }
    if ((a === 'switch-exam' && b.dataset.exam !== 'YDS') || (a === 'set-goal' && b.dataset.goal !== '10')) {
      e.stopPropagation();
      show({
        title: 'Bu, tam sürümde açık', center: true,
        text: a === 'set-goal' ? 'Tam sürümde günde 20 kelimeye çıkıp iki üniteyi birlikte çalışabilirsin.' : 'Tam sürümde YDS ile YDT arasında geçiş yapabilirsin; ikisinin ilerlemesi ayrı tutulur.',
        buttons: [['Denemeye dön', 'ok'], ['Tam sürümü gör', 'final']]
      }).then((v) => { if (v === 'final') final(); }, () => {});
    }
  }, true);

  function fillSample() {
    sample = true;
    const s = session().tests.test1;
    const all = D.data.questions.sets[Object.keys(D.data.questions.sets)[0]].test1;
    s.ids.forEach((id, i) => {
      if (i) $('[data-action="q-next"]').click();
      if (s.answers[id]) return;
      const q = all.find((x) => x.id === id);
      const letter = i === 3 || i === 6 ? 'ABCDE'.replace(q.answer, '')[0] : q.answer;
      $(`.option[data-letter="${letter}"]`).click();
    });
    $('[data-action="finish-test"]').click();
    document.querySelector('#modal-root [data-m="ok"]').click();
  }

  async function tour() {
    const bas = touch ? 'dokun' : 'tıkla';
    if (await show({
      title: 'Lexis\'e hoş geldin', center: true,
      text: 'Birkaç dakikada ilk YDS kelimeni öğren ve gerçek bir soruda kullan. Bu bir video değil, uygulamanın kendisi: her şeyi sen yapacaksın.',
      buttons: [['Tura başla', 'ok'], ['Kendim gezeyim', 'kapat']]
    }) === 'kapat') return;
    await show({ sel: '.hero [data-view="study"]', until: () => $('[data-action="start-day"]'), title: 'Bugün ne çalışacağın belli',
      text: 'Plan yapmana gerek yok. Günün kelimeleri hazır, kaldığın yer de hep hatırlanır.', todo: `Çalışmaya Başla düğmesine ${bas}.` });
    $('[data-action="start-day"]').click();
    await sleep(350);
    await show({ sel: '.fc-meaning', title: 'Bir kelimenin her şeyi tek kartta',
      text: 'Türkçesi, eş ve zıt anlamlıları, çevirisiyle üç örnek cümle. YDS\'de eş anlam sorusu geldiğinde hazır olursun.' });
    await show({ sel: '.flashcard [data-action="toggle-hard"]', until: () => hardCount() > 0, title: 'Bu kelime zor mu geldi?',
      text: 'İşaretle, Lexis senin için ayırsın.', todo: `Zor Kelimelerime Ekle düğmesine ${bas}.` });
    await show({ sel: '.nav-item[data-view="hard"]', until: () => $('.nav-item.active[data-view="hard"]'), title: 'Listene girdi bile',
      text: 'Yanındaki sayı kaç zor kelimen olduğunu gösterir.', todo: `Zor Kelimelerim'e ${bas}.` });
    await sleep(350);
    await show({ sel: '.fc-word', title: 'Yalnız sana ait tekrar listesi',
      text: 'Bildiklerinle vakit kaybetmezsin. Zorlandıkların burada birikir, öğrendikçe çıkarırsın.' });
    document.querySelector('.nav-item[data-view="study"]').click();
    await sleep(350);
    if (await show({ sel: '.flash-nav', title: 'Kalan kartlar seni bekliyor',
      text: 'Şimdi 10 kelimeyi gezebilir ya da doğrudan sorulara geçebilirsin.', buttons: [['Sorulara geç', 'ok'], ['Kartları gezeyim', 'gez']] }) === 'ok') {
      while ($('[data-action="card-next"]')) $('[data-action="card-next"]').click();
      $('[data-action="go-test1"]').click();
    }
    await until(() => $('.q-text .gw'));
    await sleep(450);
    const word = $('.q-text .gw[data-gw="drought"]:not(.gw-locked)') ? '.q-text .gw[data-gw="drought"]' : '.q-text .gw:not(.gw-locked)';
    const label = $(word).textContent;
    await show({ sel: word, until: () => $('.gloss-pop.open:not(.locked)'), title: 'Bilmediğin kelime mi çıktı?',
      text: 'Testi bırakıp sözlük açma. Sözlük sorunun içinde.', todo: touch ? `“${label}” kelimesine dokun.` : `Fareyi “${label}” kelimesinin üzerine getir.` });
    await show({ sel: '.gloss-pop', title: 'Anlamı anında önünde',
      text: 'Türkçesi, İngilizce tanımı ve örneği bir arada. Cevabı ele verecek kelimeler ise sen cevaplayana kadar kilitli kalır.' });
    document.querySelector('.gloss-pop').classList.remove('open');
    await show({ sel: '[data-action="hint"]', until: () => $('.hint-box'), title: 'Takıldın mı?',
      text: 'İpucu cevabı söylemez, seni ona götürür.', todo: `İpucu düğmesine ${bas}.` });
    const first = D.data.questions.sets[Object.keys(D.data.questions.sets)[0]].test1.find((q) => q.id === session().tests.test1.ids[0]);
    const learned = D.data.words.words[first.target[0]];
    await show({ sel: '.options', until: () => $('.option.selected'), title: 'Şimdi cevap sende', text: $('.hint-box').textContent.replace(/^\s*İpucu\s*/i, ''), todo: `Uyan şıkka ${bas}.` });
    const right = session().tests.test1.answers[first.id] === first.answer;
    if (await show({ sel: '.option.selected', title: right ? 'Doğru! Bir YDS kelimesi artık sende' : `Doğrusu ${first.answer}: ${first.options[first.answer]}`,
      text: (right ? `Az önce kartta gördüğün ${learned.word} kelimesini soruda kullandın. ` : `Anlamı “${learned.meaning.split(',')[0]}”. Zor Kelimelerim'de duruyor, tekrar edebilirsin. `) + 'Testi kendin çözebilir ya da sonuç ekranını örnek cevaplarla hemen görebilirsin.', buttons: [['Kendim çözeyim', 'ok'], ['Örnek sonucu göster', 'ornek']] }) === 'ornek') fillSample();
    await until(() => $('.score-row'));
    await sleep(400);
    await show({ sel: '.score-row', title: sample ? 'Sonuç ekranı böyle görünür' : 'Sonucun hazır',
      text: 'Test biter bitmez doğrularını, yanlışlarını ve boşlarını görürsün.' });
    await show({ sel: '.ri-box.exp', title: 'Neden o şık? Cevabı burada', text: 'Her sorunun altında Türkçe açıklaması var. Yanlışın nedenini aramakla uğraşmazsın.' });
    if ($('.toolbar [data-action="add-hard-list"]')) {
      const n = hardCount();
      await show({ sel: '.toolbar [data-action="add-hard-list"]', until: () => hardCount() > n, title: 'Hatalarını tekrar listene çevir',
        text: 'Yanlış yaptığın kelimeler tek seferde Zor Kelimelerim\'e gider.', todo: `Düğmeye ${bas}.` });
    }
    document.querySelector('.nav-item[data-view="settings"]').click();
    await sleep(350);
    if (document.documentElement.dataset.theme !== 'dark') {
      await show({ sel: '[data-action="set-theme"][data-theme="dark"]', until: () => document.documentElement.dataset.theme === 'dark', title: 'Son dokunuş: koyu tema',
        text: 'Gece çalışıyorsan ekranı tek dokunuşla karart.', todo: `Koyu seçeneğine ${bas}.` });
      await sleep(900);
    }
    final();
  }

  const end = document.createElement('div');
  end.id = 'bitis'; end.hidden = true; end.tabIndex = -1;
  end.setAttribute('role', 'dialog'); end.setAttribute('aria-modal', 'true'); end.setAttribute('aria-labelledby', 'bitis-baslik');
  document.body.appendChild(end);
  let goal = 10;
  const LOCK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const plan = () => `Her gün çalışırsan bir haftada <b>${goal * 7} YDS kelimesi</b> görmüş olursun. Kelimeleri ve soruları Lexis hazırlar, sen yalnız başlarsın.`;
  // Kişisel sonuç: yalnız kullanıcının kendi cevapları ve listesi kullanılır.
  function summary() {
    const s = session();
    const t = s && s.tests.test1;
    const words = D.data.words.words;
    const missed = [];
    let title = '10 kelimeyi gördün. Devamı tam sürümde.';
    let text = 'Az önce denediğin kartlar, sözlük ve ipucu tam sürümde her ünitede seninle.';
    if (t && t.finished && !sample) {
      const all = D.data.questions.sets[Object.keys(D.data.questions.sets)[0]].test1;
      t.ids.forEach((id) => { const q = all.find((x) => x.id === id); if (t.answers[id] !== q.answer) missed.push(q.target[0]); });
      const n = 10 - missed.length;
      if (n === 10) { title = '10 soruda 10 doğru! Sırada yeni üniteler var.'; text = 'İlk testi hatasız bitirdin. Aynı tempoyu tam sürümde her gün sürdürebilirsin.'; }
      else if (n >= 7) { title = `10 soruda ${n} doğru. Çok iyi başladın.`; text = `Kaçırdığın ${missed.length} kelime belli. Tam sürümde günün tekrar testi önce bunlara döner.`; }
      else { title = `Çalışman gereken ${missed.length} kelime artık belli.`; text = `Lexis tam burada işe yarar: tam sürümde günün tekrar testi önce kaçırdığın kelimelere döner.`; }
    }
    const list = [...new Set([...missed, ...(progress() ? progress().hardWords : [])])].map((id) => words[id]).filter(Boolean);
    return { title, text, list };
  }
  const contact = (ids) => `<div class="bt-iletisim"><a class="btn btn-white btn-lg"${ids ? ' id="dn-insta"' : ''} href="${INSTAGRAM}" target="_blank" rel="noopener noreferrer">Instagram'dan yaz</a>
          <a class="btn btn-glass btn-lg"${ids ? ' id="dn-mail"' : ''} href="${MAILTO}">E-posta gönder</a></div>
        <p class="bt-adres">Instagram: @englishwithyigithan<br>E-posta: ${EMAIL}</p>`;
  function final() {
    const s = summary();
    const units = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => (n > 1 ? `<li>${LOCK}<span>${n}</span></li>` : '<li class="acik"><span>1</span></li>')).join('') + '<li><span>ve devamı</span></li>';
    end.innerHTML = `<div class="bt"><section class="bt-ust">
        <h1 id="bitis-baslik">${s.title}</h1>
        <p>${s.text} Bana yaz, ürün anahtarını al ve kaldığın yerden devam et.</p>${contact(true)}</section>
      <div class="bt-kars">${s.list.length ? `<section class="card"><h2>Tekrar etmen gereken kelimeler</h2><ul class="bt-liste">${s.list.map((w) => `<li><b>${w.word}</b><span>${w.meaning}</span></li>`).join('')}</ul></section>` : ''}
        <section class="card"><h2>Günde kaç kelime çalışırsın?</h2>
          <div class="seg bt-hedef" role="group" aria-label="Günlük kelime">${[10, 20].map((g) => `<button data-hedef="${g}" aria-pressed="${g === goal}" class="${g === goal ? 'active' : ''}">Günde ${g} kelime</button>`).join('')}</div>
          <p class="bt-plan" aria-live="polite">${plan()}</p></section>
        <section class="card bt-genis"><h2>İlk ünite açıldı, sıradakiler kilitli</h2>
          <ol class="bt-uniteler" aria-label="İlk ünite açık, diğerleri tam sürümde">${units}</ol>
          <p class="bt-plan">Her ünitede <b>10 kelime</b> ve <b>60 soru</b> var, hepsi Türkçe açıklamalı.</p></section>
        <section class="card"><h2>Tam sürümde ayrıca</h2><ul>
          <li><b>Hatalarına göre seçilen</b> günlük tekrar testi</li>
          <li><b>50 soruluk genel tekrar</b>, her 7 çalışma gününde bir</li>
          <li><b>Yeni üniteler</b> güncellemeyle gelir</li></ul></section>
        <section class="card"><h2>Her yerde yanında</h2><ul>
          <li><b>Windows, Android ve iPhone</b> sürümleri</li>
          <li><b>Tek anahtar</b>, bir bilgisayar ve bir telefon</li>
          <li><b>İnternetsiz çalışır</b>, kurulum ve güncelleme dışında</li></ul></section></div>
      <section class="bt-ust bt-son"><h2>Kilidi açmak için bana yaz</h2><p>Kullandığın cihazı söylemen yeterli, gerisini birlikte hallederiz.</p>${contact(false)}</section>
      <button class="btn btn-ghost" data-bitis="don">Denemeye dön</button></div>`;
    end.hidden = false; end.scrollTop = 0; end.focus({ preventScroll: true });
  }
  end.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hedef]');
    if (!b) return;
    goal = Number(b.dataset.hedef);
    end.querySelectorAll('[data-hedef]').forEach((x) => { const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on); });
    end.querySelector('.bt-plan').innerHTML = plan();
  });
  end.addEventListener('click', (e) => { if (e.target.closest('[data-bitis]')) end.hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (end.hidden) return;
    if (e.key === 'Escape') end.hidden = true;
    if (!['Tab', 'Enter', ' '].includes(e.key)) e.stopPropagation();
  }, true);

  until(() => $('.hero')).then(() => sleep(500)).then(tour).catch((e) => { if (!(e instanceof Closed)) console.error(e); });
})();
