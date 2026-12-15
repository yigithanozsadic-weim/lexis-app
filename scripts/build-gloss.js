// Soru metinlerindeki kelimeler için gömülü mini sözlüğü üretir: data/gloss/gloss.json
//   node scripts/build-gloss.js <WordNet dict klasörü>            → sözlüğü yazar
//   node scripts/build-gloss.js <WordNet dict klasörü> --todo     → Türkçesi eksik kelimeleri listeler
//
// Kapsam: soru metinlerinde (şıklar değil) geçen ve WordNet'te bulunan her anlamlı kelime.
// Yalnızca işlev kelimeleri (FUNCTION listesi: the, a, of, and, may, very…) sözlüğe girmez.
// Uygulama ayrıca cevabı ele verebilecek kelimeleri her soru için ayrıca işaretlemez (renderer/app.js).
//
// Alanlar:
//   def  İngilizce anlam: Princeton WordNet 3.1 tanımı (lisans: data/gloss/WORDNET-LICENSE.txt).
//   syn, ant  Lexis kelimesiyse Lexis'teki eş/zıt anlamlılar, değilse WordNet'ten.
//   tr, ex  Lexis kelimesiyse Lexis'ten; değilse content/gloss-tr.json'daki özgün yazılmış karşılık ve örnek.
// content/gloss-tr.json: { kelime: { tr, ex, sense? } } — sense (ör. "v2") WordNet'in hangi anlamının
//   gösterileceğini seçer (n/v/a/r + sıra); def (ve gerekirse pos: noun/verb/adj/adv) verilirse WordNet tanımı yerine özgün İngilizce tanım kullanılır;
//   değer null ise kelime sözlüğe alınmaz; değer bir kelimeyse (ör. "developing": "develop") o kelimeye yönlendirilir.
//   WordNet'in kendi örnek cümleleri kullanılmaz.
// WordNet veri dosyaları depoya konmaz; yalnızca derleme sırasında okunur.
const fs = require('fs');
const path = require('path');
const { normalizePack } = require('../src/content');

const root = path.join(__dirname, '..');
const POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' };
const POS_TR = { noun: 'isim', verb: 'fiil', adj: 'sıfat', adv: 'zarf' };

const IRREGULAR = {
  went: 'go', gone: 'go', was: 'be', were: 'be', been: 'be', had: 'have', did: 'do', done: 'do', made: 'make',
  took: 'take', taken: 'take', gave: 'give', given: 'give', found: 'find', left: 'leave', led: 'lead', began: 'begin',
  begun: 'begin', grew: 'grow', grown: 'grow', fell: 'fall', fallen: 'fall', became: 'become', built: 'build',
  brought: 'bring', thought: 'think', bought: 'buy', caught: 'catch', taught: 'teach', lost: 'lose', kept: 'keep',
  felt: 'feel', held: 'hold', told: 'tell', said: 'say', saw: 'see', seen: 'see', knew: 'know', known: 'know',
  wrote: 'write', written: 'write', children: 'child', people: 'person', women: 'woman', men: 'man', lives: 'life',
  rose: 'rise', risen: 'rise', drove: 'drive', driven: 'drive', broke: 'break', broken: 'break', chose: 'choose',
  chosen: 'choose', sold: 'sell', paid: 'pay', meant: 'mean', met: 'meet', ran: 'run', spent: 'spend', sent: 'send',
  stood: 'stand', understood: 'understand', won: 'win', fought: 'fight', hid: 'hide', hidden: 'hide', shook: 'shake',
  struck: 'strike', sought: 'seek', dug: 'dig', flew: 'fly', flown: 'fly', froze: 'freeze', frozen: 'freeze',
  forgot: 'forget', forgotten: 'forget', analyses: 'analysis', crises: 'crisis', withdrew: 'withdraw', withdrawn: 'withdraw',
  arose: 'arise', arisen: 'arise', got: 'get', gotten: 'get', shown: 'show', rebuilt: 'rebuild', thieves: 'thief', mimicked: 'mimic',
  millennia: 'millennium', corpora: 'corpus', amphorae: 'amphora', quizzes: 'quiz', owns: 'own', passed: 'pass', undertook: 'undertake', undertaken: 'undertake', overcame: 'overcome', bore: 'bear', borne: 'bear',
};
const RULES = [['ies', 'y'], ['ied', 'y'], ['ses', 's'], ['xes', 'x'], ['ches', 'ch'], ['shes', 'sh'], ['s', ''], ['es', 'e'], ['es', ''],
  ['ed', 'e'], ['ed', ''], ['ing', 'e'], ['ing', ''], ['ier', 'y'], ['iest', 'y'], ['er', ''], ['er', 'e'], ['est', ''], ['est', 'e']];

function loadWordNet(dir) {
  const index = Object.create(null);
  const data = {};
  Object.keys(POS).forEach((p) => {
    data[p] = fs.readFileSync(path.join(dir, `data.${p}`));
    fs.readFileSync(path.join(dir, `index.${p}`), 'latin1').split('\n').forEach((line) => {
      if (!line || line[0] === ' ') return;
      const f = line.trim().split(' ');
      const lemma = f[0];
      const synsetCnt = Number(f[2]);
      const pCnt = Number(f[3]);
      const tagCnt = Number(f[5 + pCnt]);
      const offsets = f.slice(6 + pCnt, 6 + pCnt + synsetCnt).map(Number);
      (index[lemma] = index[lemma] || {})[p] = { offsets, tagCnt };
    });
  });
  const cache = new Map();
  function synset(p, off) {
    const key = p + off;
    if (cache.has(key)) return cache.get(key);
    const buf = data[p];
    const end = buf.indexOf(10, off);
    const line = buf.toString('utf8', off, end);
    const [head, gloss = ''] = line.split(' | ');
    const f = head.split(' ');
    const wCnt = parseInt(f[3], 16);
    const words = [];
    for (let i = 0; i < wCnt; i += 1) words.push(f[4 + i * 2].replace(/\(.*\)$/, '').replace(/_/g, ' ').toLowerCase());
    let k = 4 + wCnt * 2;
    const ptrCnt = Number(f[k]);
    k += 1;
    const ptrs = [];
    for (let i = 0; i < ptrCnt; i += 1, k += 4) {
      ptrs.push({ sym: f[k], off: Number(f[k + 1]), pos: f[k + 2], src: parseInt(f[k + 3].slice(0, 2), 16), dst: parseInt(f[k + 3].slice(2), 16) });
    }
    const def = gloss.split(/;\s*"/)[0].replace(/\s*"[^"]*"\s*;?/g, ' ').replace(/[;\s]+$/, '').trim();
    const s = { words, ptrs, def };
    cache.set(key, s);
    return s;
  }
  const posName = { n: 'noun', v: 'verb', a: 'adj', s: 'adj', r: 'adv' };
  return { index, synset, posName };
}

// Kendi başına kelime olan biçimler: köke indirgenmez.
const KEEP_FORM = new Set('morning evening species sometimes mars engineering funding housing farming fishing clothing goggles indoors findings hostilities banking savings outskirts ceiling surroundings belongings earnings proceedings'.split(' '));

function makeLemmatizer(index) {
  return (token) => {
    const t = token.toLowerCase();
    if (IRREGULAR[t]) return IRREGULAR[t];
    const tags = (w) => Object.values(index[w]).reduce((n, x) => n + x.tagCnt, 0);
    // Köke indirgeme adayları arasından en sık kullanılanı (ör. "cooking" → "cook", "cooke" değil).
    const base = () => {
      const c = [];
      for (const [a, b] of RULES) {
        if (t.endsWith(a) && t.length > a.length + 1) { const x = t.slice(0, -a.length) + b; if (index[x]) c.push(x); }
      }
      const m = /^(.*)([bdgklmnprt])\2(ed|ing)$/.exec(t);
      if (m && index[m[1] + m[2]]) c.push(m[1] + m[2]);
      return c.sort((x, y) => tags(y) - tags(x))[0] || null;
    };
    if (index[t]) {
      // WordNet çekimli biçimlerin bazılarını ayrı madde olarak tutar ("banks" → bir botanikçi, "bats" → deli).
      // -s/-ed/-ing ile biten ve kökü de bulunan biçim, kendi başına az kullanılıyorsa (etiket sayısı < 3) köke bağlanır.
      if (/(s|ed|ing)$/.test(t) && !/(ss|ics)$/.test(t) && !KEEP_FORM.has(t)) {
        const c = base();
        if (c && c !== t && tags(t) < 3 && tags(c) > 0) return c;
      }
      return t;
    }
    const c = base();
    if (c) return c;
    const m = /^(.*)([bdgklmnprt])\2(er|est)$/.exec(t);
    if (m && index[m[1] + m[2]]) return m[1] + m[2];
    return null;
  };
}

function readPacks() {
  const read = (f) => normalizePack(JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''))).pack;
  const packs = [];
  const yds = path.join(root, 'data/units/yds');
  fs.readdirSync(yds).sort().forEach((f) => packs.push(read(path.join(yds, f))));
  const ydt = path.join(root, 'data/days/ydt');
  if (fs.existsSync(ydt)) fs.readdirSync(ydt).sort().forEach((f) => packs.push(read(path.join(ydt, f))));
  return packs;
}

const TOKEN = /[A-Za-z]+(?:-[A-Za-z]+)*/g;
// İşlev kelimeleri: belirteçler, zamirler, edatlar, bağlaçlar, yardımcı fiiller ve anlamca boş zarflar.
const FUNCTION = new Set(`a an the this that these those some any each every either neither no none all both half
i me my mine you your yours he him his she her hers it its we us our ours they them their theirs one ones oneself
myself yourself himself herself itself ourselves themselves who whom whose which what whatever whoever whichever
of in on at by for with from to into onto upon about above below over under between among through throughout during
before after since until till than as like unlike via per toward towards against within without across along alongside
around beneath beside besides beyond despite near off out up down past amid amongst behind inside outside underneath
and or but nor so yet if unless because although though whereas while whether once whenever wherever when where why how
be am is are was were been being have has had having do does did done doing will would shall should can could may might must
not no yes very too also just only even still then there here now ever never again already quite rather almost
more most less least much many few fewer other another such same own than else instead otherwise thus hence therefore
anyone anything anybody everyone everything everybody someone something somebody others cannot
however moreover furthermore nevertheless nonetheless meanwhile indeed perhaps enough so-called etc vs ie eg`.split(/\s+/));

function build(dictDir) {
  const wn = loadWordNet(dictDir);
  const lemmaOf = makeLemmatizer(wn.index);
  const packs = readPacks();
  const lexis = Object.create(null);
  packs.forEach((p) => p.words.forEach((w) => { if (!/\s/.test(w.word) && !lexis[w.word.toLowerCase()]) lexis[w.word.toLowerCase()] = w; }));
  const trFile = path.join(root, 'content/gloss-tr.json');
  const own = fs.existsSync(trFile) ? JSON.parse(fs.readFileSync(trFile, 'utf8')) : {};

  const forms = Object.create(null);
  const wanted = new Set();
  packs.forEach((p) => Object.values(p.tests).flat().forEach((q) => {
    (q.stem.replace(/\*\*/g, '').match(TOKEN) || []).forEach((tok) => {
      const t = tok.toLowerCase();
      if (FUNCTION.has(t) || t.length < 2) return;
      let l = lexis[t] ? t : own[t] && own[t].def ? t : lemmaOf(t);
      // WordNet'te olmayan tireli bileşik ("low-income"): son parçanın maddesi gösterilir.
      if (!l && t.includes('-')) { const h = t.split('-').pop(); l = own[h] && own[h].def ? h : lemmaOf(h); }
      if (l && typeof own[l] === 'string') l = own[l];
      if (!l || FUNCTION.has(l) || own[l] === null || (!wn.index[l] && !(own[l] && own[l].def))) return;
      forms[t] = l;
      wanted.add(l);
    });
  }));

  const pick = (lemma, posPref, synHints, sense) => {
    const entry = wn.index[lemma];
    let p = posPref && entry[posPref] ? posPref : null;
    let forced = null;
    if (sense) {
      const m = /^([nvar])(\d+)$/.exec(sense);
      const cand = { n: ['noun'], v: ['verb'], a: ['adj', 'adv'], r: ['adv'] }[m[1]].find((x) => entry[x]);
      if (!cand || !entry[cand].offsets[m[2] - 1]) throw new Error(`${lemma}: geçersiz anlam ${sense}`);
      p = cand;
      forced = Number(m[2]) - 1;
    }
    if (!p) p = Object.keys(entry).sort((a, b) => entry[b].tagCnt - entry[a].tagCnt || Object.keys(POS).indexOf(a) - Object.keys(POS).indexOf(b))[0];
    const sets = entry[p].offsets.map((off) => ({ off, s: wn.synset(p, off) }));
    let best = sets[forced || 0];
    if (forced === null && synHints && synHints.length) {
      const hint = new Set(synHints.map((x) => x.toLowerCase()));
      let score = 0;
      sets.forEach((c) => {
        const sc = c.s.words.filter((w) => hint.has(w)).length ;
        if (sc > score) { score = sc; best = c; }
      });
    }
    const syn = best.s.words.filter((w) => w !== lemma);
    if (p === 'adj' && syn.length < 2) {
      best.s.ptrs.filter((x) => x.sym === '&').slice(0, 3).forEach((x) => syn.push(wn.synset('adj', x.off).words[0]));
    }
    const ant = [];
    const antOf = (c) => {
      const me = c.s.words.indexOf(lemma) + 1;
      c.s.ptrs.filter((x) => x.sym === '!' && (x.src === me || x.src === 0)).forEach((x) => {
        const t = wn.synset(wn.posName[x.pos], x.off);
        ant.push(t.words[Math.max(0, x.dst - 1)]);
      });
    };
    antOf(best);
    // Yalnızca seçilen anlamın zıt anlamlıları alınır (başka anlamlardan gelenler yanıltıcı olabiliyor).
    return { pos: p, def: best.s.def, syn: [...new Set(syn)], ant: [...new Set(ant)] };
  };

  const posMap = (pos) => (/verb/.test(pos) ? 'verb' : /adj/.test(pos) ? 'adj' : /adv/.test(pos) ? 'adv' : /noun/.test(pos) ? 'noun' : null);
  const entries = {};
  const todo = [];
  [...wanted].sort().forEach((l) => {
    const lw = lexis[l];
    const mine = !lw && own[l] ? own[l] : null;
    const g = wn.index[l] ? pick(l, lw ? posMap(lw.pos) : null, lw ? lw.synonyms : null, mine && mine.sense) : { pos: mine.pos, def: mine.def, syn: [], ant: [] };
    // Özgün tanım verilen kelimede WordNet'in (yanlış) anlamının eş/zıt anlamlıları gösterilmez.
    const custom = mine && mine.def;
    const e = { pos: POS_TR[(mine && mine.pos) || g.pos], def: custom || g.def };
    const syn = (lw && lw.synonyms && lw.synonyms.length ? lw.synonyms : custom ? [] : g.syn).filter((s) => s.toLowerCase() !== l).slice(0, 4);
    const ant = (lw && lw.antonyms && lw.antonyms.length ? lw.antonyms : custom ? [] : g.ant).slice(0, 3);
    if (syn.length) e.syn = syn;
    if (ant.length) e.ant = ant;
    const ex0 = lw && lw.examples && lw.examples[0];
    const tr = lw ? (lw.meaning_tr || lw.turkish) : mine && mine.tr;
    const ex = ex0 ? ex0.en : mine && mine.ex;
    if (tr) e.tr = tr;
    if (ex) e.ex = ex;
    if (!tr || !ex) todo.push(`${l}\t${g.pos}\t${g.def.slice(0, 70)}`);
    entries[l] = e;
  });
  Object.keys(forms).forEach((f) => { if (forms[f] === f) delete forms[f]; });
  return { entries, forms, todo };
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('Kullanım: node scripts/build-gloss.js <WordNet dict klasörü> [--todo]'); process.exit(1); }
  const { entries, forms, todo } = build(dir);
  if (process.argv.includes('--todo')) { console.log(todo.join('\n')); console.error(`${todo.length} eksik / ${Object.keys(entries).length}`); process.exit(0); }
  if (todo.length) { console.error(`Türkçesi ya da örneği eksik ${todo.length} kelime var; önce content/gloss-tr.json'a ekleyin (--todo ile listeleyin).`); process.exit(1); }
  const out = path.join(root, 'data/gloss/gloss.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const payload = { source: 'Princeton WordNet 3.1 (tanımlar, eş/zıt anlamlılar) + Lexis içerikleri', entries, forms };
  fs.writeFileSync(out, JSON.stringify(payload) + '\n');
  console.log(`${path.relative(root, out)} yazıldı · ${Object.keys(entries).length} kelime · ${Object.keys(forms).length} çekim biçimi · ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
}

module.exports = { build };
