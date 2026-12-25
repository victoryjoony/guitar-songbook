/* 화면: 노래장(#/) · 추가/수정(#/new, #/edit/ID) · 연주(#/song/ID) */
(function () {
  'use strict';
  const E = window.Engine, S = window.Store;
  const app = document.getElementById('app');

  // ---------- 도구 ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  }
  const PATHS = {
    back: 'M15 5l-7 7 7 7', more: 'M4 7h16M4 12h16M4 17h16', edit: 'M4 20l1-4L16 5l3 3L8 19z',
    star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.500 9.700l5.900-.8z',
    minus: 'M6 12h12', plus: 'M12 6v12M6 12h12',
  };
  const icon = (n) => sv('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, sv('path', { d: PATHS[n] }));
  const solid = (d) => sv('svg', { width: 26, height: 26, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' }, sv('path', { d }));
  const iconBtn = (n, label, onclick, extra) => h('button', { class: 'icon', type: 'button', 'aria-label': label, onclick, ...extra }, icon(n));

  let toastT;
  function toast(msg) {
    const t = document.getElementById('toast');
    // 열린 창이 있으면 그 위에 보이도록 창 안으로 옮긴다
    (document.querySelector('dialog[open]') || document.body).append(t);
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 2800);
  }
  function dialog(title, ...body) {
    const d = h('dialog', { 'aria-label': title }, h('h2', {}, title), ...body);
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { if (d.contains(document.getElementById('toast'))) document.body.append(document.getElementById('toast')); d.remove(); });
    document.body.append(d);
    d.showModal();
    return d;
  }
  function ask(title, text, yes, danger) {
    return new Promise((ok) => {
      let answer = false;
      const d = dialog(title, h('p', { class: 'muted' }, text), h('div', { class: 'actions' },
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), type: 'button', onclick: () => { answer = true; d.close(); } }, yes),
        h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, '취소')));
      d.addEventListener('close', () => ok(answer));
    });
  }
  const prefs = Object.assign({ fs: 20, zoom: 100, sort: 'recent', backup: 0, charts: true }, (() => { try { return JSON.parse(localStorage.getItem('prefs')) || {}; } catch { return {}; } })());
  const savePrefs = () => { try { localStorage.setItem('prefs', JSON.stringify(prefs)); } catch { /* 저장 불가 환경 */ } };
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

  let cleanup = [];
  const onLeave = (fn) => cleanup.push(fn);
  function objectUrl(blob) { const u = URL.createObjectURL(blob); onLeave(() => URL.revokeObjectURL(u)); return u; }

  // 초성 검색: "ㅂㄹ" → "바람"
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const chosung = (s) => [...s].map((c) => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c; }).join('');
  function matches(song, q) {
    const f = (s) => s.toLowerCase().replace(/\s/g, '');
    const hay = f(song.title + ' ' + song.artist + ' ' + song.note), needle = f(q);
    return hay.includes(needle) || (/^[ㄱ-ㅎ]+$/.test(needle) && chosung(hay).includes(needle));
  }

  // ---------- 악보 그리기 ----------
  // onChord(lineIndex, chordIndex, name, element)
  function renderScore(lines, { shift = 0, flats = false, onChord, onTap, onMod, onSolo, capo = 0, key = null, keyShift = 0 } = {}) {
    let raised = 0;
    const box = h('div', { class: 'score' });
    const chordEl = (c, li, ci) => {
      const name = c.note ? c.name : E.transposeChord(c.name, shift, flats);
      const clickable = onChord && !c.note;
      return h(clickable ? 'button' : 'span', {
        class: 'ch' + (c.note ? ' note' : ''), type: clickable ? 'button' : null,
        onclick: clickable ? (e) => onChord(li, ci, name, e) : null,
      }, name);
    };
    lines.forEach((l, li) => {
      if (l.type === 'blank') return box.append(h('div', { class: 'gap' }));
      if (l.type === 'section') return box.append(h('div', { class: 'sec' }, l.text));
      if (l.type === 'mod') {
        raised += l.n;
        return box.append(h(onMod ? 'button' : 'div', { class: 'mod', type: onMod ? 'button' : null, onclick: onMod ? () => onMod(li) : null },
          h('b', {}, `여기서부터 카포 ${capo + raised}`), h('span', {}, `${l.n}칸 올리고 같은 코드로` + (key ? ` · ${E.keyName(key, keyShift + raised)} 키` : ''))));
      }
      if (l.type === 'tab') return box.append(h('pre', { class: 'tab' }, l.text));
      if (l.type === 'chords') {
        return box.append(h(onSolo ? 'button' : 'div', { class: 'ln solo' + (onSolo ? ' edit-solo' : ''), type: onSolo ? 'button' : null, onclick: onSolo ? () => onSolo(li) : null }, l.items.flatMap((t, i) => [chordEl({ name: t.v, note: !t.chord }, li, i), ' '])));
      }
      if (!l.chords.length && !onTap) return box.append(h('div', { class: 'ln' }, l.text));
      const at = new Map();
      l.chords.forEach((c, i) => { if (!at.has(c.pos)) at.set(c.pos, []); at.get(c.pos).push([c, i]); });
      const end = Math.max(l.text.length, ...l.chords.map((c) => c.pos));
      const row = h('div', { class: 'ln' + (onTap ? ' tap' : '') });
      const put = (ch, i) => unit.append(onTap ? h('span', { class: 'k', 'data-p': i }, ch) : ch);
      let word = null, unit = null;
      const newUnit = (c) => {
        if (!word) { word = h('span', { class: 'w' }); row.append(word); }
        const ly = h('span', { class: 'ly' });
        word.append(h('span', { class: 'u' }, c ? chordEl(c[0], li, c[1]) : h('span', { class: 'c0' }), ly));
        unit = ly;
      };
      for (let i = 0; i <= end; i++) {
        for (const c of at.get(i) || []) newUnit(c);
        if (i >= l.text.length) continue;
        const ch = l.text[i];
        if (ch === ' ') {
          if (at.has(i)) put('\u00a0', i);
          else row.append(' ');
          word = unit = null;
        } else {
          if (!unit) newUnit(null);
          put(ch, i);
          // 띄어쓰기 없이 길게 이어진 가사도 화면 밖으로 나가지 않게
          if (word.textContent.length > 12) word.classList.add('long');
        }
      }
      if (onTap) {
        // 줄 끝의 점: 가사가 끝난 뒤에 바뀌는 코드 자리
        row.append(' ', h('span', { class: 'w' }, h('span', { class: 'u' }, h('span', { class: 'c0' }), h('span', { class: 'ly' }, h('span', { class: 'k end', 'data-p': end + 1 }, '·')))));
        // 글자가 작아도 누르기 쉽게, 누른 곳에서 가장 가까운 글자를 고른다
        row.addEventListener('click', (e) => {
          let best = null;
          for (const k of row.querySelectorAll('.k')) {
            const r = k.getBoundingClientRect(), u = k.closest('.u').getBoundingClientRect();
            const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(u.top - e.clientY, 0, e.clientY - u.bottom);
            const d = dx + dy * 4;
            if (!best || d < best.d) best = { d, p: +k.dataset.p };
          }
          if (best) onTap(li, best.p);
        });
      }
      box.append(row);
    });
    return box;
  }

  // ---------- 코드 운지 ----------
  function diagram(v, name) {
    const pressed = v.frets.filter((f) => f > 0);
    const max = Math.max(0, ...pressed), min = pressed.length ? Math.min(...pressed) : 1;
    const base = max <= 4 ? 1 : min;
    const X = (s) => 24 + s * 20, Y = (f) => 26 + f * 26;
    const g = sv('svg', { viewBox: '0 0 144 142', role: 'img', 'aria-label': `${name}: 6번줄부터 ${v.frets.map((f) => (f < 0 ? '안 침' : f === 0 ? '개방' : f + '프렛')).join(', ')}` });
    for (let f = 0; f <= 4; f++) g.append(sv('line', { x1: X(0), x2: X(5), y1: Y(f), y2: Y(f), stroke: '#6d7f85', 'stroke-width': f === 0 && base === 1 ? 5 : 1.500 }));
    for (let s = 0; s < 6; s++) g.append(sv('line', { x1: X(s), x2: X(s), y1: Y(0), y2: Y(4), stroke: '#9fb0b4', 'stroke-width': 2.4 - s * 0.3 }));
    const text = (x, y, t, size, fill) => { const e = sv('text', { x, y, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 600, fill }); e.textContent = t; return e; };
    if (base > 1) g.append(text(9, Y(0.5) + 5, base, 14, '#eef3f3'));
    v.frets.forEach((f, s) => { if (f <= 0) g.append(text(X(s), 16, f < 0 ? '×' : '○', 14, f < 0 ? '#9fb0b4' : '#eef3f3')); });
    if (v.barre) { const y = Y(v.barre.fret - base + 0.5); g.append(sv('line', { x1: X(v.barre.from), x2: X(v.barre.to), y1: y, y2: y, stroke: '#ffc857', 'stroke-width': 17, 'stroke-linecap': 'round' })); }
    v.frets.forEach((f, s) => {
      if (f <= 0) return;
      const y = Y(f - base + 0.5);
      if (!(v.barre && f === v.barre.fret)) g.append(sv('circle', { cx: X(s), cy: y, r: 9, fill: '#ffc857' }));
      if (!(v.barre && f === v.barre.fret && s !== v.barre.from)) g.append(text(X(s), y + 4.500, v.fingers[s], 12, '#231a00'));
    });
    return h('figure', {}, g, h('figcaption', {}, v.barre && v.barre.to - v.barre.from > 1 ? `${v.barre.fret}프렛 바레` : base > 1 ? `${min}프렛부터` : '기본 자리'));
  }
  function chordSheet(name, all) {
    const box = h('div');
    const d = dialog('코드 잡는 법', box);
    const show = (n) => {
      const vs = E.voicings(n);
      box.replaceChildren(
        h('p', { style: 'font-size:32px;font-weight:700;color:var(--chord);line-height:1.2;margin-bottom:10px' }, n),
        vs.length ? h('div', { class: 'vo' }, vs.map((v) => diagram(v, n))) : h('p', { class: 'muted' }, '이 코드는 운지를 찾지 못했어요.'),
        h('p', { class: 'muted small' }, '왼쪽이 6번줄(굵은 줄)이에요. 숫자는 손가락: 1 검지, 2 중지, 3 약지, 4 새끼.'),
        h('div', { class: 'chordbar' }, all.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(c === n), onclick: () => show(c) }, c))));
      d.scrollTop = 0;
    };
    show(name);
  }

  // ---------- 노래장 ----------
  const lib = { q: '', filter: 'all' };
  const EXAMPLE = { title: '아리랑', artist: '민요', note: '예시 곡', tags: ['연습 중'], speed: 4,
    text: '[G]아리랑 [C]아리[G]랑 [Em]아라[D]리요\n[G]아리랑 [C]고개로 [G]넘어[D]간[G]다\n\n[D]나를 [G]버리고 [C]가시는 [D]님은\n[G]십리도 [C]못가서 [G]발병[D]난[G]다' };

  async function viewLibrary() {
    let songs = await S.all();
    const list = h('ul', { class: 'songs' }), chips = h('div', { class: 'chips', role: 'group', 'aria-label': '분류' }), count = h('span');
    const sortBtn = h('button', { type: 'button', onclick: () => { prefs.sort = prefs.sort === 'recent' ? 'title' : 'recent'; savePrefs(); draw(); } });
    const search = h('input', { class: 'search', type: 'search', placeholder: '제목, 가수, 초성으로 검색', 'aria-label': '노래 검색', value: lib.q, oninput: (e) => { lib.q = e.target.value; draw(); } });
    const allTags = () => [...new Set(['연습 중', '완주', ...songs.flatMap((s) => s.tags)])].filter((t) => songs.some((s) => s.tags.includes(t)));
    let tags = allTags();
    if (!['all', 'fav'].includes(lib.filter) && !tags.includes(lib.filter)) lib.filter = 'all';
    const draw = () => {
      chips.replaceChildren(...[['all', '전체'], ['fav', '즐겨찾기'], ...tags.map((t) => [t, t])].map(([id, name]) =>
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(lib.filter === id), onclick: () => { lib.filter = id; draw(); } }, name)));
      sortBtn.textContent = prefs.sort === 'recent' ? '최근 연주순' : '제목순';
      const shown = songs.filter((s) => (lib.filter === 'all' || (lib.filter === 'fav' ? s.fav : s.tags.includes(lib.filter))) && (!lib.q.trim() || matches(s, lib.q)));
      shown.sort((a, b) => (prefs.sort === 'title' ? 0 : Math.max(b.played, b.created) - Math.max(a.played, a.created)) || a.title.localeCompare(b.title, 'ko'));
      count.textContent = `${shown.length}곡`;
      if (!shown.length) {
        const q = lib.q.trim();
        list.replaceChildren(h('li', {}, h('div', { class: 'empty' }, h('p', { class: 'muted' }, q ? `‘${q}’ 노래가 아직 없어요.` : '여기에 해당하는 노래가 없어요.'),
          q && h('button', { class: 'btn', type: 'button', onclick: () => { newTitle = q; lib.q = ''; location.hash = '#/new'; } }, `‘${q}’ 추가하기`))));
        return;
      }
      list.replaceChildren(...shown.map((s) => {
        const sub = [s.artist, s.note].filter(Boolean).join(' · ');
        const star = iconBtn('star', `${s.title} 즐겨찾기`, async () => { s.fav = !s.fav; await S.patch(s.id, { fav: s.fav }, true); sync.kick(); star.setAttribute('aria-pressed', String(s.fav)); if (lib.filter === 'fav') draw(); }, { 'aria-pressed': String(s.fav) });
        star.classList.add('star');
        return h('li', {}, h('a', { class: 'song', href: '#/song/' + encodeURIComponent(s.id) }, h('b', {}, s.title),
          h('span', {}, sub, s.type === 'image' && (sub ? ' · 사진 악보' : '사진 악보'), s.tags.length > 0 && h('span', { class: 'tag' }, ' ' + s.tags.map((t) => '#' + t).join(' ')))), star);
      }));
    };
    const changed = songs.filter((s) => s.updated > prefs.backup && s.note !== '예시 곡').length;
    app.replaceChildren(h('main', { class: 'library' },
      h('header', { class: 'lib-head' }, h('h1', {}, '내 노래장'), iconBtn('more', '백업과 도움말', settingsSheet)),
      h('div', { class: 'strings', 'aria-hidden': 'true' }, [3, 2.5, 2, 1.500, 1, 1].map((n) => h('i', { style: `height:${n}px` }))),
      songs.length ? [
        search, chips,
        syncNotice(),
        !sync.connected() && changed >= 5 && h('div', { class: 'notice' }, h('span', {}, `백업하지 않은 노래가 ${changed}곡 있어요.`), h('button', { class: 'btn', type: 'button', onclick: () => exportBackup().then(route) }, '백업')),
        h('div', { class: 'lib-bar' }, h('span', {}, count, syncLabel()), sortBtn), list,
      ] : h('div', { class: 'empty' }, h('h2', {}, '첫 노래를 넣어 보세요'),
        h('p', { class: 'muted' }, '사이트에서 코드와 가사를 복사해 붙여넣거나, 캡처한 악보 사진을 넣으면 돼요. 노래는 이 기기에만 저장돼요.'),
        h('button', { class: 'btn', type: 'button', onclick: async () => { const t = Date.now(), s = S.normalize({ ...EXAMPLE, created: t, updated: t }); await S.put(s); location.hash = '#/song/' + s.id; } }, '예시 곡으로 둘러보기'),
        !sync.connected() && h('button', { class: 'btn', type: 'button', onclick: syncSheet }, '다른 기기와 자동으로 맞추기'),
        h('button', { class: 'btn', type: 'button', onclick: importBackup }, '백업 파일 가져오기')),
      h('a', { class: 'btn primary fab', href: '#/new', style: 'display:grid;place-items:center;text-decoration:none' }, '노래 추가')));
    if (songs.length) draw();
    // 다른 기기의 노래를 받았을 때. 검색 중이어도 입력을 건드리지 않고 목록만 바꾼다
    refresh = async () => {
      const had = songs.length;
      songs = await S.all();
      if (!had || !songs.length) { route(); return; }
      tags = allTags();
      draw();
    };
    onLeave(() => { refresh = null; });
  }

  // ---------- 백업 ----------
  async function exportBackup() {
    try {
      const json = await S.exportAll();
      const d = new Date(), p = (n) => String(n).padStart(2, '0');
      const name = `내노래장_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
      const file = new File([json], name, { type: 'application/json' });
      const touch = matchMedia('(pointer: coarse)').matches;
      let done = false;
      if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); done = true; }
        catch (e) { if (e.name === 'AbortError') return; } // 공유가 막힌 기기는 아래 내려받기로
      }
      if (!done) {
        const url = URL.createObjectURL(file);
        const a = h('a', { href: url, download: name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      prefs.backup = Date.now(); savePrefs();
      toast('백업 파일을 만들었어요');
    } catch (e) { toast('백업하지 못했어요: ' + e.message); }
  }
  function importBackup() {
    const inp = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const f = inp.files[0];
      inp.remove();
      if (!f) return;
      try {
        const r = await S.importAll(await f.text());
        sync.kick();
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
        await route();
        toast(`새로 ${r.added}곡, 바뀐 ${r.updated}곡을 가져왔어요` + (r.kept ? ` (${r.kept}곡은 그대로)` : ''));
      } catch (e) { toast(e.message); }
    } });
    document.body.append(inp);
    inp.click();
  }
  // ---------- 자동 동기화 ----------
  const REPO = 'victoryjoony/guitar-songbook-data';
  let refresh = null;
  const sync = window.SyncCore.create({
    store: S, repo: REPO, fetch: (...a) => window.fetch(...a), online: () => navigator.onLine !== false,
    kv: { load: () => { try { return JSON.parse(localStorage.getItem('sync')) || {}; } catch { return {}; } }, save: (c) => localStorage.setItem('sync', JSON.stringify(c)) },
    onStatus: () => { document.querySelectorAll('.sync-state').forEach((e) => { e.textContent = syncText(e.dataset.long); }); const n = document.querySelector('.sync-notice'); if (n) n.replaceWith(syncNotice()); },
    onChange: (ids) => {
      const [, page, id] = location.hash.split('/');
      if (refresh) refresh();
      else if (page === 'song' && ids.has(decodeURIComponent(id || '')) && !document.querySelector('.running') && !document.querySelector('dialog[open]')) route().then(() => toast('다른 기기에서 고친 내용을 받았어요'));
    },
  });
  // 탭을 여러 개 열어도 한 번에 하나만 맞춘다
  const syncNow = (o) => (navigator.locks ? navigator.locks.request('songbook-sync', { ifAvailable: true }, (l) => (l ? sync.run(o) : null)) : sync.run(o)).catch(() => {});
  let kickT;
  sync.kick = (ms = 2000) => { clearTimeout(kickT); if (sync.connected()) kickT = setTimeout(syncNow, ms); };
  let lastAuto = 0;
  const auto = () => { if (!document.hidden && sync.connected() && Date.now() - lastAuto > 20000) { lastAuto = Date.now(); syncNow(); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (kickT && sync.connected()) { clearTimeout(kickT); syncNow(); } } else auto(); });
  window.addEventListener('online', () => sync.kick(0));
  setInterval(auto, 60000);

  function syncText(long) {
    const s = sync.status();
    if (s.state === 'off') return '';
    if (s.state === 'busy') return '맞추는 중…';
    if (s.state === 'offline') return long ? s.msg : '오프라인';
    if (s.state === 'error' || s.state === 'mass') return long ? s.msg : '동기화 멈춤';
    return !sync.last() ? '' : long ? `마지막으로 맞춘 때: ${new Date(sync.last()).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : '동기화됨';
  }
  const syncLabel = () => (sync.connected() ? h('span', {}, ' · ', h('span', { class: 'sync-state' }, syncText())) : null);
  function syncNotice() {
    const s = sync.status(), bad = s.state === 'error' || s.state === 'mass';
    return h('div', { class: 'notice sync-notice', hidden: !bad }, bad && [h('span', {}, s.msg), h('button', { class: 'btn', type: 'button', onclick: syncSheet }, '확인')]);
  }
  function syncSheet() {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const body = h('div');
    const d = dialog('자동 동기화', body);
    const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } if (d.open) draw(); };
    const keyForm = (label, after) => {
      const inp = h('input', { type: 'password', autocomplete: 'off', placeholder: 'github_pat_…', spellcheck: 'false' });
      const btn = h('button', { class: 'btn primary', style: 'width:100%' }, label);
      return h('form', { onsubmit: (e) => { e.preventDefault(); busy(btn, async () => { await sync.connect(inp.value); inp.value = ''; if (after) after(); }); } },
        h('label', { class: 'field' }, h('span', {}, '접속 키'), inp), btn);
    };
    const guide = () => {
      const url = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: '내 노래장 ' + (matchMedia('(pointer: coarse)').matches ? '폰' : 'PC'), description: '통기타 노래장 동기화', target_name: REPO.split('/')[0], expires_in: '366', contents: 'write' });
      return h('ol', { class: 'steps' },
        h('li', {}, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub에서 키 만들기'), '를 눌러 로그인해요.'),
        h('li', {}, 'Repository access에서 ', h('b', {}, 'Only select repositories'), '를 고르고 ', h('b', {}, REPO.split('/')[1]), ' 하나만 선택해요.'),
        h('li', {}, '맨 아래 ', h('b', {}, 'Generate token'), '을 누르고, 나온 키를 복사해 여기에 붙여넣어요.'));
    };
    const draw = () => {
      const s = sync.status();
      if (!sync.connected()) {
        body.replaceChildren(h('p', { class: 'muted' }, '한 기기에서 넣거나 고친 노래가 다른 기기에도 나타나요. 기기마다 한 번씩만 연결하면 돼요.'), guide(), keyForm('연결하기', () => { toast('연결했어요'); route(); }),
          h('p', { class: 'muted small', style: 'margin-top:12px' }, '키는 이 기기에만 저장돼요. 다른 사람에게 보내거나 보여주지 마세요.'));
        return;
      }
      body.replaceChildren(...[
        h('p', { class: 'sync-state', 'data-long': '1' }, syncText(true)),
        h('div', { class: 'actions' },
          s.state === 'mass' ? [
            h('button', { class: 'btn primary', type: 'button', onclick: (e) => busy(e.target, () => sync.reupload()) }, '이 기기의 노래를 다시 올리기'),
            h('button', { class: 'btn danger', type: 'button', onclick: (e) => busy(e.target, () => sync.run({ allowMassDelete: true })) }, '이 기기에서도 지우기'),
          ] : h('button', { class: 'btn primary', type: 'button', onclick: (e) => busy(e.target, () => syncNow()) }, '지금 맞추기')),
        s.state === 'error' && h('details', { open: true, style: 'margin-top:12px' }, h('summary', { style: 'min-height:44px;cursor:pointer' }, '새 접속 키 넣기'), guide(), keyForm('키 바꾸기')),
        h('button', { class: 'btn danger', type: 'button', style: 'width:100%;margin-top:8px', onclick: async () => {
          if (!(await ask('연결을 끊을까요?', '노래는 이 기기에 그대로 남고, 더는 자동으로 맞춰지지 않아요.', '연결 끊기', true))) return;
          sync.disconnect(); d.close(); route();
        } }, '이 기기 연결 끊기'),
      ].filter(Boolean));
    };
    draw();
  }

  function settingsSheet() {
    dialog('백업과 도움말',
      h('button', { class: 'btn' + (sync.connected() ? '' : ' primary'), type: 'button', style: 'width:100%;margin-bottom:14px', onclick: syncSheet }, sync.connected() ? '자동 동기화 켜짐' : '다른 기기와 자동으로 맞추기'),
      h('p', { class: 'muted' }, sync.connected() ? '노래는 이 기기와 내 비공개 GitHub 저장소에 저장돼요. 따로 보관하고 싶을 때 백업하세요.' : '노래는 이 기기의 브라우저에만 저장돼요. 브라우저 데이터를 지우면 함께 사라지니 가끔 백업해 두세요.'),
      h('p', { class: 'small', style: 'margin-top:8px' }, prefs.backup ? `마지막 백업: ${new Date(prefs.backup).toLocaleDateString('ko-KR')}` : '아직 백업한 적이 없어요.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: exportBackup }, '백업 파일 내보내기'),
        h('button', { class: 'btn', type: 'button', onclick: importBackup }, '백업 파일 가져오기')),
      h('p', { class: 'muted small', style: 'margin-top:14px' }, '가져올 때 같은 노래가 있으면 더 최근에 고친 쪽을 남겨요. PC에서 정리한 노래를 핸드폰으로 옮길 때도 이 파일을 쓰세요.'));
  }

  // ---------- 추가 · 수정 ----------
  let newTitle = '';
  async function shrink(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error('사진을 열 수 없어요. JPG나 PNG로 넣어 주세요.'); }
    // 세로로 긴 캡처는 폭 기준으로만 줄이고, 캔버스 한계를 넘지 않게 한다
    const k = Math.min(1, 1600 / bmp.width, 12000 / bmp.height, Math.sqrt(16e6 / (bmp.width * bmp.height)));
    const c = h('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
    if (!blob) throw new Error('사진을 저장할 수 없어요');
    return blob;
  }

  async function viewEdit(id) {
    const old = id ? await S.get(id) : null;
    if (id && !old) { location.replace('#/'); return; }
    const key = id || 'new';
    const draft = await S.getDraft(key);
    const song = draft ? { ...draft.song } : old ? { ...old } : S.normalize({ title: newTitle });
    if (draft && newTitle) song.title = newTitle;
    newTitle = '';
    let dirty = !!draft, saved = false, view = song.text.trim() && !E.chordList(E.parse(song.text, song.align).lines).length ? 'add' : 'src', sel = null, timer, parsed;
    // 가사를 복사하러 다른 앱에 다녀와도 남아 있도록 작성 중 내용을 저장한다
    const flush = () => { clearTimeout(timer); if (dirty && !saved) S.putDraft({ id: key, song: { ...song } }).catch(() => {}); };
    const touch = () => { dirty = true; clearTimeout(timer); timer = setTimeout(flush, 500); };
    const hidden = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', hidden);
    onLeave(() => { document.removeEventListener('visibilitychange', hidden); flush(); });

    const input = (label, k, extra) => h('label', { class: 'field' }, h('span', {}, label), h('input', { value: song[k], maxlength: 200, autocomplete: 'off', ...extra, oninput: (e) => { song[k] = e.target.value; touch(); } }));
    const body = h('div');
    const tagInput = h('input', { value: song.tags.join(', '), autocomplete: 'off', placeholder: '쉼표로 구분', oninput: (e) => { song.tags = [...new Set(e.target.value.split(/[,#]/).map((t) => t.trim()).filter(Boolean))]; touch(); drawTags(); } });
    const tagChips = h('div', { class: 'row', style: 'margin:-4px 0 14px' });
    const drawTags = () => tagChips.replaceChildren(...['연습 중', '완주'].map((t) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(song.tags.includes(t)), onclick: () => {
      song.tags = song.tags.includes(t) ? song.tags.filter((x) => x !== t) : [...song.tags, t];
      tagInput.value = song.tags.join(', '); touch(); drawTags();
    } }, t)));
    drawTags();

    const setText = (text) => { song.text = text; touch(); };
    let capoTouched = !!song.sheetCapo;
    function absorb(text) { // 붙여넣은 글에 적힌 제목·카포를 빈칸에 채운다
      readMeta(text);
      draw();
    }
    function readMeta(text) {
      const { meta } = E.parse(text, song.align);
      if (meta.title && !song.title) song.title = meta.title;
      if (meta.artist && !song.artist) song.artist = meta.artist;
      if (meta.capo && !capoTouched) { capoTouched = true; song.sheetCapo = song.capo = meta.capo; toast(`악보에 적힌 카포 ${meta.capo}을 읽었어요`); }
    }
    async function addImages(files) {
      const imgs = [...files].filter((f) => f.type.startsWith('image/'));
      if (!imgs.length) return;
      try { for (const f of imgs) song.images = [...song.images, await shrink(f)]; } catch (e) { toast(e.message); }
      song.type = 'image'; touch(); draw();
    }

    const modView = () => ({ capo: song.capo, key: E.guessKey(E.chordList(parsed.lines)), keyShift: song.semis + song.sheetCapo });
    function drawText() {
      parsed = E.parse(song.text, song.align);
      const tabs = h('div', { class: 'seg' }, [['src', '붙여넣기'], ['add', '코드 달기'], ['pre', '미리보기']].map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(view === v), onclick: () => { view = v; sel = null; if (v !== 'src') readMeta(song.text); draw(); } }, n)));
      if (view === 'src') {
        const ta = h('textarea', { spellcheck: 'false', autocapitalize: 'off', 'aria-label': '코드와 가사', placeholder: 'G         C\n가사 위에 코드가 있는 형식이나\n\n[G]가사 사이에 [C]코드가 있는 형식', value: song.text, oninput: () => setText(ta.value), onpaste: (e) => { if (e.clipboardData && e.clipboardData.files.length) return; setTimeout(() => { setText(ta.value); absorb(ta.value); }); } });
        return [tabs, h('div', { class: 'field' }, h('div', { class: 'row', style: 'margin-bottom:8px' },
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            let t = '';
            try { t = await navigator.clipboard.readText(); } catch { ta.focus(); toast('아래 칸을 길게 눌러 붙여넣어 주세요'); return; }
            if (!t.trim()) { toast('복사한 글이 없어요'); return; }
            if (song.text.trim() && !(await ask('내용을 바꿀까요?', '지금 적힌 코드와 가사를 복사한 글로 바꿔요.', '바꾸기'))) return;
            setText(t); view = E.chordList(E.parse(t, song.align).lines).length ? 'pre' : 'add'; absorb(t);
          } }, '복사한 글 붙여넣기'), h('span', { class: 'muted small' }, '가사만 있어도 돼요. 코드는 ‘코드 달기’에서 붙이세요.')), ta)];
      }
      if (view === 'add') return [tabs, ...drawAdd()];
      const n = E.chordList(parsed.lines).length;
      const pv = h('div', { class: 'preview' }, renderScore(parsed.lines, { ...modView(), onChord: (li, ci) => { sel = [li, ci]; draw(); } }));
      if (!song.text.trim()) pv.replaceChildren(h('p', { class: 'muted' }, '아직 붙여넣은 내용이 없어요.'));
      const item = () => { const l = parsed.lines[sel[0]]; return l.type === 'lyric' ? l.chords[sel[1]] : l.items[sel[1]]; };
      const commit = (keep) => { // 손으로 고친 순간부터 [G]가사 형식으로 저장한다
        const c = keep && item();
        setText(E.serialize(parsed.lines));
        song.align = 'auto';
        const again = E.parse(song.text, 'auto');
        if (c && again.lines[sel[0]]) {
          const l = again.lines[sel[0]], arr = l.type === 'lyric' ? l.chords : l.items;
          const idx = arr.findIndex((x) => (l.type === 'lyric' ? x.pos === c.pos && x.name === c.name : x.v === c.v));
          sel = [sel[0], idx < 0 ? Math.min(sel[1], arr.length - 1) : idx];
        } else sel = null;
        draw();
      };
      const move = (d) => { const c = item(), l = parsed.lines[sel[0]]; const max = l.text.length + 8;
        c.pos = clamp(c.pos + d, 0, max);
        while (l.text[c.pos] === ' ' && c.pos > 0) c.pos += d; // 가사 사이 빈칸은 건너뛴다
        commit(true); };
      let tools = null;
      if (sel) {
        const lyric = parsed.lines[sel[0]].type === 'lyric';
        tools = h('div', { class: 'nudge', role: 'group', 'aria-label': '코드 고치기' },
          lyric && h('button', { type: 'button', onclick: () => move(-1) }, '← 왼쪽'), lyric && h('button', { type: 'button', onclick: () => move(1) }, '오른쪽 →'),
          h('button', { type: 'button', onclick: () => {
            const c = item();
            const inp = h('input', { value: c.name || c.v, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
            const go = () => { const v = inp.value.trim(); if (!E.isChord(v)) { toast('코드 이름을 확인해 주세요 (예: Am7, D/F#)'); return; } if (lyric) c.name = v; else c.v = v; d.close(); commit(true); };
            const d = dialog('코드 이름 바꾸기', h('form', { onsubmit: (e) => { e.preventDefault(); go(); } }, h('label', { class: 'field' }, h('span', {}, '코드'), inp), h('button', { class: 'btn primary', style: 'width:100%' }, '바꾸기')));
            inp.select();
          } }, '이름'),
          h('button', { type: 'button', style: 'color:var(--danger)', onclick: () => { const l = parsed.lines[sel[0]]; (l.type === 'lyric' ? l.chords : l.items).splice(sel[1], 1); if (l.items && !l.items.length) parsed.lines.splice(sel[0], 1); commit(false); } }, '삭제'));
      }
      setTimeout(() => {
        if (!sel) return;
        const row = pv.querySelector('.score') && pv.querySelector('.score').children[sel[0]];
        // 화면 순서와 배열 순서가 다를 수 있어 위치순으로 맞춘다
        const l = parsed.lines[sel[0]];
        const order = l.type === 'lyric' ? l.chords.map((c, i) => [c.pos, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[1]) : l.items.map((_, i) => i);
        const el = row && row.querySelectorAll('.ch')[order.indexOf(sel[1])];
        if (el) el.classList.add('sel');
      });
      return [tabs,
        parsed.paired > 0 && h('label', { class: 'field' }, h('span', {}, '코드 위치 맞추는 방식'),
          h('select', { onchange: (e) => { song.align = e.target.value; sel = null; touch(); draw(); } },
            [['auto', `자동 (${{ mono: '고정폭', prop: '웹 글꼴', even: '고르게' }[E.parse(song.text, 'auto').align]})`], ['mono', '고정폭 글꼴 기준'], ['prop', '일반 웹 글꼴 기준'], ['even', '가사에 고르게 나누기']].map(([v, t]) => { const o = h('option', { value: v }, t); o.selected = song.align === v; return o; }))),
        song.text.trim() && h('p', { class: 'muted small', style: 'margin-bottom:8px' }, n ? `코드 ${n}개를 찾았어요. 위치나 이름이 틀리면 코드를 눌러 고치세요.` : '코드를 찾지 못했어요. ‘코드 달기’에서 가사를 눌러 붙일 수 있어요.'),
        pv, tools];
    }
    // 가사를 눌러 코드를 다는 화면
    const add = { at: 0, step: true, erase: false, undo: [], copy: null, mod: false, after: false, solo: false, move: null };
    // PC 키보드: ← → 로 붙일 코드를 고른다. 글을 적는 칸과 열린 창에서는 원래 동작 그대로 둔다
    const onArrow = (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!d || !add.move || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return;
      if (e.target.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      add.move(d);
    };
    document.addEventListener('keydown', onArrow);
    onLeave(() => document.removeEventListener('keydown', onArrow));
    function drawAdd() {
      if (!song.text.trim()) return [h('p', { class: 'muted' }, '먼저 ‘붙여넣기’에 가사를 넣어 주세요. 코드는 없어도 돼요.')];
      if (!song.palette) song.palette = [...new Set(E.chordList(parsed.lines))].join(' ');
      const score = h('div', { class: 'preview adding' }), bar = h('div', { class: 'palette' }), warn = h('p', { class: 'small', style: 'color:var(--danger);margin-top:4px' });
      let seq = [];
      const field = h('input', { value: song.palette, placeholder: '예: G D Em C', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', oninput: () => { song.palette = field.value; add.at = 0; touch(); drawBar(); } });
      const hasChords = (l) => l.type === 'lyric' && l.chords.length > 0;
      const commit = () => {
        add.undo.push({ text: song.text, align: song.align, at: add.at });
        if (add.undo.length > 100) add.undo.shift();
        setText(E.serialize(parsed.lines));
        song.align = 'auto';
      };
      const refresh = () => { parsed = E.parse(song.text, song.align); drawScore(); drawBar(); };
      const tap = (li, p) => {
        if (add.copy != null) return;
        const l = parsed.lines[li];
        const has = l.chords.some((c) => c.pos === p && !c.note);
        if (add.erase) {
          if (!has) { toast('지울 코드를 눌러 주세요'); return; }
          E.removeAt(l, p);
          commit();
        } else {
          if (!seq.length) { toast('먼저 위 칸에 이 곡의 코드를 적어 주세요'); field.focus(); return; }
          if (add.after && p < l.text.length) E.insertAfter(l, p, { name: seq[add.at] });
          else l.chords = [...l.chords.filter((c) => c.pos !== p || c.note), { pos: p, name: seq[add.at] }];
          commit();
          if (add.step) add.at = (add.at + 1) % seq.length;
        }
        refresh();
      };
      // 키가 올라가는 줄을 고르면 그 위에 표시를 넣는다. 바로 위가 [후렴] 같은 제목이면 제목 위에
      function pickMod(li) {
        if (parsed.lines[li].type === 'mod') { modSheet(li, true); return; }
        if (li > 0 && parsed.lines[li - 1].type === 'section') li--;
        if (li > 0 && parsed.lines[li - 1].type === 'mod') { modSheet(li - 1, true); return; }
        modSheet(li, false);
      }
      function modSheet(li, exists) {
        const guess = exists ? 0 : E.guessRaise(parsed.lines, li);
        let n = exists ? parsed.lines[li].n : guess || 1, written = guess > 0;
        const box = h('div');
        const done = () => { d.close(); add.mod = add.solo = false; commit(); refresh(); };
        const pick = (opts, val, set) => h('div', { class: 'seg', style: 'background:var(--bg)' }, opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => { set(v); drawMod(); } }, t)));
        const hasAfter = !exists && E.chordList(parsed.lines.slice(li)).length > 0;
        function drawMod() {
          box.replaceChildren(...[
            h('p', { class: 'small muted', style: 'margin-bottom:6px' }, '카포를 몇 칸 올리나요?'),
            pick([[1, '1칸'], [2, '2칸'], [3, '3칸'], [4, '4칸']], n, (v) => { n = v; }),
            hasAfter && h('p', { class: 'small muted', style: 'margin-bottom:6px' }, '지금 이 뒤의 코드는 어떻게 적혀 있나요?'),
            hasAfter && pick([[false, '앞과 같은 코드'], [true, '이미 올라간 코드']], written, (v) => { written = v; }),
            hasAfter && h('p', { class: 'small muted' }, written ? `뒤의 코드를 ${n}칸 내려서 앞과 같은 코드로 바꿔 적어요.` : '코드는 그대로 두고 표시만 넣어요.'),
            h('div', { class: 'actions' },
              h('button', { class: 'btn primary', type: 'button', onclick: () => {
                if (exists) parsed.lines[li].n = n;
                else { if (hasAfter && written) { E.shiftFrom(parsed.lines, li, -n); field.value = song.palette = [...new Set(E.chordList(parsed.lines))].join(' '); } parsed.lines.splice(li, 0, { type: 'mod', n }); }
                done();
              } }, exists ? '바꾸기' : '표시 넣기'),
              exists && h('button', { class: 'btn danger', type: 'button', onclick: () => { parsed.lines.splice(li, 1); done(); } }, '표시 지우기')),
          ].filter(Boolean));
        }
        const d = dialog(exists ? '카포 올림 바꾸기' : '여기서부터 카포 올리기', box);
        drawMod();
      }
      // 가사 없이 코드만 치는 부분(전주·간주·후주)을 넣거나 고친다
      function soloSheet(li, exists) {
        const line = parsed.lines[li];
        const content = parsed.lines.map((l, i) => (l.type === 'blank' || l.type === 'section' || l.type === 'mod' ? -1 : i)).filter((i) => i >= 0);
        const first = li <= content[0], last = !first && li === content[content.length - 1];
        const items = exists ? [...line.items] : [];
        let name = exists ? '' : first ? '전주' : last ? '후주' : '간주';
        if (items.length && !items[0].chord && /:$/.test(items[0].v)) name = items.shift().v.slice(0, -1);
        let after = last;
        const names = [...new Set(['전주', '간주', '후주', name])];
        const inp = h('input', { value: items.map((t) => t.v).join(' '), placeholder: '예: G D Em C x2', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': '코드', oninput: () => { warn.textContent = ''; } });
        const warn = h('p', { class: 'small', style: 'color:var(--danger);min-height:1.5em' });
        const segs = h('div');
        const pick = (opts, val, set) => h('div', { class: 'seg', style: 'background:var(--bg);margin-bottom:10px' }, opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => { set(v); drawSegs(); } }, t)));
        const drawSegs = () => segs.replaceChildren(...[
          !exists && pick([[false, '누른 줄 앞에'], [true, '누른 줄 뒤에']], after, (v) => { after = v; }),
          pick(names.map((n) => [n, n || '이름 없이']), name, (v) => { name = v; }),
        ].filter(Boolean));
        const put = (t) => { inp.value = (inp.value.trimEnd() + ' ' + t).trim(); warn.textContent = ''; inp.scrollLeft = 1e5; };
        const close = () => { d.close(); add.solo = false; commit(); refresh(); };
        const save = () => {
          const got = [], bad = [];
          for (const t of inp.value.split(/\s+/).filter(Boolean)) {
            if (/^[x×]\d+$/i.test(t)) { got.push({ v: t.toLowerCase(), chord: false }); continue; }
            const r = E.readProgression(t);
            r.ok.forEach((c) => got.push({ v: c, chord: true }));
            bad.push(...r.bad);
          }
          if (bad.length) { warn.textContent = `알아볼 수 없는 코드: ${bad.join(', ')}`; return; }
          if (!got.some((t) => t.chord)) { warn.textContent = '코드를 하나 이상 넣어 주세요'; return; }
          const next = { type: 'chords', items: [...(name ? [{ v: name + ':', chord: false }] : []), ...got] };
          if (exists) parsed.lines[li] = next;
          else {
            let at = after ? li + 1 : li;
            if (!after && at > 0 && parsed.lines[at - 1].type === 'section') at--; // [후렴] 같은 제목은 가사 쪽에 붙여 둔다
            const blank = (l) => (l && l.type !== 'blank' ? [{ type: 'blank' }] : []);
            parsed.lines.splice(at, 0, ...blank(parsed.lines[at - 1]), next, ...blank(parsed.lines[at]));
          }
          close();
        };
        const d = dialog(exists ? '간주 고치기' : '간주 넣기', segs,
          h('div', { class: 'solo-input' }, inp, h('button', { class: 'btn', type: 'button', 'aria-label': '마지막 코드 지우기', onclick: () => { inp.value = inp.value.trimEnd().replace(/\S+$/, '').trimEnd(); warn.textContent = ''; } }, '하나 빼기')), warn,
          h('div', { class: 'chordbar', style: 'margin-top:0' }, [...new Set([...seq, ...E.chordList(parsed.lines)]), 'x2'].map((c) => h('button', { class: 'chip', type: 'button', onclick: () => put(c) }, c))),
          h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: save }, exists ? '바꾸기' : '넣기'),
            exists && h('button', { class: 'btn danger', type: 'button', onclick: () => { parsed.lines.splice(li, 1); close(); } }, '지우기')));
        drawSegs();
        d.focus();
      }
      function drawScore() {
        const box = renderScore(parsed.lines, { ...modView(), onTap: tap, onMod: (li) => modSheet(li, true), onSolo: (li) => { if (add.copy == null) soloSheet(li, true); } });
        if (add.mod || add.solo) box.addEventListener('click', (e) => {
          const li = [...box.children].findIndex((r) => r.contains(e.target));
          if (li < 0 || parsed.lines[li].type === 'blank') return;
          e.stopPropagation();
          if (add.solo) soloSheet(li, parsed.lines[li].type === 'chords'); else pickMod(li);
        }, true);
        // 빈 줄이나 [후렴] 같은 제목으로 나뉜 덩어리마다 코드 복사 단추를 단다
        const rows = [...box.children], blocks = [];
        parsed.lines.forEach((l, i) => {
          if (l.type === 'blank' || l.type === 'section' || l.type === 'mod') { blocks.open = false; return; }
          if (l.type !== 'lyric') return;
          if (!blocks.open) { blocks.push([]); blocks.open = true; }
          blocks[blocks.length - 1].push(i);
        });
        const small = (label, onclick, main) => h('button', { type: 'button', class: 'mini' + (main ? ' main' : ''), onclick }, label);
        if (typeof add.copy === 'number' && !(blocks[add.copy] || []).some((i) => hasChords(parsed.lines[i]))) add.copy = null;
        // 평소에는 단추를 끼워 넣지 않는다. 가사가 밀리면 다음 탭이 빗나간다
        if (add.copy != null) blocks.forEach((b, bi) => {
          let btn = null;
          if (add.copy === bi) return;
          if (typeof add.copy === 'number') btn = small('여기에 같은 코드 넣기', () => {
            const from = blocks[add.copy];
            b.forEach((i, n) => {
              if (n >= from.length) return;
              const s = parsed.lines[from[n]], d = parsed.lines[i];
              // 전에 끼워 둔 코드가 있으면 그 빈칸부터 되돌린다
              [...d.chords].sort((x, y) => y.pos - x.pos).forEach((c) => E.removeAt(d, c.pos));
              Object.assign(d, E.copyLine(s, d.text.trimEnd()));
            });
            commit(); refresh(); toast('같은 코드를 넣었어요');
          }, true);
          else if (b.some((i) => hasChords(parsed.lines[i]))) btn = small('이 부분을 복사', () => { add.copy = bi; drawScore(); drawBar(); }, true);
          if (btn) rows[b[0]].before(btn);
        });
        score.replaceChildren(box);
      }
      function drawBar() {
        const r = E.readProgression(song.palette);
        seq = r.ok;
        if (add.at >= seq.length) add.at = 0;
        warn.textContent = r.bad.length ? `알아볼 수 없는 코드: ${r.bad.join(', ')}` : '';
        const chips = h('div', { class: 'pal', role: 'group', 'aria-label': '붙일 코드' }, seq.map((c, i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!add.erase && i === add.at), onclick: () => { add.at = i; add.erase = false; drawBar(); } }, c)));
        const left = bar.querySelector('.pal') ? bar.querySelector('.pal').scrollLeft : 0;
        bar.replaceChildren(
          h('p', { class: 'small', role: 'status' }, add.solo ? '간주가 들어갈 곳 바로 앞이나 뒤의 줄을 누르세요' : add.mod ? '키가 올라가는 첫 줄을 누르세요' : add.copy === 'pick' ? '복사할 부분을 고르세요' : add.copy != null ? '같은 코드를 넣을 부분을 고르세요' : add.erase ? '지울 코드를 누르세요' : seq.length && add.after ? ['누른 글자 뒤, 다음 글자 앞에 ', h('b', {}, seq[add.at]), ' 코드가 끼워져요'] : seq.length ? ['코드가 바뀌는 글자를 누르면 ', h('b', {}, seq[add.at]), ' 코드가 붙어요'] : '위 칸에 이 곡의 코드를 적으세요'),
          chips,
          h('div', { class: 'tools' },
            h('button', { type: 'button', 'aria-pressed': String(add.step), onclick: () => { add.step = !add.step; drawBar(); } }, add.step ? '순서대로 ✓' : '순서대로'),
            h('button', { type: 'button', 'aria-pressed': String(add.after), onclick: () => { add.after = !add.after; add.erase = false; add.copy = null; add.mod = add.solo = false; refresh(); } }, add.after ? '글자 뒤에 ✓' : '글자 뒤에'),
            h('button', { type: 'button', 'aria-pressed': String(add.erase), onclick: () => { add.erase = !add.erase; add.after = false; add.copy = null; add.mod = add.solo = false; refresh(); } }, '지우기'),
            h('button', { type: 'button', 'aria-pressed': String(add.copy != null), onclick: () => {
              if (add.copy == null && !parsed.lines.some(hasChords)) { toast('1절에 코드를 먼저 달아 주세요'); return; }
              add.copy = add.copy == null ? 'pick' : null; add.erase = add.mod = add.solo = false; refresh();
            } }, add.copy == null ? '절 복사' : '복사 끝'),
            h('button', { type: 'button', 'aria-pressed': String(add.mod), onclick: () => { add.mod = !add.mod; add.solo = add.erase = false; add.copy = null; refresh(); } }, '카포 올림'),
            h('button', { type: 'button', 'aria-pressed': String(add.solo), onclick: () => { add.solo = !add.solo; add.mod = add.erase = false; add.copy = null; refresh(); } }, '간주 넣기'),
            h('button', { type: 'button', disabled: !add.undo.length, onclick: () => { const u = add.undo.pop(); setText(u.text); song.align = u.align; add.at = u.at; add.copy = null; add.mod = add.solo = false; refresh(); } }, '되돌리기')));
        chips.scrollLeft = left;
        const on = chips.children[add.at];
        if (on && (on.offsetLeft < chips.scrollLeft || on.offsetLeft + on.offsetWidth > chips.scrollLeft + chips.clientWidth)) chips.scrollLeft = on.offsetLeft - 12;
      }
      add.move = (d) => { if (!seq.length) return; add.at = (add.at + d + seq.length) % seq.length; add.erase = false; drawBar(); };
      drawScore(); drawBar();
      return [h('div', { class: 'field' }, h('label', {}, h('span', { class: 'small muted' }, '이 곡의 코드를 나오는 순서대로'), field), warn), score, bar];
    }
    function drawImages() {
      const pick = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { addImages(pick.files); } });
      return [h('div', { class: 'shots' }, song.images.map((b, i) => h('div', { class: 'shot' }, h('img', { src: objectUrl(b), alt: `악보 ${i + 1}쪽` }), h('div', { class: 'row' },
        h('span', { class: 'muted small', style: 'flex:1;padding-left:8px' }, `${i + 1}쪽`),
        i > 0 && h('button', { class: 'btn', type: 'button', onclick: () => { const a = [...song.images]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; song.images = a; touch(); draw(); } }, '앞으로'),
        h('button', { class: 'btn danger', type: 'button', onclick: () => { song.images = song.images.filter((_, j) => j !== i); touch(); draw(); } }, '빼기'))))),
      pick, h('button', { class: 'btn', type: 'button', style: 'width:100%', onclick: () => pick.click() }, song.images.length ? '사진 더 넣기' : '악보 사진 고르기'),
      h('p', { class: 'muted small', style: 'margin:8px 0' }, '여러 장을 넣으면 순서대로 이어서 보여요. 사진 악보는 키 변경과 카포 계산이 되지 않아요.')];
    }
    function draw() {
      const y = scrollY;
      add.move = null;
      body.replaceChildren(
        input('제목', 'title', { required: true }), input('가수', 'artist'), input('버전 메모', 'note', { placeholder: '예: 쉬운 버전, 원곡 키' }),
        h('div', { class: 'seg' }, [['text', '코드+가사'], ['image', '사진 악보']].map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(song.type === v), onclick: () => { song.type = v; touch(); draw(); } }, n))),
        ...(song.type === 'text' ? drawText() : drawImages()).filter(Boolean),
        h('div', { style: 'height:16px' }),
        song.type === 'text' ? h('label', { class: 'field' }, h('span', {}, '악보에 적힌 카포'), h('select', { onchange: (e) => { const n = +e.target.value; capoTouched = true; if (song.capo === song.sheetCapo) song.capo = n; song.sheetCapo = n; touch(); } }, Array.from({ length: 12 }, (_, i) => { const o = h('option', { value: i }, i ? `${i}프렛` : '없음'); o.selected = song.sheetCapo === i; return o; }))) : '',
        h('label', { class: 'field' }, h('span', {}, '태그'), tagInput), tagChips,
        old ? h('button', { class: 'btn danger', type: 'button', style: 'width:100%', onclick: async () => {
          if (!(await ask('노래를 삭제할까요?', `‘${old.title}’을(를) 지우면 되돌릴 수 없어요.`, '삭제', true))) return;
          saved = true; clearTimeout(timer); sync.noteDelete(id); await S.del(id); sync.kick(0); await S.delDraft(key); location.replace('#/'); toast('삭제했어요');
        } }, '노래 삭제') : '');
      scrollTo(0, y);
    }
    async function save() {
      if (song.type === 'text') readMeta(song.text);
      song.title = song.title.trim();
      if (!song.title) { toast('제목을 적어 주세요'); body.querySelector('input').focus(); return; }
      if (song.type === 'text' ? !song.text.trim() : !song.images.length) { toast(song.type === 'text' ? '코드와 가사를 넣어 주세요' : '악보 사진을 넣어 주세요'); return; }
      try {
        const cur = old && await S.get(id);
        // 고치는 사이 다른 기기의 새 내용을 받았으면 그것도 사본으로 남긴다
        if (cur && cur.updated !== song.updated && !window.SyncCore.sameContent(cur, draft ? song : old)) {
          await S.put(S.normalize({ ...cur, id: undefined, note: [cur.note, window.SyncCore.COPY_NOTE].filter(Boolean).join(' · '), created: Date.now(), updated: Date.now() }));
        }
        const rec = S.normalize({ ...song, updated: S.later(cur) });
        await S.put(rec);
        sync.kick();
        saved = true; clearTimeout(timer);
        await S.delDraft(key);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        location.replace('#/song/' + encodeURIComponent(rec.id));
        toast('저장했어요');
      } catch (e) { toast(e.name === 'QuotaExceededError' ? '저장 공간이 부족해요' : '저장하지 못했어요: ' + e.message); }
    }
    const onPaste = (e) => { const f = e.clipboardData && e.clipboardData.files; if (f && f.length) { e.preventDefault(); addImages(f); } };
    document.addEventListener('paste', onPaste);
    onLeave(() => document.removeEventListener('paste', onPaste));
    app.replaceChildren(h('main', { class: 'edit' }, h('header', { class: 'bar' },
      iconBtn('back', '취소하고 돌아가기', async () => {
        if (dirty && !(await ask('작성을 그만둘까요?', '저장하지 않은 내용은 사라져요.', '그만두기', true))) return;
        saved = true; clearTimeout(timer); await S.delDraft(key); location.replace(old ? '#/song/' + encodeURIComponent(id) : '#/');
      }), h('h1', {}, old ? '노래 수정' : '노래 추가'), h('button', { class: 'btn primary', type: 'button', onclick: save }, '저장')), body));
    draw();
    scrollTo(0, 0);
    if (draft) toast('작성하던 내용을 불러왔어요');
  }

  // ---------- 연주 ----------
  async function viewSong(id) {
    const song = await S.get(id);
    if (!song) { location.replace('#/'); return; }
    const isText = song.type === 'text';
    const parsed = isText ? E.parse(song.text, song.align) : null;
    const chords = parsed ? E.chordList(parsed.lines) : [];
    const key = E.guessKey(chords);
    const raise = parsed ? parsed.lines.reduce((a, l) => a + (l.type === 'mod' ? l.n : 0), 0) : 0;
    song.played = Date.now();
    // 이 화면에서 바꿀 수 있는 값만 저장한다. 가사는 동기화가 새로 받았을 수 있다
    const persist = () => { saveT = 0; const { semis, capo, speed, fav, invert } = song; return S.patch(id, { semis, capo, speed, fav, invert }, true).then(() => sync.kick(), () => toast('설정을 저장하지 못했어요')); };
    S.patch(id, { played: song.played }).catch(() => {});
    let saveT;
    const change = () => { clearTimeout(saveT); saveT = setTimeout(persist, 400); };
    onLeave(() => { if (saveT) { clearTimeout(saveT); persist(); } });

    const sheet = h('div', { class: 'sheet', tabindex: '0', 'aria-label': '악보' });
    const go = h('button', { class: 'go', type: 'button' });
    const out = h('output');
    const root = h('main', { class: 'play' });
    const shift = () => E.shapeShift(song.semis, song.capo, song.sheetCapo);
    const flats = () => E.keyUsesFlats(key, shift());
    const shown = () => [...new Set(chords.map((c) => E.transposeChord(c, shift(), flats())))];

    const urls = song.type === 'image' ? song.images.map(objectUrl) : [];
    // 악보 맨 위 운지표 모음. 카포나 키를 바꾸면 바뀐 코드로 다시 그린다
    function chartStrip() {
      const names = shown();
      if (!names.length) return '';
      // 스크롤 중에 누르면 다른 곳과 똑같이 멈추기만 한다
      const tap = (fn) => (e) => { if (running) return; e.stopPropagation(); fn(); };
      const toggleBtn = h('button', { class: 'charts-toggle', type: 'button', 'aria-expanded': String(prefs.charts), onclick: tap(() => { prefs.charts = !prefs.charts; savePrefs(); drawSheet(); drawBar(); }) }, prefs.charts ? '운지표 숨기기' : '운지표 보기');
      return h('section', { class: 'charts', 'aria-label': '이 곡의 운지표' }, toggleBtn,
        prefs.charts && h('div', { class: 'charts-grid' }, names.map((n) => {
          const v = E.voicings(n)[0];
          return h('button', { type: 'button', 'aria-label': `${n} 잡는 법 자세히`, onclick: tap(() => chordSheet(n, names)) }, h('b', {}, n), v && diagram(v, n).querySelector('svg'));
        })));
    }
    function drawSheet() {
      if (isText) {
        const s = renderScore(parsed.lines, { capo: song.capo, key, keyShift: song.semis + song.sheetCapo, shift: shift(), flats: flats(), onChord: (li, ci, name, e) => { if (running) return; e.stopPropagation(); chordSheet(name, shown()); } });
        s.style.setProperty('--fs', prefs.fs + 'px');
        sheet.replaceChildren(chartStrip(), s);
      } else sheet.replaceChildren(...urls.map((u, i) => h('img', { src: u, alt: `악보 ${i + 1}쪽`, class: song.invert ? 'inv' : '', style: `width:${prefs.zoom}%`, onload: drawBar })));
    }

    // 자동 스크롤: 속도 1 = 초당 1.5px (글자 20px 기준). 글자를 키우면 같은 비율로 빨라진다
    let running = false, raf = 0, last = 0, pos = 0, held = 0;
    const pxs = () => song.speed * 1.500 * (isText ? prefs.fs / 20 : prefs.zoom / 100);
    function step(t) {
      if (!running) return;
      const dt = Math.min(1, (t - last) / 1000);
      last = t;
      if (Math.abs(sheet.scrollTop - pos) > 2) pos = sheet.scrollTop; // 손으로 밀었으면 거기서부터
      if (held < t) {
        pos += pxs() * dt;
        sheet.scrollTop = pos;
        if (pos >= sheet.scrollHeight - sheet.clientHeight - 1) { toggle(false); return; }
      }
      raf = requestAnimationFrame(step);
    }
    function toggle(on = !running) {
      if (on === running) return;
      running = on;
      // 위쪽 막대가 사라지고 나타날 때 악보가 튀지 않게 그만큼 보정한다
      const before = sheet.getBoundingClientRect().top;
      const pad = parseFloat(getComputedStyle(sheet).paddingTop);
      root.classList.toggle('running', on);
      sheet.scrollTop += (sheet.getBoundingClientRect().top - before) + (parseFloat(getComputedStyle(sheet).paddingTop) - pad);
      if (on) {
        if (sheet.scrollTop >= sheet.scrollHeight - sheet.clientHeight - 1) sheet.scrollTop = 0;
        pos = sheet.scrollTop; last = performance.now(); held = 0;
        raf = requestAnimationFrame((t) => { last = t; step(t); });
      } else cancelAnimationFrame(raf);
      drawBar();
    }
    onLeave(() => { running = false; cancelAnimationFrame(raf); });
    sheet.addEventListener('click', () => toggle());
    sheet.addEventListener('touchstart', () => { held = Infinity; }, { passive: true });
    for (const ev of ['touchend', 'touchcancel']) sheet.addEventListener(ev, (e) => { if (!e.touches.length) held = performance.now() + 500; }, { passive: true });
    sheet.addEventListener('keydown', (e) => { if (e.target === sheet && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); toggle(); } });
    go.addEventListener('click', () => toggle());

    const keyBtn = isText
      ? h('button', { class: 'key-btn', type: 'button', onclick: toolSheet })
      : h('button', { class: 'key-btn', type: 'button', onclick: toolSheet }, '보기');
    function drawBar() {
      go.replaceChildren(solid(running ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z'));
      go.setAttribute('aria-label', running ? '자동 스크롤 멈춤' : '자동 스크롤 시작');
      const sec = Math.max(0, Math.round((sheet.scrollHeight - sheet.clientHeight) / pxs()));
      out.replaceChildren(`속도 ${song.speed}`, h('small', {}, `전체 ${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초`));
      if (isText) keyBtn.replaceChildren(key ? E.keyName(key, song.semis + song.sheetCapo) + ' 키' : '키', h('small', {}, raise ? `카포 ${song.capo}→${song.capo + raise}` : song.capo ? `카포 ${song.capo}` : '카포 없음'));
    }
    const speed = (d) => { song.speed = clamp(song.speed + d, 1, 30); change(); drawBar(); };

    function toolSheet() {
      toggle(false);
      const box = h('div');
      const stepper = (label, val, dn, up, sub) => h('div', { class: 'set' }, h('div', {}, label, sub && h('div', { class: 'muted small' }, sub)), h('div', { class: 'step' }, iconBtn('minus', label + ' 내리기', dn), h('b', {}, val), iconBtn('plus', label + ' 올리기', up)));
      const redraw = () => { drawSheet(); drawBar(); draw(); };
      const draw = () => {
        const kids = [];
        if (isText && chords.length) {
          const setSemis = (d) => { song.semis = (song.semis + d) % 12; change(); redraw(); };
          const setCapo = (n) => { song.capo = clamp(n, 0, 11); change(); redraw(); };
          kids.push(
            stepper('키', E.keyName(key, song.semis + song.sheetCapo), () => setSemis(-1), () => setSemis(1), song.semis ? `원래 ${E.keyName(key, song.sheetCapo)}에서 ${song.semis > 0 ? '+' : ''}${song.semis}` : '악보 그대로 (추정)'),
            stepper('카포', song.capo || '없음', () => setCapo(song.capo - 1), () => setCapo(song.capo + 1), '실제 들리는 키는 그대로, 잡는 코드만 바뀌어요'),
            h('details', {}, h('summary', { style: 'min-height:48px;display:flex;align-items:center;cursor:pointer;color:var(--chord)' }, '카포별로 잡는 코드 비교'),
              h('div', { class: 'capos' }, E.capoOptions(chords, song.semis, song.sheetCapo, key).map((o) => h('button', { type: 'button', 'aria-pressed': String(o.capo === song.capo), onclick: () => { capoOpen = true; setCapo(o.capo); } },
                h('b', {}, o.capo ? `카포 ${o.capo}` : '없음'), h('span', {}, o.shapes.slice(0, 8).join('  ')), h('small', {}, (o.hard ? `바레 코드 ${o.hard}개` : '바레 코드 없음') + (o.best ? ' · 가장 쉬워요' : '')))))),
            (song.semis || song.capo !== song.sheetCapo) ? h('button', { class: 'btn', type: 'button', style: 'width:100%;margin-bottom:12px', onclick: () => { song.semis = 0; song.capo = song.sheetCapo; change(); redraw(); } }, '악보 그대로 되돌리기') : '');
        }
        if (isText) kids.push(stepper('글자 크기', prefs.fs, () => { prefs.fs = clamp(prefs.fs - 2, 14, 40); savePrefs(); redraw(); }, () => { prefs.fs = clamp(prefs.fs + 2, 14, 40); savePrefs(); redraw(); }));
        else kids.push(
          stepper('사진 크기', prefs.zoom + '%', () => { prefs.zoom = clamp(prefs.zoom - 25, 50, 300); savePrefs(); redraw(); }, () => { prefs.zoom = clamp(prefs.zoom + 25, 50, 300); savePrefs(); redraw(); }),
          h('div', { class: 'set' }, h('div', {}, '어둡게 보기', h('div', { class: 'muted small' }, '흰 악보를 검은 바탕으로 바꿔요')), h('button', { class: 'chip', type: 'button', 'aria-pressed': String(song.invert), onclick: () => { song.invert = !song.invert; change(); redraw(); } }, song.invert ? '켜짐' : '꺼짐')));
        box.replaceChildren(...kids);
        const det = box.querySelector('details');
        if (det) { det.open = capoOpen; det.addEventListener('toggle', () => { capoOpen = det.open; }); }
      };
      let capoOpen = false;
      dialog(isText ? '키와 카포' : '보기 설정', box);
      draw();
    }

    // 연주 화면에서는 화면이 꺼지지 않게
    let lock = null, left = false;
    async function wake() {
      if (!navigator.wakeLock || document.hidden || left) return;
      try { lock = await navigator.wakeLock.request('screen'); if (left) lock.release(); } catch { /* 절전 모드 등에서는 거부될 수 있다 */ }
    }
    const vis = () => { if (document.hidden) toggle(false); else wake(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('resize', drawBar);
    onLeave(() => { left = true; document.removeEventListener('visibilitychange', vis); window.removeEventListener('resize', drawBar); if (lock) lock.release().catch(() => {}); });
    wake();

    const star = iconBtn('star', '즐겨찾기', () => { song.fav = !song.fav; star.setAttribute('aria-pressed', String(song.fav)); change(); }, { 'aria-pressed': String(song.fav) });
    star.classList.add('star');
    root.append(
      h('header', { class: 'play-top' }, iconBtn('back', '노래장으로', () => { location.hash = '#/'; }),
        h('div', {}, h('b', {}, song.title), h('span', {}, [song.artist, song.note].filter(Boolean).join(' · '))), star,
        iconBtn('edit', '노래 수정', () => { location.replace('#/edit/' + encodeURIComponent(id)); })),
      sheet,
      h('footer', { class: 'play-bottom' }, go, h('div', { class: 'speed' }, iconBtn('minus', '느리게', () => speed(-1)), out, iconBtn('plus', '빠르게', () => speed(1))), keyBtn));
    app.replaceChildren(root);
    drawSheet();
    drawBar();
  }

  // ---------- 이동 ----------
  let routing = 0;
  async function route() {
    const me = ++routing;
    cleanup.splice(0).forEach((f) => f());
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const [, page, id] = location.hash.split('/');
    try {
      if (page === 'song' && id) await viewSong(decodeURIComponent(id));
      else if (page === 'new') await viewEdit(null);
      else if (page === 'edit' && id) await viewEdit(decodeURIComponent(id));
      else await viewLibrary();
    } catch (e) {
      if (me === routing) app.replaceChildren(h('main', { class: 'library' }, h('div', { class: 'empty' }, h('h2', {}, '노래장을 열지 못했어요'), h('p', { class: 'muted' }, `브라우저의 사생활 보호 모드라면 일반 창에서 열어 주세요. (${e.message})`), h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, '다시 열기'))));
    }
  }
  window.addEventListener('hashchange', route);
  route().then(auto);

  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
