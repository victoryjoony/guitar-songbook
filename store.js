/* 저장소: 곡과 악보 사진은 이 기기의 IndexedDB에만 둔다. 서버로 보내는 코드는 없다. */
(function () {
  'use strict';
  let dbp;
  function open() {
    dbp = dbp || new Promise((ok, no) => {
      const r = indexedDB.open('guitar-songbook', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('songs', { keyPath: 'id' });
        r.result.createObjectStore('drafts', { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return dbp;
  }
  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((ok, no) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = tx.onabort = () => no(tx.error || new Error('저장 실패'));
    });
  }

  const toDataUrl = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  function fromDataUrl(url) {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(url);
    if (!m) throw new Error('사진 형식이 올바르지 않아요');
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] });
  }

  const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
  const int = (v, min, max, def) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def);
  // 새 곡의 기본값이자, 가져온 파일의 값 검사
  function normalize(s = {}) {
    return {
      id: str(s.id, 60) || (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)),
      title: str(s.title), artist: str(s.artist), note: str(s.note),
      tags: Array.isArray(s.tags) ? [...new Set(s.tags.map((t) => str(t, 30).trim()).filter(Boolean))] : [],
      fav: !!s.fav,
      type: s.type === 'image' ? 'image' : 'text',
      text: str(s.text, 200000),
      palette: str(s.palette, 2000),
      align: ['mono', 'prop', 'even'].includes(s.align) ? s.align : 'auto',
      images: Array.isArray(s.images) ? s.images.filter((b) => b instanceof Blob) : [],
      invert: !!s.invert,
      sheetCapo: int(s.sheetCapo, 0, 11, 0), capo: int(s.capo, 0, 11, 0), semis: int(s.semis, -11, 11, 0),
      speed: int(s.speed, 1, 30, 6),
      created: int(s.created, 0, 1e14, Date.now()), updated: int(s.updated, 0, 1e14, Date.now()), played: int(s.played, 0, 1e14, 0),
    };
  }

  async function exportAll() {
    const songs = await Store.all();
    const out = [];
    for (const s of songs) out.push({ ...s, images: await Promise.all(s.images.map(toDataUrl)) });
    return JSON.stringify({ app: 'guitar-songbook', version: 1, exported: new Date().toISOString(), songs: out });
  }
  async function importAll(json) {
    let data;
    try { data = JSON.parse(json); } catch { throw new Error('백업 파일을 읽을 수 없어요'); }
    if (!data || data.app !== 'guitar-songbook' || !Array.isArray(data.songs)) throw new Error('이 앱의 백업 파일이 아니에요');
    // 전부 확인한 뒤에 한 번에 저장한다. 중간에 실패하면 아무것도 바뀌지 않는다
    const incoming = data.songs.map((s) => normalize({ ...s, images: (Array.isArray(s.images) ? s.images : []).map(fromDataUrl) }));
    const have = new Map((await Store.all()).map((s) => [s.id, s]));
    const res = { added: 0, updated: 0, kept: 0 };
    const put = [];
    for (const s of incoming) {
      const old = have.get(s.id);
      if (!old) res.added++;
      else if (s.updated > old.updated) res.updated++;
      else { res.kept++; continue; }
      put.push(s);
    }
    await run('songs', 'readwrite', (st) => { put.forEach((s) => st.put(s)); });
    return res;
  }

  const Store = window.Store = {
    all: () => run('songs', 'readonly', (s) => s.getAll()),
    get: (id) => run('songs', 'readonly', (s) => s.get(id)),
    put: (song) => run('songs', 'readwrite', (s) => s.put(song)),
    del: (id) => run('songs', 'readwrite', (s) => s.delete(id)),
    getDraft: (id) => run('drafts', 'readonly', (s) => s.get(id)),
    putDraft: (d) => run('drafts', 'readwrite', (s) => s.put(d)),
    delDraft: (id) => run('drafts', 'readwrite', (s) => s.delete(id)),
    normalize, exportAll, importAll,
  };
})();
