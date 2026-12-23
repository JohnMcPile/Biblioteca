// Riconoscimento: codice a barre (gratuito), dati da Open Library (gratuito), copertina letta da Claude (facoltativa, con chiave propria).
window.lettura = {
  async codice(file) {
    if ('BarcodeDetector' in window) try {
      const found = await new BarcodeDetector({ formats: ['ean_13'] }).detect(await createImageBitmap(file));
      const v = found.map(f => f.rawValue).find(v => /^97[89]\d{10}$/.test(v)); if (v) return v;
    } catch {}
    if (!window.ZXing) await new Promise((r, j) => { const s = document.createElement('script'); s.src = 'zxing.min.js'; s.onload = r; s.onerror = j; document.head.append(s); });
    const Z = window.ZXing, hints = new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13]], [Z.DecodeHintType.TRY_HARDER, true]]);
    const url = URL.createObjectURL(file), img = new Image(); img.src = url; await img.decode();
    for (const size of [1200, 800, 1800]) {
      const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = img.naturalWidth * k; c.height = img.naturalHeight * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      try {
        const v = new Z.MultiFormatReader().decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c))), hints).getText();
        if (/^97[89]\d{10}$/.test(v)) { URL.revokeObjectURL(url); return v; }
      } catch {}
    }
    URL.revokeObjectURL(url); return '';
  },
  async isbn(code) {
    const c = code.replace(/[^\dXx]/g, '').toUpperCase(), k = 'ISBN:' + c;
    let r; try { r = await fetch(`https://openlibrary.org/api/books?bibkeys=${k}&format=json&jscmd=data`); } catch { throw { code: 'offline' }; }
    if (!r.ok) throw { code: 'unavailable' };
    const b = (await r.json())[k]; if (!b) return null;
    const names = l => (l || []).map(x => x.name).filter(Boolean).join('; ');
    return { titolo: b.title + (b.subtitle ? '. ' + b.subtitle : ''), autore: names(b.authors), editore: names(b.publishers), anno: b.publish_date || '', pagine: b.number_of_pages || '', isbn: c };
  },
  // anno e dati mancanti: con la chiave Claude cerca sul web, altrimenti (o se fallisce) chiede a Open Library
  async web(info, chiave, prompt, signal) {
    if (chiave) try {
      const keys = ['anno', 'tipo', 'prima_uscita', 'edizione', 'editore', 'pagine', 'genere', 'lingua', 'fonte'], messages = [{ role: 'user', content: prompt }];
      let container;
      for (let n = 0; n < 4; n++) {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', 'x-api-key': chiave, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({
            model: window.CONFIG.modello, max_tokens: 8000, messages, container,
            tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }],
            output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: Object.fromEntries(keys.map(k => [k, { type: 'string' }])), required: keys, additionalProperties: false } } }
          })
        });
        if (!r.ok) throw 0;
        const j = await r.json();
        container = j.container?.id || container;
        if (j.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: j.content }); continue; }
        if (j.stop_reason !== 'end_turn') throw 0;
        const t = j.content.filter(b => b.type === 'text').map(b => b.text).join('');
        const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
        if (d.anno) return d;
        break;
      }
    } catch { if (signal.aborted) throw { code: 'cancelled' }; }
    const q = new URLSearchParams({ title: info.titolo.split(/[.:]/)[0], limit: 5, fields: 'key,title,author_name,first_publish_year' });
    if (info.autore) q.set('author', info.autore.split(';')[0]);
    let r; try { r = await fetch('https://openlibrary.org/search.json?' + q, { signal }); } catch { throw { code: signal.aborted ? 'cancelled' : 'offline' }; }
    if (r.status === 429) throw { code: 'rate_limited' };
    if (!r.ok) throw { code: 'unavailable' };
    const b = ((await r.json()).docs || []).filter(d => d.first_publish_year).sort((x, y) => x.first_publish_year - y.first_publish_year)[0];
    return b ? { anno: b.first_publish_year, tipo: 'archivio', fonte: /^\/works\/\w+$/.test(b.key) ? 'https://openlibrary.org' + b.key : '' } : {};
  },
  async claude(chiave, prompt, blob, signal) {
    const data = await new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.onerror = j; f.readAsDataURL(blob); });
    const keys = ['titolo', 'autore', 'anno', 'edizione', 'editore', 'isbn', 'pagine', 'genere', 'lingua'];
    let r;
    try {
      r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-api-key': chiave, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({
          model: window.CONFIG.modello, max_tokens: 4000,
          output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: Object.fromEntries(keys.map(k => [k, { type: 'string' }])), required: keys, additionalProperties: false } } },
          messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }, { type: 'text', text: prompt }] }]
        })
      });
    } catch (e) { throw { code: signal.aborted ? 'cancelled' : 'offline' }; }
    if (r.status === 401 || r.status === 403) throw { code: 'claude_key' };
    if (r.status === 429) throw { code: 'rate_limited' };
    if (!r.ok) throw { code: 'claude_error' };
    const j = await r.json();
    if (j.stop_reason !== 'end_turn') throw { code: 'claude_error' };
    return JSON.parse(j.content.filter(b => b.type === 'text').map(b => b.text).join(''));
  }
};
