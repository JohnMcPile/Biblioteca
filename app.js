'use strict';
{
const $ = id => document.getElementById(id);
const FIELDS = ['titolo','autore','anno','edizione','editore','genere','posto','lingua','pagine','isbn','note'];
const LABELS = {anno:'Anno',edizione:'Edizione',editore:'Editore',posto:'Dove si trova',lingua:'Lingua',pagine:'Pagine',isbn:'ISBN',note:'Note',aggiunto_da:'Aggiunto da'};
const KINDS = [ // nome, colore, parole che lo riconoscono
  ['Romanzo', '#7a1f2b', /romanz|narrativ|racconti|novel/], ['Classico', '#234d36', /classic/], ['Giallo', '#a87412', /giall|thriller|noir|polizi|mister/],
  ['Fantascienza', '#1d5a68', /fantascien|distop/], ['Fantasy', '#56356e', /fantasy|fantastic/], ['Avventura', '#8f4a1c', /avventur/], ['Horror', '#2d2a33', /horror|orrore/],
  ['Rosa', '#a34a68', /^rosa|sentiment|amore/], ['Poesia', '#8a5a7d', /poes/], ['Teatro', '#963c3c', /teatr/], ['Storia', '#6f4a22', /stori/], ['Biografia', '#5d6526', /biogra|memori|diari/],
  ['Saggistica', '#27406b', /sagg|politic|econom|societ|psicolog/], ['Filosofia', '#51505f', /filosof|relig|spiritual/], ['Scienza', '#2c6b73', /scien|natura|medicin|matemat/], ['Arte', '#2b6b4f', /arte|music|cinema|fotograf|architett/],
  ['Cucina', '#b0481f', /cucin|ricett|vino/], ['Viaggi', '#34688c', /viagg|guid/], ['Bambini', '#c0691c', /bambin|ragazz|infanzia|fiab/], ['Fumetti', '#b52f35', /fumett|manga|graphic/]
];
const EXTRA = ['#4c5f3a', '#6b3f55', '#3f5a7d', '#7c5a35', '#3d6660', '#824838'];
const PAGE = 120;
let db = null, assets = null, store = null, canRead = false, canWeb = true, writer = false;
let books = [], loaded = false, shown = PAGE, current = null;
let F = null; // stato del modulo aperto
let kind = ''; // genere scelto

// ---------- utilità ----------
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const str = v => v == null ? '' : String(v).trim();
const flat = s => str(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const hash = s => { let n = 7; for (const c of s) n = (n * 31 + c.codePointAt(0)) >>> 0; return n; };
// i generi scritti a mano prendono il colore del genere noto più vicino, altrimenti uno fisso ricavato dal nome
const kindColor = g => { const t = flat(g); if (!t) return '#5b4a3a'; const k = KINDS.find(k => flat(k[0]) === t) || KINDS.find(k => k[2].test(t)); return k ? k[1] : EXTRA[hash(t) % EXTRA.length]; };
const colorOf = b => kindColor(b.genere);
const voices = b => Object.entries(b.commenti || {}).filter(([, c]) => c && !c.tolto).map(([id, c]) => ({ id, ...c })).sort((x, y) => (y.quando || 0) - (x.quando || 0));
const votes = b => { const v = voices(b).map(c => Number(c.voto)).filter(n => n >= 1 && n <= 5); return { n: v.length, avg: v.length ? v.reduce((a, c) => a + c, 0) / v.length : 0 }; };
const stars = n => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
const okId = id => /^[\w-]{8,64}$/.test(id);
const seen = 'IntersectionObserver' in window && new IntersectionObserver(l => l.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); e.target.load(); } }), { rootMargin: '400px' });
const titleKey = b => flat(b.titolo).replace(/^(il|lo|la|i|gli|le|un|uno|una|the)\s+|^(l|un)['’]\s*/, '');
const authorKey = b => {
  const parts = str(b.autore).split(/[;,&]| e /), w = parts[0].trim().split(/\s+/);
  if (w.length < 2) return flat(parts[0]) || '\uffff';
  let i = w.length - 1;
  while (i > 1 && /^(de|di|da|del|della|dalla|dal|van|von|le|la|lo)$/i.test(w[i - 1])) i--;
  return flat(w.slice(i).join(' ') + ' ' + w.slice(0, i).join(' '));
};
const newId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const local = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

let toastT, toastEnd;
function toast(text, undo, after) {
  clearTimeout(toastT); toastEnd?.(); toastEnd = after;
  const [s, b] = $('toast').children;
  s.textContent = text; b.hidden = !undo;
  b.onclick = () => { clearTimeout(toastT); toastEnd = null; $('toast').hidden = true; undo(); };
  // dentro una finestra aperta il messaggio deve starle sopra
  (document.querySelector('dialog[open]') || document.body).append($('toast'));
  $('toast').hidden = false;
  toastT = setTimeout(() => { $('toast').hidden = true; toastEnd?.(); toastEnd = null; }, undo ? 8000 : 4000);
}
const why = e => ({
  offline: 'Non c’è connessione. Riprova quando sei di nuovo in rete.',
  bad_token: 'La chiave di accesso GitHub non è valida o è scaduta. Aggiornala in Impostazioni.',
  read_only: 'La chiave di accesso permette solo di leggere. Per salvare serve una chiave con "Contents: Read and write".',
  not_found: 'Non trovo il repository dei dati. Controlla nome utente, repository e chiave in Impostazioni.',
  too_many: 'Troppe richieste a GitHub in poco tempo. Riprova tra qualche minuto.',
  busy: 'Altri stanno salvando in questo momento. Riprova tra qualche secondo.',
  gone: 'Questo libro è stato eliminato da qualcun altro.',
  damaged: 'Il file libri.json non è leggibile. Su GitHub, nella cronologia del file, puoi recuperare la versione precedente.'
}[e?.code] || 'Non sono riuscito a salvare. Controlla la connessione e riprova.');

// ---------- copertine ----------
function cover(b) {
  const box = el('div', { className: 'cover' });
  const made = () => {
    const c = colorOf(b), m = el('div', { className: 'made' }, el('b', { textContent: str(b.titolo) || 'Senza titolo' }), el('i', { textContent: str(b.autore) }));
    m.style.backgroundColor = c; return m;
  };
  box.append(made());
  const id = str(b.copertina);
  if (okId(id) && assets) {
    box.load = () => assets.url(id).then(src => { const img = el('img', { alt: '', src }); img.onload = () => box.replaceChildren(img); }).catch(() => {});
    if (seen) seen.observe(box); else box.load();
  }
  return box;
}

// ---------- elenco ----------
const nodes = new Map();
let words = [], wordsNow = '';
function lit(t) { // evidenzia le parole cercate
  if (!words.length) return [t];
  const map = [], plain = [...t].map((c, i) => { const f = flat(c) || ' '; for (let k = 0; k < f.length; k++) map.push(i); return f; }).join(''), on = new Set();
  for (const w of words) for (let i = plain.indexOf(w); i >= 0; i = plain.indexOf(w, i + 1)) for (let k = i; k < i + w.length; k++) on.add(map[k]);
  const out = []; let cur = '', was = false;
  [...t].forEach((c, i) => { if (on.has(i) !== was) { if (cur) out.push(was ? el('mark', { textContent: cur }) : cur); cur = ''; was = !was; } cur += c; });
  if (cur) out.push(was ? el('mark', { textContent: cur }) : cur);
  return out;
}
function cardNode(b) {
  const old = nodes.get(b.id);
  if (old && old.raw === b.raw && old.words === wordsNow) return old.node;
  const v = votes(b), tag = el('div', { className: 'tag' }, el('h3', {}, ...lit(str(b.titolo) || 'Senza titolo')), el('p', {}, ...lit(str(b.autore)), str(b.anno) && str(b.autore) ? ', ' : '', str(b.anno)));
  tag.style.borderColor = colorOf(b);
  if (v.n) { const e = el('div', { className: 'stars', textContent: stars(v.avg) }); e.setAttribute('role', 'img'); e.setAttribute('aria-label', 'Voto medio ' + v.avg.toFixed(1).replace('.', ',') + ' su 5'); tag.append(e); }
  const n = el('button', { className: 'card', type: 'button' }, cover(b), el('div', { className: 'edge' }), tag);
  n.onclick = () => { location.hash = 'libro-' + b.id; };
  nodes.set(b.id, { raw: b.raw, words: wordsNow, node: n });
  return n;
}
function options(sel, first, key) {
  const vals = [...new Set(books.map(b => str(b[key])).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
  const keep = sel.value;
  sel.replaceChildren(el('option', { value: '', textContent: first }), ...vals.map(v => el('option', { value: v, textContent: v })));
  sel.value = vals.includes(keep) ? keep : '';
  sel.hidden = !vals.length;
  return vals;
}
const OLD = ['#5a2a1c', '#3c4a2c', '#6b4a25', '#2c3b4a', '#5c1f26', '#4a3526', '#37433f', '#70552e'];
function drawRoom() { // la libreria sullo sfondo, con scala e lampada
  const W = Math.max(360, $('old').clientWidth), H = Math.max(300, $('old').clientHeight), o = [], step = 128;
  let k = 11; const rnd = n => (k = (Math.imul(k, 1103515245) + 12345) & 0x7fffffff, (k >> 12) % n);
  o.push('<defs><linearGradient id="wd" x2="0" y2="1"><stop stop-color="#5d3a20"/><stop offset="1" stop-color="#2c180b"/></linearGradient><linearGradient id="lt" x2="1"><stop stop-color="#000" stop-opacity=".45"/><stop offset=".3" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient><linearGradient id="gl" x2="0" y2="1"><stop stop-color="#2f8a63"/><stop offset="1" stop-color="#124a33"/></linearGradient></defs>');
  for (let y = H; y > -step; y -= step) {
    for (let x = 0; x < W;) {
      const w = 13 + rnd(20), h = 74 + rnd(34);
      if (rnd(19) === 0) { x += 16; continue; }
      o.push(`<rect x="${x}" y="${y - 12 - h}" width="${w}" height="${h}" rx="2" fill="${OLD[rnd(OLD.length)]}"/><rect x="${x}" y="${y - 12 - h}" width="${w}" height="${h}" rx="2" fill="url(#lt)"/><path d="M${x} ${y - h - 2}h${w}M${x} ${y - 24}h${w}" stroke="#c99f52" stroke-width="1.6" opacity=".7"/>`);
      x += w + 1;
    }
    o.push(`<rect y="${y - 12}" width="${W}" height="12" fill="url(#wd)"/><rect y="${y}" width="${W}" height="7" opacity=".45"/>`);
  }
  for (let x = W / 2 % 310 - 310; x < W; x += 310) o.push(`<rect x="${x + 146}" width="18" height="${H}" fill="url(#wd)"/><path d="M${x + 150} 0v${H}M${x + 160} 0v${H}" stroke="#8a5c33" opacity=".5"/>`);
  if (W > 900) {
    const x = W * .1, t = [];
    for (let y = 20; y < H; y += 44) { const d = (H - y) * .16; t.push(`M${x + d} ${y}h62`); }
    o.push(`<g fill="none" stroke-linecap="round"><path d="M${x + H * .16 + 6} -4L${x + 6} ${H}M${x + H * .16 + 68} -4L${x + 68} ${H}" stroke="#0007" stroke-width="13"/><path d="${t.join('')}" stroke="#a87442" stroke-width="8"/><path d="M${x + H * .16} -4L${x} ${H}M${x + H * .16 + 62} -4L${x + 62} ${H}" stroke="#b98550" stroke-width="10"/></g>`);
    const l = W * .87, b = H - 176; // lampada verde da biblioteca
    o.push(`<ellipse cx="${l}" cy="${b - 40}" rx="190" ry="120" fill="#ffd98a" opacity=".16"/><rect x="${l - 5}" y="${b - 92}" width="10" height="88" fill="#c79a45"/><path d="M${l - 46} ${b}q46 -26 92 0z" fill="#dcb161"/><path d="M${l - 78} ${b - 84}q6 -46 50 -46h56q44 0 50 46z" fill="url(#gl)"/><path d="M${l - 78} ${b - 84}h156l-6 7h-144z" fill="#ffe9b0"/><path d="M${l - 58} ${b - 100}q8 -20 34 -22" fill="none" stroke="#a5e0c4" stroke-width="4" opacity=".6" stroke-linecap="round"/>`);
  }
  $('old').setAttribute('viewBox', `0 0 ${W} ${H}`); $('old').innerHTML = o.join('');
}
function drawShelf() {
  const row = $('shelf');
  const list = [...books].sort((a, b) => (b.creato || 0) - (a.creato || 0)).slice(0, 60);
  const spines = list.map(b => {
    const k = hash(b.id), s = el('button', { className: 'spine', type: 'button', tabIndex: -1 }, el('span', { textContent: str(b.titolo) }));
    const w = Number(b.pagine) ? Math.min(56, Math.max(30, 24 + Number(b.pagine) / 22)) : 32 + k % 15;
    s.style.cssText = `width:${w}px;height:${134 + (k >> 4) % 38}px;background-color:${colorOf(b)}`;
    s.onclick = () => { location.hash = 'libro-' + b.id; };
    return s;
  });
  // volumi muti che riempiono lo scaffale
  const fill = Math.max(0, Math.ceil(innerWidth / 34) - spines.length);
  for (let i = 0; i < fill; i++) {
    const k = Math.imul(hash('v' + i), 2654435761) >>> 0, g = el('div', { className: 'spine' });
    g.style.cssText = `width:${24 + (k >>> 8) % 22}px;height:${118 + (k >>> 14) % 50}px;background-color:${OLD[(k >>> 20) % OLD.length]}`;
    spines.push(g);
  }
  row.replaceChildren(...spines);
}
const NOKIND = 'Senza genere';
function drawKinds(list) {
  const n = {}; for (const b of list) { const g = str(b.genere) || NOKIND; n[g] = (n[g] || 0) + 1; }
  if (kind && !n[kind]) n[kind] = 0;
  const names = Object.keys(n).sort((a, b) => (a === NOKIND) - (b === NOKIND) || a.localeCompare(b, 'it')), had = document.activeElement?.dataset?.k;
  const chip = (k, label, count, color) => {
    const b = el('button', { type: 'button' }, label, el('small', { textContent: count }));
    b.dataset.k = k; b.style.backgroundColor = color; b.setAttribute('aria-pressed', kind === k);
    b.onclick = () => { kind = kind === k ? '' : k; shown = PAGE; draw(); };
    return b;
  };
  $('kinds').hidden = !books.length;
  $('kinds').replaceChildren(chip('', 'Tutti', list.length, '#3a2416'), ...names.map(k => chip(k, k, n[k], kindColor(k === NOKIND ? '' : k))));
  if (had !== undefined) [...$('kinds').children].find(b => b.dataset.k === had)?.focus({ preventScroll: true });
}
function fillRow() { // completa l'ultimo ripiano
  $('grid').querySelectorAll('.gap').forEach(e => e.remove());
  const n = $('grid').children.length; if (!n) return;
  const cols = getComputedStyle($('grid')).gridTemplateColumns.split(' ').length;
  for (let i = n % cols; i && i < cols; i++) $('grid').append(el('div', { className: 'gap' }, el('i'), el('div', { className: 'edge' })));
}
function say(t, p) { $('msg').hidden = !t; $('msg').children[0].textContent = t || ''; $('msg').children[1].textContent = p || ''; }
function draw() {
  if (!loaded) return;
  words = flat($('q').value).split(/\s+/).filter(Boolean); wordsNow = words.join(' ');
  const p = $('place').value, by = $('sort').value;
  const hit = books.filter(b => (!p || str(b.posto) === p) && words.every(w => b.text.includes(w)));
  drawKinds(hit);
  const list = hit.filter(b => !kind || (str(b.genere) || NOKIND) === kind);
  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  list.sort({
    new: (a, b) => (b.creato || 0) - (a.creato || 0),
    title: (a, b) => titleKey(a).localeCompare(titleKey(b), 'it'),
    author: (a, b) => cmp(authorKey(a), authorKey(b)) || (Number(a.anno) || 9999) - (Number(b.anno) || 9999),
    year: (a, b) => (Number(b.anno) || 0) - (Number(a.anno) || 0),
    vote: (a, b) => votes(b).avg - votes(a).avg || votes(b).n - votes(a).n
  }[by]);
  if (words.length) { // prima i titoli, poi gli altri campi
    const rank = b => { const t = flat(b.titolo); return t.startsWith(wordsNow) || titleKey(b).startsWith(wordsNow) ? 0 : words.every(w => t.includes(w)) ? 1 : 2; };
    list.sort((a, b) => rank(a) - rank(b));
  }
  const filtered = words.length || kind || p;
  $('count').textContent = books.length === 1 ? '1 libro' : books.length ? books.length + ' libri' : 'Ancora nessun libro';
  $('find').hidden = !books.length;
  $('info').replaceChildren(filtered && books.length ? (list.length === 1 ? '1 libro trovato' : list.length + ' libri trovati') : '');
  $('grid').replaceChildren(...list.slice(0, shown).map(cardNode)); fillRow();
  $('more').hidden = list.length <= shown;
  $('foot').hidden = !books.length;
  if (!books.length) say('Lo scaffale è vuoto', writer ? 'Fotografa la copertina o il codice a barre del primo libro, controlla i dati e salva. Se preferisci, scrivili a mano.' : 'Qui compariranno i libri quando qualcuno li aggiunge.');
  else if (!list.length) say('Nessun libro trovato', 'Prova con meno parole o togli i filtri.');
  else say('');
}
function refresh(snap) {
  books = snap.docs.map(d => { const raw = d.data(); return { ...raw, id: d.id, raw, text: flat(FIELDS.map(k => str(raw[k])).join(' ')) }; });
  const gs = [...new Set([...KINDS.map(k => k[0]), ...books.map(b => str(b.genere)).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'it')), ps = options($('place'), 'Ovunque', 'posto');
  $('genres').replaceChildren(...gs.map(v => el('option', { value: v })));
  $('places').replaceChildren(...ps.map(v => el('option', { value: v })));
  drawShelf(); draw(); route();
}

// ---------- scheda ----------
let cardRaw = null, vote = 0;
const day = t => t ? new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
function reviews(b) {
  const list = voices(b), v = votes(b), box = el('section', { className: 'rev' }, el('h3', { textContent: 'Le recensioni di famiglia' }));
  if (v.n) box.append(el('p', { className: 'sum' }, el('span', { className: 'stars', textContent: stars(v.avg) }), ` ${v.avg.toFixed(1).replace('.', ',')} su 5, ${v.n === 1 ? '1 voto' : v.n + ' voti'}`));
  else if (!list.length) box.append(el('p', { className: 'sum', textContent: 'Nessuno ne ha ancora parlato in casa.' }));
  for (const c of list) {
    const top = el('div', {}, el('b', { textContent: str(c.nome) || 'Qualcuno' }), ' ', Number(c.voto) ? el('span', { className: 'stars', textContent: stars(Math.min(5, Number(c.voto))) }) : '', ' ', el('time', { textContent: day(c.quando) }));
    const row = el('div', { className: 'voice' }, top);
    if (writer) {
      const x = el('button', { className: 'plain', type: 'button', textContent: 'Togli' });
      x.setAttribute('aria-label', 'Togli il commento di ' + (str(c.nome) || 'qualcuno'));
      x.onclick = async () => {
        x.disabled = true;
        const { id, ...keep } = c, put = d => db.doc('books/' + b.id).update({ commenti: { [id]: d } });
        try { await put({ nome: '', testo: '', voto: 0, quando: 0, tolto: true }); toast('Commento tolto.', () => put({ ...keep, tolto: false }).catch(e => toast(why(e)))); }
        catch (e) { x.disabled = false; toast(why(e)); }
      };
      row.append(x);
    }
    if (str(c.testo)) row.append(el('p', { textContent: str(c.testo) }));
    box.append(row);
  }
  if (writer) { $('say').hidden = false; box.append($('say')); }
  return box;
}
function drawVote() { [...$('pick5').querySelectorAll('button')].forEach((x, i) => { x.classList.toggle('on', i < vote); x.textContent = i < vote ? '★' : '☆'; x.setAttribute('aria-pressed', i + 1 === vote); }); }
function askName(open) { const n = local.get('nome'); $('nameBox').hidden = !open && !!n; $('sayAs').hidden = !$('nameBox').hidden; $('sayWho').textContent = n; }
$('sayCh').onclick = () => { askName(true); $('c-name').focus(); $('c-name').select(); };
function resetSay() { vote = 0; $('c-text').value = ''; $('c-name').value = local.get('nome'); askName(); $('sayN').hidden = true; drawVote(); }
for (let i = 1; i <= 5; i++) { const x = el('button', { type: 'button' }); x.setAttribute('aria-label', i === 1 ? '1 stella' : i + ' stelle'); x.onclick = () => { vote = vote === i ? 0 : i; drawVote(); }; $('pick5').append(x); }
$('say').onsubmit = async e => {
  e.preventDefault();
  const id = current, nome = $('c-name').value.trim(), testo = $('c-text').value.trim(), bad = t => { $('sayN').textContent = t; $('sayN').hidden = false; };
  if (!nome) { askName(true); $('c-name').focus(); return bad('Scrivi il tuo nome, così gli altri sanno chi parla.'); }
  if (!vote && !testo) return bad('Scegli le stelle o scrivi un commento.');
  $('sayOk').disabled = true;
  try {
    await db.doc('books/' + id).update({ commenti: { ['c' + newId()]: { nome, voto: vote, testo, quando: Date.now(), tolto: false } } });
    local.set('nome', nome); if (current === id) resetSay(); toast('Recensione aggiunta.');
  } catch (e) { bad(why(e)); }
  $('sayOk').disabled = false;
};
function route() {
  const m = location.hash.match(/^#libro-([\w-]+)$/), b = m && books.find(x => x.id === m[1]);
  if (!b) {
    if ($('card').open) $('card').close();
    if (m && loaded && current !== m[1]) { current = m[1]; toast('Questo libro non è più nel catalogo.'); }
    return;
  }
  const again = current === b.id && $('card').open;
  if (current !== b.id) resetSay();
  current = b.id;
  if (again && cardRaw === b.raw) return;
  cardRaw = b.raw;
  const typing = $('say').contains(document.activeElement) && document.activeElement;
  const dl = el('dl');
  for (const k in LABELS) if (str(b[k])) dl.append(el('div', {}, el('dt', { textContent: LABELS[k] }), el('dd', { textContent: str(b[k]) })));
  const tag = el('span', { className: 'kind', textContent: str(b.genere) || NOKIND }); tag.style.backgroundColor = colorOf(b);
  $('cardB').replaceChildren(el('div', { className: 'two' }, cover(b), el('div', {},
    el('h2', { id: 'cardT', textContent: str(b.titolo) || 'Senza titolo' }), el('p', { className: 'by', textContent: str(b.autore) || 'Scrittore da aggiungere' }), tag, dl, reviews(b))));
  if (typing) typing.focus({ preventScroll: true });
  $('cardE').hidden = !writer;
  if (!again) { $('cardB').scrollTop = 0; $('sure').hidden = true; if (!$('card').open && !$('edit-book').open) { $('card').showModal(); $('cardB').scrollTop = 0; } }
}
function closeCard() { current = null; if ($('card').open) $('card').close(); if (location.hash.startsWith('#libro-')) location.hash = ''; }
$('cardX').onclick = closeCard;
$('card').addEventListener('cancel', e => { e.preventDefault(); closeCard(); });
$('card').onclick = e => { if (e.target === $('card')) closeCard(); };
addEventListener('hashchange', route);
$('edit').onclick = () => { const b = books.find(x => x.id === current); if (b) { closeCard(); openForm(b); } };
$('del').onclick = () => { $('sure').hidden = false; $('cardE').hidden = true; $('delNo').focus(); };
$('delNo').onclick = () => { $('sure').hidden = true; $('cardE').hidden = false; };
$('delYes').onclick = async () => {
  const b = books.find(x => x.id === current); if (!b) return;
  $('delYes').disabled = true;
  try {
    const keep = JSON.parse(JSON.stringify(b.raw));
    await db.doc('books/' + b.id).delete();
    $('sure').hidden = true; closeCard();
    toast('Libro eliminato.', () => db.doc('books/' + b.id).set(keep).catch(e => toast(why(e))),
      () => { if (keep.copertina) assets.delete(keep.copertina).catch(() => {}); });
  } catch (e) { toast(why(e)); }
  $('delYes').disabled = false;
};

// ---------- foto ----------
async function shrink(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .82));
    if (!blob) throw 0;
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
const toData = blob => new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = j; f.readAsDataURL(blob); });
const toBlob = data => { const s = atob(data.split(',')[1]), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type: 'image/jpeg' }); };

let want = 'cover';
const ask = (input, what, many) => { want = what; input.multiple = !!many; input.value = ''; input.click(); };
for (const i of ['cam', 'gal']) $(i).onchange = async e => {
  const files = [...e.target.files], file = files[0]; if (!file) return;
  const what = want;
  if (what === 'cover' && files.length > 1 && !F) { Q = { files, i: -1, ctl: new AbortController(), ready: {} }; return nextPhoto(); }
  if (!F) openForm();
  const f = F;
  if (what === 'cover') return usePhoto(f, preparePhoto(file));
  if (what === 'bar') try {
    note('Leggo il codice a barre…');
    const code = await lettura.codice(file);
    if (F !== f) return;
    if (!code) return note('Non trovo il codice a barre nella foto. Avvicinati e tienilo dritto, oppure scrivi il numero ISBN.', true);
    $('f-isbn').value = code; f.dirty = true; return lookup();
  } catch { if (F === f) badPhoto(); return; }
  try {
    const blob = await shrink(file, 1600);
    if (F === f) read(f, blob, 'page');
  } catch { if (F === f) badPhoto(); }
};
const badPhoto = () => note('Non riesco ad aprire questa foto. Provane un’altra, oppure scrivi i dati a mano.', true);
async function preparePhoto(file) { const blob = await shrink(file, 900); return { blob, data: await toData(blob) }; }
async function usePhoto(f, job, early) {
  try {
    const { blob, data } = await job;
    if (F !== f) return;
    Object.assign(f, { photo: data, uploaded: '', dropped: false, dirty: true });
    drawPhoto(); await read(f, blob, 'cover', early);
    if (F === f && Q) aheadPhoto();
  } catch { if (F === f) badPhoto(); }
}
// più copertine: una scheda alla volta, e intanto si legge già la foto successiva
let Q = null;
function aheadPhoto() {
  const q = Q, n = q.i + 1;
  if (!q.files[n] || q.ready[n]) return;
  const job = preparePhoto(q.files[n]), early = canRead ? job.then(({ blob }) => askPhoto(blob, 'cover', q.ctl.signal)) : null;
  job.catch(() => {}); early?.catch(() => {});
  q.ready[n] = { job, early };
}
function nextPhoto() {
  Q.i++;
  if (Q.i >= Q.files.length) return shut();
  openForm();
  const r = Q.ready[Q.i]; delete Q.ready[Q.i];
  usePhoto(F, r?.job || preparePhoto(Q.files[Q.i]), r?.early);
}
const left = () => Q ? Q.files.length - Q.i - 1 : 0;
$('shoot').onclick = () => ask($('cam'), 'cover');
$('pick').onclick = () => ask($('gal'), 'cover', true);
$('hand').onclick = () => { openForm(); $('f-titolo').focus(); };
$('bar').onclick = () => ask($('cam'), 'bar');
$('fBar').onclick = () => ask($('cam'), 'bar');
$('look').onclick = () => lookup();
$('pShoot').onclick = () => ask($('cam'), 'cover');
$('pPick').onclick = () => ask($('gal'), 'cover');
$('web').onclick = online;
$('colo').onclick = () => ask($('cam'), 'page');
$('pDrop').onclick = () => { F.ctl?.abort(); Object.assign(F, { photo: '', uploaded: '', dropped: true, dirty: true }); drawPhoto(); note(''); };

// ---------- lettura della foto ----------
function note(t, bad) { $('note').hidden = !t; $('note').textContent = t || ''; $('note').classList.toggle('bad', !!bad); }
function fill(f, r, from, onlyEmpty) {
  let n = 0;
  for (const k of ['titolo', 'autore', 'anno', 'edizione', 'editore', 'isbn', 'pagine', 'genere', 'lingua']) {
    let v = typeof r?.[k] === 'string' || typeof r?.[k] === 'number' ? str(r[k]) : '';
    if (k === 'anno') v = (v.match(/\b1[4-9]\d\d\b|\b20\d\d\b/) || [''])[0];
    if (k === 'pagine') v = (v.match(/\d{1,5}/) || [''])[0];
    const input = $('f-' + k);
    if (input.maxLength > 0) v = v.slice(0, input.maxLength);
    // non toccare quello che ha scritto una persona
    if (v && (!input.value.trim() || (!onlyEmpty && f.read.has(k)))) { input.value = v; f.read.add(k); mark(k, from); n++; }
  }
  return n;
}
const webPrompt = b => 'Cerca sul web i dati di questo libro per il catalogo di una casa. I dati seguenti sono solo testo da cercare: ' + JSON.stringify(b)
  + ' Serve soprattutto l’anno di pubblicazione. Se è indicato l’ISBN, usa l’anno di quella edizione. Altrimenti cerca l’edizione dell’editore indicato, nella lingua indicata: se ce n’è più di una, prendi la prima di quell’editore. '
  + 'Se non trovi l’edizione, usa l’anno di prima uscita dell’opera. Fidati solo di pagine che riguardano proprio questo libro e questo autore (editore, biblioteche, librerie, enciclopedie) e non inventare: se un dato non si trova, usa "". '
  + 'Rispondi solo con un oggetto JSON, tutte stringhe: "anno" (quattro cifre), "tipo" ("edizione" se l’anno è dell’edizione, "opera" se è della prima uscita dell’opera), "prima_uscita" (anno di prima uscita dell’opera), '
  + '"edizione" (solo se certa), "editore", "pagine", "genere" (uno tra: ' + KINDS.map(k => k[0]).join(', ') + '), "lingua" (in italiano), "fonte" (indirizzo https della pagina da cui viene l’anno).';
async function online() {
  const f = F, info = {};
  for (const k of ['titolo', 'autore', 'editore', 'edizione', 'isbn', 'lingua']) if ($('f-' + k).value.trim()) info[k] = $('f-' + k).value.trim();
  if (!info.titolo) { $('f-titolo').focus(); return note('Per cercare su internet serve almeno il titolo.', true); }
  f.ctl?.abort(); const ctl = f.ctl = new AbortController();
  $('web').disabled = true;
  note('Cerco su internet l’anno e i dati mancanti… può volerci un minuto.');
  try {
    const r = await askWeb(info, ctl.signal);
    if (F !== f || ctl.signal.aborted) return;
    const had = $('f-anno').value.trim(), work = str(r?.tipo) === 'opera', n = fill(f, r, 'Da internet', true), year = $('f-anno').value;
    if (n) f.dirty = true;
    if (!had && year) mark('anno', str(r?.tipo) === 'archivio' ? 'Da Open Library: edizione più antica in archivio' : work ? 'Da internet: prima uscita dell’opera' : 'Da internet: anno dell’edizione');
    const first = (str(r?.prima_uscita).match(/\b\d{4}\b/) || [''])[0];
    note(!had && !year ? 'Su internet non ho trovato l’anno di questo libro. Di solito è stampato nelle prime o ultime pagine.'
      : !n ? 'Non c’erano altri dati da aggiungere.'
      : 'Ho aggiunto i dati trovati su internet: controllali prima di salvare.' + (!had && !work && first && first !== year ? ' L’opera è uscita per la prima volta nel ' + first + '.' : ''), !had && !year);
    if (/^https:\/\//.test(str(r?.fonte)) && !had && year) $('note').append(' ', el('a', { href: str(r.fonte), target: '_blank', rel: 'noopener noreferrer', textContent: 'Vedi la fonte' }));
  } catch (e) {
    if (F === f && e?.code !== 'cancelled') note(webWhy(e), true);
  } finally { if (f.ctl === ctl || F !== f) $('web').disabled = false; }
}
const askWeb = (info, signal) => lettura.web(info, local.get('chiaveClaude'), webPrompt(info), signal);
const webWhy = e => e?.code === 'rate_limited' ? 'Limite di ricerche raggiunto. Riprova più tardi o scrivi l’anno a mano.' : 'La ricerca su internet non è riuscita. Riprova con il pulsante, oppure scrivi l’anno a mano.';
async function lookup() {
  const f = F, code = $('f-isbn').value.replace(/[^\dXx]/g, '');
  if (!/^(\d{13}|\d{9}[\dXx])$/.test(code)) return note('L’ISBN ha 13 cifre (10 nei libri più vecchi). Controlla il numero.', true);
  note('Cerco il libro su Open Library…');
  try {
    const r = await lettura.isbn(code);
    if (F !== f) return;
    if (!r) return note('Open Library non conosce questo ISBN. Scrivi tu i dati: il numero resta salvato.', true);
    fill(f, r, 'Da Open Library'); f.dirty = true; twin();
    if (!f.twin && !$('f-anno').value.trim()) return online();
    if (!f.twin) note('I campi colorati arrivano da Open Library: controllali prima di salvare.');
  } catch { if (F === f) note('Non riesco a raggiungere Open Library. Riprova, oppure scrivi i dati a mano.', true); }
}
async function read(f, blob, kind, early) {
  f.ctl?.abort();
  if (!canRead) { note('La foto è pronta come copertina. Per i dati usa il codice a barre, oppure scrivili a mano.'); return; }
  const ctl = f.ctl = new AbortController();
  note('Leggo la foto… può volerci fino a un minuto. Intanto puoi scrivere.');
  try {
    const r = await (early || askPhoto(blob, kind, ctl.signal));
    if (F !== f || ctl.signal.aborted) return;
    const n = fill(f, r, 'Letto dalla foto');
    f.dirty = true; twin();
    if (!n) note('Non sono riuscito a leggere i dati da questa foto. Riprova con più luce, oppure scrivili a mano.', true);
    else if (canWeb && $('f-titolo').value.trim() && !$('f-anno').value.trim() && !f.twin) return online();
    else if (!f.twin) note('I campi colorati li ho letti dalla foto: controllali prima di salvare.' + ($('f-anno').value ? '' : ' Anno ed edizione di solito sono nelle prime o ultime pagine.'));
  } catch (e) {
    if (F !== f || e?.code === 'cancelled') return;
    note({ rate_limited: 'Limite della chiave Claude raggiunto. Riprova più tardi o scrivi i dati a mano.', claude_key: 'La chiave Claude non è valida. Correggila in Impostazioni; intanto puoi scrivere i dati a mano.', offline: 'Non riesco a raggiungere Claude. Controlla la connessione o scrivi i dati a mano.' }[e?.code] || 'La lettura non è riuscita. Riprova con un’altra foto o scrivi i dati a mano.', true);
  }
}
function askPhoto(blob, kind, signal) {
  const prompt = (kind === 'cover'
    ? 'L’immagine è la foto della copertina di un libro.'
    : 'L’immagine è la foto di una pagina interna di un libro (frontespizio o colophon), dove sono stampati anno, edizione, editore e ISBN.')
    + ' Ricava i dati per la scheda di un catalogo di casa. Rispondi solo con un oggetto JSON con queste chiavi, tutte stringhe: '
    + '"titolo" (con eventuale sottotitolo), "autore" (nome e cognome, più autori separati da ;), "anno" (anno di pubblicazione di QUESTA edizione, quattro cifre), '
    + '"edizione" (numero o tipo di edizione), "editore", "isbn", "pagine", "genere" (uno tra: ' + KINDS.map(k => k[0]).join(", ") + '), "lingua" (in italiano, la lingua del testo). '
    + 'Riporta solo ciò che si legge nella foto; solo genere e lingua si possono dedurre. Se un dato non si legge, usa "" e non indovinare: in particolare l’anno e l’edizione. '
    + 'Usa maiuscole normali anche se la copertina è tutta maiuscola. Se non è un libro o non si legge nulla, lascia tutte le chiavi vuote. '
    + 'Esempio: {"titolo":"Il barone rampante","autore":"Italo Calvino","anno":"","edizione":"","editore":"Einaudi","isbn":"","pagine":"","genere":"Romanzo","lingua":"Italiano"}';
  return lettura.claude(local.get('chiaveClaude'), prompt, blob, signal);
}
function mark(k, on) { // on: da dove arriva il dato, o niente
  const l = $('f-' + k).closest('label'); l.classList.toggle('read', !!on); l.querySelector('small')?.remove();
  if (on) l.append(el('small', { textContent: on }));
}

// ---------- modulo ----------
function drawPhoto() {
  const f = F, old = !f.dropped && f.orig?.copertina, src = f.photo || old;
  const show = u => $('prev').replaceChildren(el('img', { src: u, alt: 'Copertina' }));
  $('prev').replaceChildren(el('div', { className: 'none', textContent: 'Nessuna foto' }));
  if (f.photo) show(f.photo);
  else if (old && okId(old)) assets.url(old).then(u => { if (F === f && !f.photo && !f.dropped) show(u); }).catch(() => {});
  $('pDrop').hidden = !src;
  $('colo').hidden = !canRead; $('web').hidden = !canWeb; $('web').disabled = false;
}
const saveText = () => left() ? 'Salva e passa al prossimo' : 'Salva';
function openForm(b) {
  F?.ctl?.abort();
  F = { id: b?.id || newId(), orig: b ? JSON.parse(JSON.stringify(b.raw)) : null, photo: '', uploaded: '', dropped: false, dirty: false, read: new Set() };
  for (const k of FIELDS) { $('f-' + k).value = str(F.orig?.[k]); mark(k, ''); }
  if (!b) $('f-posto').value = local.get('ultimoPosto');
  $('formT').textContent = F.orig ? 'Modifica libro' : Q ? `Libro ${Q.i + 1} di ${Q.files.length}` : 'Nuovo libro';
  $('save').textContent = saveText(); $('saveMore').textContent = Q ? 'Salta questa foto' : 'Salva e aggiungi un altro';
  $('saveMore').hidden = !!F.orig;
  $('lose').hidden = true; $('formE').hidden = false;
  note(''); drawPhoto(); twin();
  if (!$('edit-book').open) $('edit-book').showModal();
  document.querySelector('#edit-book .body').scrollTop = 0;
}
function twin() { // libro già presente?
  const t = flat($('f-titolo').value), a = flat($('f-autore').value);
  const d = !F.orig && t && books.find(b => b.id !== F.id && flat(b.titolo) === t && (!a || !flat(b.autore) || flat(b.autore) === a));
  if (d) { F.twin = true; note('Questo titolo c’è già nel catalogo' + (str(d.posto) ? ' (' + str(d.posto) + ')' : '') + '. Puoi salvarlo comunque, se è un’altra copia.'); }
  else if (F.twin) { F.twin = false; note(''); }
}
$('form').addEventListener('input', e => {
  const k = e.target.id.slice(2); F.dirty = true; F.read.delete(k); mark(k, false);
  if (k === 'titolo' || k === 'autore') twin();
});
$('form').onsubmit = e => e.preventDefault();
const shut = () => { Q?.ctl.abort(); Q = null; F?.ctl?.abort(); F = null; $('edit-book').close(); route(); };
const tryShut = () => { if (F?.saving) return; if (F?.dirty || Q) { $('lose').firstChild.textContent = left() ? `Chiudere senza salvare? Restano anche ${left() === 1 ? 'un’altra foto' : left() + ' altre foto'} da catalogare.` : 'Chiudere senza salvare?'; $('lose').hidden = false; $('formE').hidden = true; $('loseNo').focus(); } else shut(); };
$('formX').onclick = tryShut;
$('edit-book').addEventListener('cancel', e => { if (e.target !== $('edit-book')) return; e.preventDefault(); tryShut(); });
$('loseYes').onclick = shut;
$('loseNo').onclick = () => { $('lose').hidden = true; $('formE').hidden = false; };
async function save(more) {
  const f = F; if (!f || f.saving) return;
  const v = Object.fromEntries(FIELDS.map(k => [k, $('f-' + k).value.trim()]));
  const stop = (t, k) => { note(t, true); $('note').scrollIntoView({ block: 'center' }); if (k) $('f-' + k).focus(); };
  if (!v.titolo) return stop('Manca il titolo: serve per ritrovare il libro.', 'titolo');
  if (v.anno && !/^\d{3,4}$/.test(v.anno)) return stop('L’anno va scritto in cifre, per esempio 1998.', 'anno');
  if (v.pagine && !/^\d+$/.test(v.pagine)) return stop('Le pagine vanno scritte in cifre.', 'pagine');
  f.ctl?.abort(); f.saving = true;
  const off = on => { for (const i of ['save', 'saveMore', 'formX', 'pShoot', 'pPick', 'pDrop', 'colo', 'web', 'look', 'fBar']) $(i).disabled = on; $('save').textContent = on ? 'Salvo…' : saveText(); };
  off(true);
  try {
    if (f.photo && !f.uploaded) {
      f.uploaded = (await assets.upload(toBlob(f.photo), { type: 'image/jpeg' })).id;
    }
    const pic = f.uploaded ? { copertina: f.uploaded } : f.dropped ? { copertina: '' } : {};
    const doc = db.doc('books/' + f.id);
    if (f.orig) {
      // solo i campi cambiati, così non si cancellano le modifiche fatte intanto da altri
      const diff = { ...pic };
      for (const k of FIELDS) if (v[k] !== str(f.orig[k])) diff[k] = v[k];
      if (Object.keys(diff).length) await doc.update({ ...diff, modificato: Date.now() });
      if (Object.keys(pic).length && f.orig.copertina) assets.delete(f.orig.copertina).catch(() => {});
    } else await doc.set({ copertina: '', ...v, ...pic, creato: Date.now(), ...(local.get('nome') && { aggiunto_da: local.get('nome') }) });
    local.set('ultimoPosto', v.posto);
    off(false); f.dirty = false; f.saving = false;
    if (Q) nextPhoto(); else if (more) openForm(); else shut();
    toast('«' + v.titolo + '» è nel catalogo.');
  } catch (e) { f.saving = false; off(false); stop(why(e)); }
}
$('save').onclick = () => save(false);
$('saveMore').onclick = () => { if (!Q) return save(true); if (!F?.saving) nextPhoto(); };

// ---------- comandi ----------
let qT;
$('q').oninput = () => { clearTimeout(qT); qT = setTimeout(() => { shown = PAGE; draw(); }, 120); };
$('sort').value = local.get('ordine') || 'new'; if (!$('sort').value) $('sort').value = 'new';
$('sort').onchange = () => { local.set('ordine', $('sort').value); draw(); };
$('place').onchange = () => { shown = PAGE; draw(); };
$('more').onclick = () => { shown += PAGE; draw(); };
$('csv').onclick = async () => {
  const cell = v => { v = str(v); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const rows = [['titolo', 'scrittore', 'anno', 'edizione', 'editore', 'genere', 'dove si trova', 'lingua', 'pagine', 'isbn', 'note', 'voto medio'], ...[...books].sort((a, b) => titleKey(a).localeCompare(titleKey(b), 'it')).map(b => [...FIELDS.map(k => b[k]), votes(b).n ? votes(b).avg.toFixed(1).replace('.', ',') : ''])];
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv' }));
  el('a', { href: url, download: 'libri-di-casa.csv' }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// ---------- accesso ----------
const saved = () => ({ owner: local.get('accesso.owner') || CONFIG.proprietario, repo: local.get('accesso.repo') || CONFIG.archivio, token: local.get('accesso.token') });
function openAccess(text) {
  const a = saved();
  $('a-name').value = local.get('nome'); $('a-owner').value = a.owner; $('a-repo').value = a.repo; $('a-token').value = a.token; $('a-claude').value = local.get('chiaveClaude');
  $('accN').hidden = !text; $('accN').textContent = text || '';
  $('accX').hidden = !store; $('accOut').hidden = !a.token; $('accOk').textContent = store ? 'Salva' : 'Entra';
  if (!$('access').open) $('access').showModal();
}
$('conf').onclick = () => openAccess();
$('accX').onclick = () => $('access').close();
$('access').addEventListener('cancel', e => { if (!store) e.preventDefault(); });
$('accOk').onclick = async () => {
  const a = { owner: $('a-owner').value.trim(), repo: $('a-repo').value.trim(), token: $('a-token').value.trim() };
  const bad = t => { $('accN').textContent = t; $('accN').hidden = false; $('accN').scrollIntoView({ block: 'center' }); };
  const nome = $('a-name').value.trim();
  if (!nome) { $('a-name').focus(); return bad('Scrivi il tuo nome: comparirà accanto alle tue recensioni.'); }
  if (!a.owner || !a.repo || !a.token) return bad('Servono nome utente, repository e chiave di accesso GitHub.');
  $('accOk').disabled = true;
  try {
    await creaArchivio(a).check();
    for (const k in a) local.set('accesso.' + k, a[k]);
    local.set('nome', nome); local.set('chiaveClaude', $('a-claude').value.trim());
    if (local.get('accesso.token') !== a.token) return bad('Questo browser non permette di salvare la chiave. Disattiva la navigazione privata.');
    location.reload();
  } catch (e) { bad(why(e)); } finally { $('accOk').disabled = false; }
};
$('accOut').onclick = async () => { await store?.forget(); for (const k of ['accesso.owner', 'accesso.repo', 'accesso.token', 'chiaveClaude', 'ultimoPosto', 'nome']) try { localStorage.removeItem(k); } catch {} location.reload(); };
addEventListener('beforeunload', e => { if (F?.dirty) e.preventDefault(); });

// ---------- avvio ----------
drawRoom(); drawShelf();
let wide = innerWidth, sizeT;
new ResizeObserver(() => { clearTimeout(sizeT); sizeT = setTimeout(() => { drawRoom(); fillRow(); if (innerWidth !== wide) { wide = innerWidth; drawShelf(); } }, 120); }).observe(document.querySelector('header'));
if (!saved().token) { $('count').textContent = 'Non sei ancora entrato'; openAccess(); }
else {
  store = creaArchivio(saved()); db = store.db; assets = store.assets; writer = true;
  canRead = !!local.get('chiaveClaude'); $('add').hidden = false;
  let last = '';
  db.collection('books').onSnapshot(snap => {
    if (!snap.metadata.fromCache || snap.docs.length) { loaded = true; refresh(snap); }
  }, e => {
    const code = e?.code || '';
    if (!e) { if (last) draw(); last = ''; return; }
    if (code === last) return;
    last = code;
    if (!loaded) { $('count').textContent = 'Catalogo non raggiungibile'; say('Non riesco ad aprire il catalogo', why(e)); }
    else toast((code === 'offline' ? 'Sei fuori rete: vedi l’ultima copia salvata.' : why(e)));
  });
}
}
