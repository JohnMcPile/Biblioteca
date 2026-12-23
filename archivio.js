// Dati su GitHub: libri.json contiene il catalogo, copertine/<id>.jpg le foto.
// Ogni salvataggio rilegge il file, applica la singola modifica e lo riscrive indicando la versione letta (sha):
// se intanto ha salvato qualcun altro GitHub rifiuta, e la modifica viene riapplicata sui dati nuovi.
window.creaArchivio = ({ owner, repo, token }) => {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const key = `libri:${owner}/${repo}`;
  let state = { rev: 0, libri: {} }, etag = '', listeners = [], queue = Promise.resolve();

  async function call(path, opt = {}) {
    let r;
    try {
      r = await fetch(base + path, { cache: 'no-store', ...opt, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...opt.headers } });
    } catch { throw { code: 'offline' }; }
    if (r.ok || opt.allow?.includes(r.status)) return r;
    if (r.status === 401) throw { code: 'bad_token' };
    if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw { code: 'too_many' };
    if (r.status === 403) throw { code: 'read_only' };
    if (r.status === 404) throw { code: 'not_found' };
    if (r.status === 409 || r.status === 422) throw { code: 'conflict' };
    throw { code: 'unavailable' };
  }
  const encode = s => { const a = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < a.length; i += 8192) o += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(o); };
  const decode = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), c => c.charCodeAt(0)));
  const parse = t => { const d = JSON.parse(t); if (!d || typeof d.libri !== 'object' || !d.libri) throw { code: 'damaged' }; return { rev: Number(d.rev) || 0, libri: d.libri }; };

  async function pull(useEtag) {
    const r = await call('/contents/libri.json', { allow: [404, 304], headers: useEtag && etag ? { 'If-None-Match': etag } : {} });
    if (r.status === 304) return null;
    if (r.status === 404) { await call(''); return { sha: undefined, data: { rev: 0, libri: {} } }; } // archivio raggiungibile ma ancora vuoto
    const j = await r.json();
    // oltre 1 MB il contenuto non arriva qui: si legge il blob
    const text = decode(j.content || (await (await call('/git/blobs/' + j.sha)).json()).content);
    let data; try { data = parse(text); } catch { throw { code: 'damaged' }; }
    return { sha: j.sha, data, etag: r.headers.get('etag') || '' };
  }
  const snap = cached => ({ docs: Object.entries(state.libri).map(([id, b]) => ({ id, data: () => b })), metadata: { fromCache: cached } });
  function emit(cached) {
    if (!cached) try { localStorage.setItem(key, JSON.stringify(state)); } catch {}
    listeners.forEach(l => l.next(snap(cached)));
  }
  function take(data) { // tiene gli stessi oggetti per i libri non cambiati
    for (const id in data.libri) if (JSON.stringify(state.libri[id]) === JSON.stringify(data.libri[id])) data.libri[id] = state.libri[id];
    state = data; emit(false);
  }
  async function refresh() {
    const got = await pull(true);
    if (got && got.data.rev >= state.rev) { etag = got.etag; take(got.data); }
    return true;
  }
  const change = (message, fn) => {
    const job = queue.then(async () => {
      for (let n = 0; ; n++) {
        try {
          const { sha, data } = await pull(false);
          if (data.rev < state.rev && n < 7) throw { code: 'conflict' }; // copia non ancora aggiornata
          fn(data.libri); data.rev++;
          await call('/contents/libri.json', { method: 'PUT', body: JSON.stringify({ message, content: encode(JSON.stringify(data, null, 1)), sha }) });
          etag = ''; take(data); return;
        } catch (e) {
          if (e?.code !== 'conflict') throw e;
          if (n >= 7) throw { code: 'busy' };
          await wait(250 * (n + 1) + Math.random() * 500);
        }
      }
    });
    queue = job.catch(() => {});
    return job;
  };
  const id = p => p.split('/')[1];
  const db = {
    collection: () => ({ onSnapshot(next, error) {
      listeners.push({ next });
      try { const c = parse(localStorage.getItem(key)); state = { rev: 0, libri: c.libri }; next(snap(true)); } catch {} // rev 0: se su GitHub si ripristina una versione vecchia, vale quella
      let ready = false;
      const tick = () => refresh().then(() => { if (!ready) { ready = true; if (!etag) emit(false); } error(null); }, error);
      tick();
      setInterval(() => { if (!document.hidden) tick(); }, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    } }),
    doc: p => ({
      set: d => change('Aggiunto: ' + d.titolo, all => { all[id(p)] = d; }),
      update: d => change(d.commenti ? 'Recensione di un libro' : 'Modificato un libro', all => { if (!all[id(p)]) throw { code: 'gone' }; const b = all[id(p)]; all[id(p)] = { ...b, ...d, ...(d.commenti && { commenti: { ...b.commenti, ...d.commenti } }) }; }),
      delete: () => change('Eliminato un libro', all => { delete all[id(p)]; })
    })
  };

  const urls = new Map(), file = i => `/contents/copertine/${i}.jpg`;
  const assets = {
    async upload(blob) {
      const i = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      const b64 = await new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.onerror = j; f.readAsDataURL(blob); });
      for (let n = 0; ; n++) try { await call(file(i), { method: 'PUT', body: JSON.stringify({ message: 'Aggiunta una copertina', content: b64 }) }); break; }
      catch (e) { if (e?.code !== 'conflict') throw e; if (n >= 7) throw { code: 'busy' }; await wait(300 * (n + 1) + Math.random() * 500); }
      urls.set(i, Promise.resolve(URL.createObjectURL(blob)));
      return { id: i };
    },
    async delete(i) {
      const j = await (await call(file(i))).json();
      await call(file(i), { method: 'DELETE', body: JSON.stringify({ message: 'Tolta una copertina', sha: j.sha }) });
    },
    url(i) { // le foto non cambiano mai: una volta scaricate restano sul dispositivo
      if (!urls.has(i)) urls.set(i, (async () => {
        const c = await window.caches?.open('copertine').catch(() => null), k = `https://copertine.invalid/${owner}/${repo}/${i}`;
        let r = await c?.match(k);
        if (!r) { r = await call(file(i), { headers: { Accept: 'application/vnd.github.raw+json' } }); await c?.put(k, r.clone()).catch(() => {}); }
        return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'image/jpeg' }));
      })().catch(e => { urls.delete(i); throw e; }));
      return urls.get(i);
    }
  };
  return { db, assets, check: () => pull(false), forget: async () => { localStorage.removeItem(key); await window.caches?.delete('copertine').catch(() => {}); } };
};
