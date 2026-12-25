/* 코드 인식 · 조옮김 · 카포 · 운지 계산. 화면(DOM)과 무관한 순수 함수만 둔다. */
(function (root) {
  'use strict';

  // ---------- 코드 이름 ----------
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MINOR_KEYS = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
  const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

  const QUAL = '(?:maj|Maj|MAJ|min|Min|dim|aug|sus|add|alt|omit\\d|no\\d|m|M|Δ|°|ø|o(?=7)|\\+|-|[#b]?\\d{1,2}|\\/(?=\\d))';
  const CHORD_RE = new RegExp(`^([A-G][#b]?)(${QUAL}*(?:\\((?:${QUAL}|,)+\\))?${QUAL}*)(?:\\/([A-G][#b]?))?$`);

  const mod = (n) => ((n % 12) + 12) % 12;
  const notePc = (n) => mod(PC[n[0]] + (n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0));

  function parseChord(name) {
    const m = CHORD_RE.exec(name);
    return m ? { root: m[1], quality: m[2] || '', bass: m[3] || null } : null;
  }
  const isChord = (s) => CHORD_RE.test(s);

  function transposeChord(name, semis, flats) {
    if (!mod(semis)) return name;
    const c = parseChord(name);
    if (!c) return name;
    const names = flats ? FLAT : SHARP;
    const t = (n) => names[mod(notePc(n) + semis)];
    return t(c.root) + c.quality + (c.bass ? '/' + t(c.bass) : '');
  }

  // 구성음(루트 기준 반음 간격)
  function intervals(quality) {
    let q = quality.replace(/[(),]/g, '').replace(/Maj|MAJ|Δ/g, 'maj').replace(/Min|min/g, 'm')
      .replace(/ø7?/g, 'm7b5').replace(/°|o(?=7)/g, 'dim').replace(/M/g, 'maj').replace(/^-/, 'm');
    q = q.replace(/-(\d)/g, 'b$1').replace(/\+(\d)/g, '#$1');
    const has = (re) => re.test(q);
    const isMaj = has(/maj/);
    const isMin = has(/^m(?!aj)/);
    const dim = has(/dim/);
    let third = isMin || dim ? 3 : 4;
    let fifth = dim ? 6 : has(/aug|\+$|\+(?!\d)/) ? 8 : 7;
    const set = new Set([0]);
    if (has(/^5$/)) return [0, 7];
    if (has(/sus2/)) third = 2;
    else if (has(/sus/)) third = 5;
    if (has(/b5/)) fifth = 6;
    if (has(/#5/)) fifth = 8;
    set.add(third);
    set.add(fifth);
    const rest = q.replace(/sus[24]?/g, ' ').replace(/(?:omit|no)\d/g, ' ').replace(/[#b]\d+/g, ' ');
    const adds = (rest.match(/add\d+/g) || []).map((s) => +s.slice(3));
    const nums = (rest.replace(/add\d+/g, ' ').match(/\d+/g) || []).join(' ').split(' ').filter(Boolean).map(Number);
    const TONE = { 2: 2, 4: 5, 6: 9, 9: 2, 11: 5, 13: 9 };
    const top = nums.filter((n) => [7, 9, 11, 13].includes(n));
    const sixNine = nums.includes(6) || nums.includes(69);
    if (sixNine) set.add(9);
    if (nums.includes(69)) set.add(2);
    if (top.length) {
      if (!sixNine) set.add(isMaj ? 11 : dim ? 9 : 10);
      top.forEach((n) => { if (n > 7) set.add(TONE[n]); });
      if (top.includes(13) || top.includes(11)) set.add(2);
    }
    adds.forEach((n) => set.add(TONE[n] ?? 0));
    nums.filter((n) => n === 2 || n === 4).forEach((n) => set.add(TONE[n]));
    if (has(/b9/)) set.add(1);
    if (has(/#9/)) set.add(3);
    if (has(/#11/)) set.add(6);
    if (has(/b13/)) set.add(8);
    if (has(/(?:omit|no)3/)) set.delete(third);
    if (has(/(?:omit|no)5/)) set.delete(fifth);
    return [...set].sort((a, b) => a - b);
  }

  // ---------- 악보 텍스트 읽기 ----------
  const SECTION_WORD = '(?:\\d+\\s*절|intro|verse|pre-?\\s?chorus|chorus|bridge|outro|interlude|solo|hook|ending|refrain|coda|인트로|벌스|프리코러스|코러스|브릿지|브리지|아웃트로|엔딩|전주|간주|후주|후렴구?|싸비)';
  const SECTION_RE = new RegExp(`^\\s*[\\[(<【]?\\s*(${SECTION_WORD}(?:\\s*[\\d.\\-~A-D]*))\\s*[\\])>】]?\\s*:?\\s*$`, 'i');
  const LABEL_RE = new RegExp(`^(?:\\[[^\\]]+\\]|\\([^)]*\\)|<[^>]+>|\\S+:|${SECTION_WORD}\\d*)$`, 'i');
  const COUNT_RE = /^(?:[x×*]\s?\d+|\d+[x×회번]|%|N\.?C\.?|반복)$/i;
  const TAB_RE = /^\s*(?:[eEBGDA]\s*[|:]|\|)[^가-힣]*-{2,}/;
  const WIDE_RE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/;

  // 곡 중간에 카포를 올리는 자리: {key: +1}, [카포 +1], 키 +2
  const MOD_RE = /^\s*(?:\{\s*key\s*:\s*\+(\d)\s*\}|[\[(]?\s*(?:카포|capo|키|key)\s*\+\s*(\d)\s*[\])]?)\s*$/i;

  function clean(text) {
    return String(text || '').normalize('NFC').replace(/\r\n?/g, '\n')
      .replace(/♯|＃/g, '#').replace(/♭/g, 'b').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '')
      .replace(/\u3000/g, '  ').replace(/\t/g, '    ')
      .replace(/\[ch\](.*?)\[\/ch\]/g, '$1').replace(/\[\/?tab\]/g, '');
  }

  // 한 줄이 "코드만 있는 줄"이면 토큰 목록을, 아니면 null
  function chordTokens(line) {
    const out = [];
    let chords = 0;
    const re = /\[[^\]]+\]|\((?=[^A-G])[^)]*\)|[^\s|,→~:]+:?/g;
    let m;
    while ((m = re.exec(line))) {
      const parts = /^[A-G]/.test(m[0]) ? m[0].split(/-(?=[A-G])/) : [m[0]];
      let at = m.index;
      for (const raw of parts) {
        const inner = raw.replace(/^\((.*)\)$/, '$1');
        if (isChord(inner)) { out.push({ at, v: inner, chord: true }); chords++; }
        else if (COUNT_RE.test(inner)) out.push({ at, v: raw });
        else if (LABEL_RE.test(raw)) out.push({ at, v: raw, label: true });
        else if (!/^[-./*]+$/.test(raw)) return null;
        at += raw.length + 1;
      }
    }
    return chords ? out : null;
  }

  // 글자 폭: mono = 한글 2칸 고정폭, prop = 일반 웹 글꼴
  function charWidth(ch, mode) {
    const wide = WIDE_RE.test(ch);
    if (mode !== 'prop') return wide ? 2 : 1;
    if (wide) return 0.95;
    if (ch === ' ') return 0.28;
    if (/[A-Z#]/.test(ch)) return 0.65;
    if (/[.,'!|ilI()]/.test(ch)) return 0.28;
    return 0.53;
  }
  const widthOf = (s, mode) => { let w = 0; for (const ch of s) w += charWidth(ch, mode); return w; };

  function snap(text, pos) {
    let p = pos;
    if (text[p] === ' ') { while (text[p] === ' ') p++; if (p >= text.length) p = pos; }
    return p;
  }

  function place(line, tokens, lyric, mode) {
    if (mode === 'even') {
      const starts = [];
      for (let i = 0; i < lyric.length; i++) if (lyric[i] !== ' ' && (i === 0 || lyric[i - 1] === ' ')) starts.push(i);
      const n = tokens.length;
      return tokens.map((t, i) => {
        // 단어 수가 충분하면 단어 첫 글자에, 모자라면 글자 단위로 고르게
        const pos = n <= starts.length ? starts[Math.floor((i * starts.length) / n)] : snap(lyric, Math.floor((i * lyric.length) / n));
        return { pos, name: t.v, note: !t.chord };
      });
    }
    return tokens.map((t) => {
      const col = widthOf(line.slice(0, t.at), mode);
      let w = 0, pos = 0;
      while (pos < lyric.length) {
        const cw = charWidth(lyric[pos], mode);
        if (mode === 'prop' ? col < w + cw / 2 : col < w + cw) break;
        w += cw; pos++;
      }
      return { pos: snap(lyric, pos), name: t.v, note: !t.chord };
    });
  }

  function guessAlign(pairs) {
    let n = 0, overflow = 0, collapsed = 0;
    for (const { line, tokens, lyric } of pairs) {
      if (tokens.length < 2) continue;
      n++;
      const last = widthOf(line.slice(0, tokens[tokens.length - 1].at), 'mono');
      const lw = widthOf(lyric.trimEnd(), 'mono');
      if (last > lw * 1.25) overflow++;
      if (!/\S {2,}\S/.test(line) && !/^ {2,}/.test(line) && lw > line.trimEnd().length * 1.5) collapsed++;
    }
    if (!n) return 'mono';
    if (collapsed / n >= 0.7) return 'even';
    if (overflow / n >= 0.35) return 'prop';
    return 'mono';
  }

  const INLINE_RE = /\[(\*?)([^\[\]]+)\]|\(([A-G][^()\s]*(?:\([^()]*\))?)\)/g;
  function parseInline(line) {
    let text = '', last = 0, m, found = false;
    const chords = [];
    INLINE_RE.lastIndex = 0;
    while ((m = INLINE_RE.exec(line))) {
      const note = m[1] === '*';
      const name = (m[2] || m[3]).trim();
      if (!note && !isChord(name)) continue;
      found = true;
      text += line.slice(last, m.index);
      chords.push({ pos: text.length, name, note });
      last = m.index + m[0].length;
    }
    return found ? { text: text + line.slice(last), chords } : null;
  }

  function parse(raw, align) {
    let src = clean(raw).split('\n').map((l) => l.trimEnd());
    // 웹에서 복사하며 줄마다 빈 줄이 끼어든 경우 되돌린다
    const filled = src.filter(Boolean).length;
    let singles = 0;
    for (let i = 1; i < src.length - 1; i++) if (!src[i] && src[i - 1] && src[i + 1]) singles++;
    if (filled > 3 && singles >= (filled - 1) * 0.8) src = src.filter((l, i) => l || !(src[i - 1] && src[i + 1]));

    const meta = {};
    const lines = [];
    const pairs = [];
    for (let i = 0; i < src.length; i++) {
      const line = src[i];
      if (!line.trim()) { if (lines.length && lines[lines.length - 1].type !== 'blank') lines.push({ type: 'blank' }); continue; }
      const mod_ = MOD_RE.exec(line);
      if (mod_ && +(mod_[1] || mod_[2])) { lines.push({ type: 'mod', n: +(mod_[1] || mod_[2]) }); continue; }
      const dir = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(line);
      if (dir) {
        const k = dir[1].toLowerCase(), v = dir[2] || '';
        if (k === 'title' || k === 't') meta.title = v;
        else if (k === 'artist' || k === 'subtitle' || k === 'st') meta.artist = v;
        else if (k === 'capo') meta.capo = parseInt(v, 10) || 0;
        else if (/^(comment|c|ci)$/.test(k) && v) lines.push({ type: 'section', text: v });
        else if (/^(soc|start_of_chorus)$/.test(k)) lines.push({ type: 'section', text: v || '후렴' });
        continue;
      }
      const cap = /(?:capo|카포)\s*[:=]?\s*(?:on\s*)?(\d{1,2})/i.exec(line);
      if (cap && +cap[1] <= 11 && meta.capo == null) meta.capo = +cap[1];
      if (TAB_RE.test(line)) { lines.push({ type: 'tab', text: line }); continue; }
      const sec = SECTION_RE.exec(line);
      if (sec) { lines.push({ type: 'section', text: sec[1].trim() }); continue; }
      const inline = /\[/.test(line) || !chordTokens(line) ? parseInline(line) : null;
      if (inline) {
        if (inline.text.trim()) lines.push({ type: 'lyric', text: inline.text, chords: inline.chords });
        else lines.push({ type: 'chords', items: inline.chords.map((c) => ({ v: c.name, chord: !c.note })) });
        continue;
      }
      const tokens = chordTokens(line);
      if (tokens) {
        const next = src[i + 1];
        const pairable = next && next.trim() && !tokens.some((t) => t.label) && !chordTokens(next) &&
          !SECTION_RE.test(next) && !MOD_RE.test(next) && !TAB_RE.test(next) && !parseInline(next) && !/^\s*\{/.test(next);
        if (pairable) {
          const item = { type: 'lyric', text: next, chords: [] };
          pairs.push({ line, tokens, lyric: next, item });
          lines.push(item);
          i++;
        } else lines.push({ type: 'chords', items: tokens.map((t) => ({ v: t.v, chord: !!t.chord })) });
        continue;
      }
      lines.push({ type: 'lyric', text: line, chords: [] });
    }
    const mode = align && align !== 'auto' ? align : guessAlign(pairs);
    for (const p of pairs) p.item.chords = place(p.line, p.tokens, p.lyric, mode);
    // 가사 앞 공백 정리
    for (const l of lines) {
      if (l.type !== 'lyric') continue;
      const lead = Math.min(l.text.length - l.text.trimStart().length, ...l.chords.map((c) => c.pos));
      if (lead > 0) { l.text = l.text.slice(lead); l.chords.forEach((c) => { c.pos -= lead; }); }
    }
    while (lines.length && lines[lines.length - 1].type === 'blank') lines.pop();
    return { lines, meta, align: mode, paired: pairs.length };
  }

  // 코드 위치를 손으로 고친 뒤 저장하는 형식: [Am]가사
  function serialize(lines) {
    return lines.map((l) => {
      if (l.type === 'blank') return '';
      if (l.type === 'section') return SECTION_RE.test(`[${l.text}]`) ? `[${l.text}]` : `{c: ${l.text}}`;
      if (l.type === 'mod') return `{key: +${l.n}}`;
      if (l.type === 'tab') return l.text;
      if (l.type === 'chords') return l.items.map((t) => (t.chord ? `[${t.v}]` : `[*${t.v.replace(/[\[\]]/g, '')}]`)).join(' ');
      let out = '', at = 0;
      const text = l.text;
      for (const c of [...l.chords].sort((a, b) => a.pos - b.pos)) {
        out += text.slice(at, c.pos).padEnd(Math.max(0, c.pos - at), ' ');
        out += c.note ? `[*${c.name}]` : `[${c.name}]`;
        at = Math.max(at, c.pos);
      }
      return out + text.slice(at);
    }).join('\n');
  }

  // 한 줄의 코드를 다른 가사 줄로 옮긴다. 단어 수가 같으면 같은 단어의 같은 글자에, 아니면 비율로
  function copyChords(chords, from, to) {
    const words = (t) => [...t.matchAll(/\S+/g)].map((m) => ({ at: m.index, len: m[0].length }));
    const a = words(from), b = words(to);
    let prev = -1;
    return [...chords].sort((x, y) => x.pos - y.pos).map((c) => {
      let pos;
      const end = from.trimEnd().length;
      if (c.pos >= end) pos = to.length + Math.max(1, c.pos - end);
      else {
        const w = a.findIndex((x) => c.pos < x.at + x.len);
        if (a.length === b.length) pos = b[w].at + Math.min(Math.max(0, c.pos - a[w].at), b[w].len - 1);
        else {
          const t = (c.pos / end) * to.length;
          pos = snap(to, Math.round(t));
          // 단어 첫 글자에 있던 코드는 가장 가까운 단어 첫 글자로
          const starts = b.map((x) => x.at).filter((x) => x > prev);
          if (c.pos === a[w].at && starts.length) pos = starts.reduce((m, x) => (Math.abs(x - t) < Math.abs(m - t) ? x : m));
        }
      }
      if (pos <= prev) pos = prev + 1;
      prev = pos;
      return { ...c, pos };
    });
  }
  // p번째 글자 뒤, 다음 글자 앞에 코드를 끼운다. 여러 번 부르면 차례로 늘어난다.
  // 코드가 앉을 빈칸을 하나 만들어 그 자리에 둔다: 마 내 → 마 [A] [B] 내
  function insertAfter(line, p, chord) {
    let e = p + 1;
    while (line.text[e] === ' ') e++;
    const inGap = line.chords.filter((c) => c.pos > p && (e >= line.text.length || c.pos < e)).map((c) => c.pos);
    const at = (inGap.length ? Math.max(...inGap) : line.text[p + 1] === ' ' ? p + 1 : p) + 1;
    line.chords.forEach((c) => { if (c.pos >= at) c.pos++; });
    line.text = line.text.padEnd(at, ' ');
    line.text = line.text.slice(0, at) + ' ' + line.text.slice(at);
    line.chords.push({ ...chord, pos: at });
  }
  // p 자리의 코드를 지운다. 코드 때문에 생긴 빈칸도 함께 없앤다
  function removeAt(line, p) {
    line.chords = line.chords.filter((c) => c.pos !== p || c.note);
    if (line.text[p] === ' ' && line.text[p - 1] === ' ' && !line.chords.some((c) => c.pos === p)) {
      line.text = line.text.slice(0, p) + line.text.slice(p + 1);
      line.chords.forEach((c) => { if (c.pos > p) c.pos--; });
    }
  }
  // 한 줄의 코드를 다른 가사로 복사. 글자 사이의 코드는 짝이 되는 단어 뒤에 끼운다
  function copyLine(src, text) {
    const end = src.text.trimEnd().length;
    const isGap = (c) => c.pos < end && src.text[c.pos] === ' ' && src.text.slice(0, c.pos).trim();
    // 위치 비율은 끼운 코드와 그 빈칸을 뺀 원래 가사로 잰다
    const base = { text: src.text, chords: src.chords.map((c) => ({ ...c })) };
    src.chords.filter(isGap).sort((x, y) => y.pos - x.pos).forEach((c) => removeAt(base, c.pos));
    const out = { text, chords: copyChords(base.chords, base.text, text) };
    const a = [...src.text.matchAll(/\S+/g)].map((m) => m.index + m[0].length), b = [...text.matchAll(/\S+/g)];
    // 뒤에서부터 넣어야 앞쪽 단어의 위치가 밀리지 않는다
    const groups = new Map();
    src.chords.filter(isGap).sort((x, y) => x.pos - y.pos).forEach((c) => {
      const w = a.filter((x) => x <= c.pos).length - 1;
      const k = a.length === b.length ? w : Math.min(b.length - 1, Math.max(0, Math.round(((w + 1) / a.length) * b.length) - 1));
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    });
    [...groups.keys()].sort((x, y) => y - x).forEach((k) => {
      if (b[k]) groups.get(k).forEach((c) => insertAfter(out, b[k].index + b[k][0].length - 1, c));
    });
    return out;
  }
  // "g d em c" 처럼 적은 코드 진행 읽기
  function readProgression(text) {
    const ok = [], bad = [];
    for (const raw of clean(text).split(/[\s,|→]+|-(?=[A-Ga-g])/).filter(Boolean)) {
      const t = raw[0].toUpperCase() + raw.slice(1).replace(/\/([a-g])/, (m, n) => '/' + n.toUpperCase());
      (isChord(t) ? ok : bad).push(isChord(t) ? t : raw);
    }
    return { ok, bad };
  }

  function chordList(lines) {
    const all = [];
    for (const l of lines) {
      if (l.type === 'lyric') [...l.chords].sort((a, b) => a.pos - b.pos).forEach((c) => { if (!c.note) all.push(c.name); });
      if (l.type === 'chords') l.items.forEach((t) => { if (t.chord) all.push(t.v); });
    }
    return all;
  }

  // ---------- 키 추정 ----------
  function guessKey(chords) {
    if (!chords.length) return null;
    const parsed = chords.map((n) => {
      const c = parseChord(n);
      const iv = intervals(c.quality);
      return { pc: notePc(c.root), kind: iv.includes(3) && !iv.includes(4) ? (iv.includes(6) && !iv.includes(7) ? 'd' : 'm') : 'M' };
    });
    const MAJ = { '0M': 3, '2m': 2, '4m': 2, '5M': 2.5, '7M': 2.5, '9m': 2, '11d': 2, '2M': 0.5, '4M': 0.5, '10M': 0.5, '5m': 0.5 };
    const MIN = { '0m': 3, '2d': 2, '3M': 2, '5m': 2.5, '7m': 2, '7M': 2.5, '8M': 2, '10M': 2, '5M': 0.5 };
    let best = null;
    for (let k = 0; k < 12; k++) for (const minor of [false, true]) {
      const table = minor ? MIN : MAJ;
      let s = 0;
      for (const c of parsed) s += table[mod(c.pc - k) + c.kind] ?? -1.5;
      s /= parsed.length;
      const tonic = (c) => c.pc === k && c.kind === (minor ? 'm' : 'M');
      if (tonic(parsed[0])) s += 0.45;
      if (tonic(parsed[parsed.length - 1])) s += 0.6;
      if (!best || s > best.s) best = { s, pc: k, minor };
    }
    return { pc: best.pc, minor: best.minor };
  }
  // i번째 줄부터 키가 올라간 코드로 적혀 있는지 추정. 0이면 앞과 같은 코드
  function guessRaise(lines, i) {
    const a = guessKey(chordList(lines.slice(0, i))), b = guessKey(chordList(lines.slice(i)));
    if (!a || !b || a.minor !== b.minor) return 0;
    const d = mod(b.pc - a.pc);
    return d <= 3 ? d : 0;
  }
  // i번째 줄부터 다음 올림 표시 전까지의 코드를 옮겨 적는다
  function shiftFrom(lines, i, semis) {
    const flats = keyUsesFlats(guessKey(chordList(lines.slice(0, i))));
    for (let k = i; k < lines.length && lines[k].type !== 'mod'; k++) {
      const l = lines[k];
      if (l.type === 'lyric') l.chords.forEach((c) => { if (!c.note) c.name = transposeChord(c.name, semis, flats); });
      if (l.type === 'chords') l.items.forEach((t) => { if (t.chord) t.v = transposeChord(t.v, semis, flats); });
    }
  }
  const keyName = (key, semis = 0) => (key ? (key.minor ? MINOR_KEYS : MAJOR_KEYS)[mod(key.pc + semis)] : '');
  const keyUsesFlats = (key, semis = 0) => FLAT_KEYS.has(keyName(key, semis));

  // ---------- 운지 ----------
  const TUNING = [4, 9, 2, 7, 11, 4]; // 6번줄 → 1번줄
  const OPEN = {
    C: 'x32010', C7: 'x32310', Cmaj7: 'x32000', Cadd9: 'x32030', C6: 'x32210', 'C/G': '332010', 'C/E': '032010', 'C/B': 'x22010',
    D: 'xx0232', Dm: 'xx0231', D7: 'xx0212', Dm7: 'xx0211', Dmaj7: 'xx0222', Dsus4: 'xx0233', Dsus2: 'xx0230', D6: 'xx0202', D7sus4: 'xx0213', 'D/F#': '2x0232', 'D/A': 'x00232', 'Dm/A': 'x00231', 'Dm/F': 'xx3231',
    E: '022100', Em: '022000', E7: '020100', Em7: '022030', Emaj7: '021100', Esus4: '022200', E7sus4: '020200', Em9: '022032', 'E/G#': '4x2400', E5: '022xxx', A5: 'x022xx', D5: 'xx023x',
    F: '133211', Fm: '133111', Fmaj7: 'xx3210', F7: '131211', 'F/A': 'x03211', 'F/C': 'x33211', Fadd9: 'xx3213',
    G: '320003', G7: '320001', Gmaj7: '320002', G6: '320000', Gsus4: '330013', 'G/B': 'x20033', 'G/F#': '200033', 'G/D': 'xx0003',
    A: 'x02220', Am: 'x02210', A7: 'x02020', Am7: 'x02010', Amaj7: 'x02120', Asus4: 'x02230', Asus2: 'x02200', A7sus4: 'x02030', A6: 'x02222', 'A/C#': 'x42220', 'A/E': '002220', 'Am/G': '3x2210', 'Am/E': '002210', 'Am/C': 'x32210',
    B7: 'x21202', Bm7: 'x24232', Bm: 'x24432', B: 'x24442', 'B7/D#': 'xx1202',
    'F#m7b5': '2x221x', 'Bm7b5': 'x2323x',
  };
  const E_FORM = { M: '022100', m: '022000', 7: '020100', m7: '020000', maj7: '021100', sus4: '022200', '7sus4': '020200', 5: '022xxx' };
  const A_FORM = { M: 'x02220', m: 'x02210', 7: 'x02020', m7: 'x02010', maj7: 'x02120', sus4: 'x02230', sus2: 'x02200', '7sus4': 'x02030', 6: 'x02222', m7b5: 'x0101x', 5: 'x022xx' };
  // 루트가 각각 5번줄 2프렛(B), 4번줄 1프렛(Eb)인 모양
  const B_FORM = { 9: 'x2122x', m9: 'x2022x', maj9: 'x2132x', '7#9': 'x2123x', dim7: 'x2313x' };
  const D_FORM = { dim7: 'xx1212' };
  const sig = (iv) => iv.join(',');
  const FORM_BY_SIG = {};
  for (const q of new Set([...Object.keys(E_FORM), ...Object.keys(A_FORM), ...Object.keys(B_FORM)])) FORM_BY_SIG[sig(intervals(q === 'M' ? '' : q))] = q;
  const toFrets = (s) => [...s].map((c) => (c === 'x' ? -1 : +c));

  // 손가락 번호와 바레 계산. 네 손가락으로 불가능하면 null
  function fingering(frets) {
    const pressed = frets.map((f, s) => ({ f, s })).filter((p) => p.f > 0);
    const fingers = frets.map(() => 0);
    if (!pressed.length) return { fingers, barre: null };
    const min = Math.min(...pressed.map((p) => p.f));
    const low = pressed.filter((p) => p.f === min);
    const first = low[0].s, last = low[low.length - 1].s;
    const inner = frets.slice(first, last + 1);
    const canBarre = low.length > 1 && inner.every((f) => f >= min);
    const smallBarre = canBarre && low.length === 2 && first === 4 && pressed.length > 2;
    let barre = null;
    let rest = pressed;
    if (canBarre && (pressed.length > 4 || smallBarre)) {
      barre = { fret: min, from: first, to: last };
      low.forEach((p) => { fingers[p.s] = 1; });
      rest = pressed.filter((p) => p.f !== min);
    }
    const need = rest.length;
    if (need > (barre ? 3 : 4)) return null;
    rest.sort((a, b) => a.f - b.f || a.s - b.s);
    let cur = barre ? 1 : 0;
    rest.forEach((p, i) => {
      const cap = 4 - (need - 1 - i);
      cur = Math.min(cap, Math.max(cur + 1, p.f - min + 1));
      fingers[p.s] = cur;
    });
    return { fingers, barre };
  }

  function search(rootPc, iv, bassPc) {
    const tones = new Set(iv.map((i) => mod(rootPc + i)));
    const required = new Set(iv.filter((i) => iv.length <= 3 || (i !== 7 && !(iv.length > 5 && i === 2))).map((i) => mod(rootPc + i)));
    if (iv.length > 4 && bassPc !== rootPc) required.delete(rootPc);
    required.add(bassPc);
    const found = new Map();
    for (let base = 1; base <= 9; base++) {
      const opts = TUNING.map((open, s) => {
        const o = [-1];
        for (const f of [0, base, base + 1, base + 2, base + 3]) {
          const pc = mod(open + f);
          if (tones.has(pc) || (s < 4 && pc === bassPc)) o.push(f);
        }
        return o;
      });
      const frets = [];
      const walk = (s, started) => {
        if (s === 6) {
          const sounding = frets.filter((f) => f >= 0).length;
          if (sounding < 4) return;
          const got = new Set(frets.map((f, i) => (f < 0 ? null : mod(TUNING[i] + f))));
          for (const r of required) if (!got.has(r)) return;
          const fg = fingering(frets);
          if (!fg) return;
          const pressed = frets.filter((f) => f > 0);
          const span = pressed.length ? Math.max(...pressed) - Math.min(...pressed) : 0;
          const lowest = pressed.length ? Math.min(...pressed) : 0;
          const opens = frets.filter((f) => f === 0).length;
          const score = lowest * 1.2 + span * 1.6 + pressed.length * 0.6 + (fg.barre ? 1.2 : 0) +
            (6 - sounding) * 1.3 + (lowest > 4 ? opens * 2 : 0) + (frets[5] < 0 ? 0.8 : 0);
          found.set(frets.join(), { frets: [...frets], score });
          return;
        }
        for (const f of opts[s]) {
          if (f < 0) { if (started && s < 5) continue; }
          else if (!started && mod(TUNING[s] + f) !== bassPc) continue;
          else if (started && !tones.has(mod(TUNING[s] + f))) continue;
          frets.push(f);
          walk(s + 1, started || f >= 0);
          frets.pop();
        }
      };
      walk(0, false);
    }
    return [...found.values()].sort((a, b) => a.score - b.score);
  }

  const cache = new Map();
  function voicings(name) {
    if (cache.has(name)) return cache.get(name);
    const c = parseChord(name);
    if (!c) return [];
    const rootPc = notePc(c.root);
    const bassPc = c.bass ? notePc(c.bass) : rootPc;
    const iv = intervals(c.quality);
    const list = [];
    const add = (frets) => {
      if (list.length >= 4 || list.some((v) => v.frets.join() === frets.join())) return;
      const fg = fingering(frets);
      if (fg) list.push({ frets, ...fg });
    };
    for (const [n, shape] of Object.entries(OPEN)) {
      const o = parseChord(n);
      if (notePc(o.root) === rootPc && (o.bass ? notePc(o.bass) : notePc(o.root)) === bassPc && sig(intervals(o.quality)) === sig(iv)) add(toFrets(shape));
    }
    if (bassPc === rootPc) {
      const form = FORM_BY_SIG[sig(iv)];
      const cand = [];
      for (const [forms, open] of [[E_FORM, 4], [A_FORM, 9]]) {
        const r = mod(rootPc - open);
        if (form && forms[form] && r > 0) cand.push({ r, frets: toFrets(forms[form]).map((f) => (f < 0 ? -1 : f + r)) });
      }
      for (const [forms, at, open] of [[B_FORM, 2, 9], [D_FORM, 1, 2]]) {
        const r = mod(rootPc - open);
        if (form && forms[form] && r >= at) cand.push({ r, frets: toFrets(forms[form]).map((f) => (f < 0 ? -1 : f + r - at)) });
      }
      cand.sort((a, b) => a.r - b.r).forEach((x) => add(x.frets));
    }
    if (list.length < 3) {
      const taken = () => list.map((v) => Math.min(...v.frets.filter((f) => f > 0)));
      for (const v of search(rootPc, iv, bassPc)) {
        if (list.length >= 3) break;
        const pos = Math.min(...v.frets.filter((f) => f > 0));
        if (list.length && taken().includes(pos)) continue;
        add(v.frets);
      }
    }
    cache.set(name, list);
    return list;
  }

  // ---------- 카포 ----------
  // 표시 코드 = 악보 코드 + 키 변경 - (지금 카포 - 악보 카포)
  const shapeShift = (semis, capo, sheetCapo) => semis - (capo - sheetCapo);
  function capoOptions(chords, semis, sheetCapo, key) {
    const uniq = [...new Set(chords)];
    const out = [];
    for (let capo = 0; capo <= 7; capo++) {
      const shift = shapeShift(semis, capo, sheetCapo);
      const flats = keyUsesFlats(key, shift);
      const shapes = [...new Set(uniq.map((c) => transposeChord(c, shift, flats)))];
      const hard = shapes.filter((c) => { const v = voicings(c)[0]; return !v || (v.barre && v.barre.to - v.barre.from > 1); }).length;
      out.push({ capo, shapes, hard });
    }
    const best = [...out].sort((a, b) => a.hard - b.hard || a.capo - b.capo)[0];
    if (best) best.best = true;
    return out;
  }

  root.Engine = {
    parse, serialize, parseChord, isChord, transposeChord, intervals, chordList, guessRaise, shiftFrom, copyChords, copyLine, insertAfter, removeAt, readProgression, guessKey, keyName, keyUsesFlats,
    voicings, shapeShift, capoOptions, notePc, TUNING, mod,
  };
})(typeof window !== 'undefined' ? window : globalThis);
