/* 비공개 GitHub 저장소를 거쳐 기기끼리 노래를 맞춘다. 노래 하나 = songs/ID.json 하나.
   기기마다 "마지막으로 맞춘 상태"(base)를 기억해 두고, 그와 달라진 쪽만 올리거나 받는다. */
(function () {
  'use strict';
  const LAG = 120000;       // GitHub 목록이 방금 올린 것을 늦게 보여줄 수 있어, 이 시간 안에는 "사라졌다"를 믿지 않는다
  const COPY_NOTE = '다른 기기에서 고친 버전';

  class SyncError extends Error { constructor(msg, extra) { super(msg); Object.assign(this, extra); } }

  function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const sameContent = (a, b) => ['title', 'artist', 'note', 'type', 'text', 'align'].every((k) => a[k] === b[k]) &&
    a.images.length === b.images.length && a.images.every((x, i) => x.size === b.images[i].size);

  // store: Store, kv: {load, save}, fetch, now 는 시험할 때 바꿔 끼운다
  function create({ store, kv, fetch, repo, now = Date.now, online = () => true, onChange = () => {}, onStatus = () => {} }) {
    const load = () => Object.assign({ token: '', base: {}, deleted: {}, last: 0 }, kv.load());
    const mutate = (fn) => { const c = load(); fn(c); kv.save(c); };
    let status = { state: load().token ? 'idle' : 'off', msg: '' };
    const setStatus = (state, msg = '') => { status = { state, msg }; onStatus(status); };

    async function api(path, { method = 'GET', body, raw, token = load().token } = {}) {
      let res;
      try {
        res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
          method, cache: 'no-store',
          headers: { Authorization: `Bearer ${token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch { throw new SyncError('인터넷에 연결되면 다시 맞출게요', { offline: true }); }
      if (res.ok) return raw ? res.text() : res.json();
      let detail = '';
      try { detail = (await res.json()).message || ''; } catch { /* 본문 없음 */ }
      if (method !== 'GET' && (res.status === 409 || res.status === 422)) throw new SyncError('다른 기기와 동시에 저장했어요', { stale: true });
      if (res.status === 401) throw new SyncError('접속 키가 만료됐거나 잘못됐어요. 새 키를 넣어 주세요', { auth: true });
      if (res.status === 429 || /rate limit/i.test(detail)) throw new SyncError('GitHub 사용량이 잠시 넘쳤어요. 조금 뒤에 이어서 맞출게요');
      if (res.status === 403) throw new SyncError(method === 'GET' ? '이 키로는 노래 저장소를 볼 수 없어요' : '키에 쓰기 권한이 없어요. Contents를 Read and write로 해 주세요', { auth: true });
      if (res.status === 404) throw new SyncError('노래 저장소를 찾을 수 없어요. 키를 만들 때 저장소를 골랐는지 확인해 주세요', { auth: true });
      throw new SyncError(`GitHub 응답 오류 (${res.status})`);
    }
    const file = (id) => `/contents/songs/${encodeURIComponent(encodeURIComponent(id))}.json`;

    async function list() {
      const t = await api('/git/trees/main?recursive=1');
      if (t.truncated) throw new SyncError('노래가 너무 많아 목록을 다 받지 못했어요');
      const m = new Map();
      for (const f of t.tree) {
        const r = f.type === 'blob' && /^songs\/(.+)\.json$/.exec(f.path);
        if (r) m.set(decodeURIComponent(r[1]), f.sha);
      }
      return m;
    }
    async function download(id, sha) {
      const text = await api('/git/blobs/' + sha, { raw: true });
      try {
        const s = store.unpack(JSON.parse(text));
        if (s.id !== id) throw new Error('이름이 다름');
        return s;
      } catch { return null; } // 깨진 파일 하나 때문에 나머지까지 멈추지 않는다
    }
    async function upload(song, sha) {
      const content = toBase64(JSON.stringify(await store.pack(song)));
      const r = await api(file(song.id), { method: 'PUT', body: { message: '노래 저장', content, ...(sha ? { sha } : {}) } });
      mutate((c) => { c.base[song.id] = { sha: r.content.sha, updated: song.updated, at: now() }; });
    }
    const setBase = (id, sha, updated) => mutate((c) => { c.base[id] = { sha, updated, at: 0 }; });

    // 한 바퀴. 더 할 일이 남았으면 true
    async function round(changed, allowMassDelete) {
      const remote = await list();
      const local = new Map((await store.all()).map((s) => [s.id, s]));
      const start = load();
      let again = false;

      const gone = Object.keys(start.base).filter((id) => {
        const b = start.base[id], l = local.get(id);
        return l && !remote.has(id) && l.updated === b.updated && now() - b.at > LAG;
      });
      // 저장소가 통째로 비었거나 잘못됐을 때 내 노래까지 지워지지 않게 멈춘다
      if (!allowMassDelete && gone.length > 3 && gone.length > local.size / 2) throw new SyncError(`저장소에서 노래 ${gone.length}곡이 한꺼번에 사라져서 멈췄어요`, { mass: gone.length });

      for (const id of new Set([...remote.keys(), ...local.keys(), ...Object.keys(start.base), ...Object.keys(start.deleted)])) {
        const c = load(), b = c.base[id], r = remote.get(id), l = local.get(id), del = c.deleted[id];
        if (del && l) mutate((x) => { delete x.deleted[id]; }); // 지웠다가 백업에서 되살린 노래
        else if (del) {
          if (del.done) { if (now() - del.done > LAG * 5) mutate((x) => { delete x.deleted[id]; }); if (!r || r === del.sha) continue; }
          else if (!r) { mutate((x) => { delete x.deleted[id]; delete x.base[id]; }); continue; }
          else if (r === del.sha) {
            await api(file(id), { method: 'DELETE', body: { message: '노래 삭제', sha: r } });
            mutate((x) => { x.deleted[id] = { sha: r, done: now() }; delete x.base[id]; });
            continue;
          }
          // 내가 지운 뒤 다른 기기에서 고쳤다: 고친 쪽을 살린다
          mutate((x) => { delete x.deleted[id]; delete x.base[id]; });
        }
        if (!l && !r) { mutate((x) => { delete x.base[id]; }); continue; }
        if (!l) {
          const s = await download(id, r);
          if (s && await store.putIf(s, undefined)) { setBase(id, r, s.updated); changed.add(id); }
          continue;
        }
        const dirty = !b || l.updated !== b.updated;
        if (!r) {
          if (dirty) { if (!store.isExample(l)) await upload(l); }
          else if (now() - b.at > LAG && await store.delIf(id, l.updated)) { mutate((x) => { delete x.base[id]; }); changed.add(id); }
          continue;
        }
        if (b && r === b.sha) { if (dirty) await upload(l, r); continue; }
        const s = await download(id, r);
        if (!s) continue;
        if (s.updated === l.updated && sameContent(s, l)) { setBase(id, r, s.updated); continue; }
        if (b && s.updated <= b.updated) continue; // 방금 올린 것이 아직 목록에 안 보이는 상태
        if (!dirty) {
          if (await store.putIf(s, l.updated)) { setBase(id, r, s.updated); changed.add(id); } else again = true;
          continue;
        }
        // 양쪽에서 따로 고쳤다: 나중 것을 남기고, 가사·코드가 다르면 다른 쪽도 사본으로 남긴다
        const mine = l.updated >= s.updated;
        if (!sameContent(s, l)) {
          const loser = mine ? s : l;
          await store.put(store.normalize({ ...loser, id: undefined, note: [loser.note.replace(COPY_NOTE, '').trim(), COPY_NOTE].filter(Boolean).join(' · '), created: now(), updated: now() }));
          again = true;
        }
        if (mine) await upload(l, r);
        else if (await store.putIf(s, l.updated)) setBase(id, r, s.updated);
        else again = true;
        changed.add(id);
      }
      return again;
    }

    let running = null, queued = false;
    async function run({ allowMassDelete = false } = {}) {
      if (!load().token) { setStatus('off'); return; }
      if (running) { queued = true; return running; }
      const work = async () => {
        const changed = new Set();
        setStatus('busy');
        try {
          for (let i = 0; i < 4; i++) {
            queued = false;
            let more;
            try { more = await round(changed, allowMassDelete); }
            catch (e) { if (e.stale && i < 3) more = true; else throw e; }
            if (!more && !queued) break;
          }
          if (load().token) { mutate((c) => { c.last = now(); }); setStatus('ok'); } else setStatus('off');
        } catch (e) {
          if (!load().token) setStatus('off');
          else setStatus(e.offline ? 'offline' : e.mass ? 'mass' : 'error', e.message);
        }
        if (changed.size) onChange(changed);
      };
      if (!online()) { setStatus('offline', '인터넷에 연결되면 다시 맞출게요'); return; }
      running = work().finally(() => { running = null; });
      return running;
    }

    return {
      run,
      status: () => status,
      connected: () => !!load().token,
      last: () => load().last,
      // 지우기 전에 불러야 한다. 이 기록이 있는 노래만 저장소에서도 지운다
      noteDelete: (id) => { const c = load(); if (c.token && c.base[id]) mutate((x) => { x.deleted[id] = { sha: x.base[id].sha }; }); },
      async connect(token) {
        token = token.trim();
        if (!/^github_pat_\w+$/.test(token)) throw new SyncError(/^gh[a-z]_/.test(token) ? '모든 저장소가 열리는 예전 방식 키예요. 안내대로 새로 만들어 주세요' : '접속 키는 github_pat_ 로 시작해요');
        const info = await api('', { token });
        if (!info.private) throw new SyncError('저장소가 공개 상태라 연결하지 않았어요');
        const c = load(); // 만료된 키를 바꿀 때는 맞춰 둔 기록을 이어 쓴다
        kv.save(c.token ? { ...c, token } : { token, base: {}, deleted: {}, last: 0 });
        await run();
      },
      disconnect() { kv.save({}); setStatus('off'); },
      // 저장소가 비었을 때: 이 기기의 노래를 다시 올린다
      reupload() { mutate((c) => { c.base = {}; }); return run(); },
    };
  }

  window.SyncCore = { create, sameContent, COPY_NOTE };
})();
