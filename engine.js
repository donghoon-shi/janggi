/* 장기 규칙 + AI 엔진 (janggi7.py 내장 엔진을 자바스크립트로 옮김)
   화면(index.html)과 계산용 워커(worker.js)가 함께 씁니다. */
(function (root) {
  'use strict';
  const ROWS = 10, COLS = 9, NSQ = 90;
  const K = 1, G = 2, E = 3, H = 4, C = 5, A = 6, S = 7;
  const PASS = -1;
  const pc = (side, t) => side * 8 + t;
  const sq = (r, c) => r * COLS + c;
  const inb = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
  const VAL = [0, 0, 300, 300, 500, 1300, 700, 200];

  const FORMATIONS = {
    '원앙상 (마-상-상-마)': [H, E, E, H],
    '귀마상 (마-상-마-상)': [H, E, H, E],
    '원앙마 (상-마-마-상)': [E, H, H, E],
    '귀마마 (상-마-상-마)': [E, H, E, H],
  };

  // ── 이동표 ──────────────────────────────────────────────
  const PALACE = new Set();
  for (const r of [0, 1, 2, 7, 8, 9]) for (const c of [3, 4, 5]) PALACE.add(sq(r, c));
  const DIAG_LINES = [[[0, 3], [1, 4], [2, 5]], [[0, 5], [1, 4], [2, 3]], [[7, 3], [8, 4], [9, 5]], [[7, 5], [8, 4], [9, 3]]];
  const DIAG_ADJ = Array.from({ length: NSQ }, () => new Set());
  const DIAG_RAYS = Array.from({ length: NSQ }, () => []);
  for (const line of DIAG_LINES) {
    const ids = line.map(([r, c]) => sq(r, c));
    for (let i = 0; i < 3; i++) {
      if (i > 0) DIAG_ADJ[ids[i]].add(ids[i - 1]);
      if (i < 2) DIAG_ADJ[ids[i]].add(ids[i + 1]);
      if (i < 2) DIAG_RAYS[ids[i]].push(ids.slice(i + 1));
      if (i > 0) DIAG_RAYS[ids[i]].push(ids.slice(0, i).reverse());
    }
  }
  const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const ORTH_RAYS = [], RAYS = [];
  for (let s = 0; s < NSQ; s++) {
    const r = Math.floor(s / COLS), c = s % COLS, rays = [];
    for (const [dr, dc] of ORTH) {
      const ray = [];
      let nr = r + dr, nc = c + dc;
      while (inb(nr, nc)) { ray.push(sq(nr, nc)); nr += dr; nc += dc; }
      if (ray.length) rays.push(ray);
    }
    ORTH_RAYS.push(rays);
    RAYS.push(rays.concat(DIAG_RAYS[s]));
  }
  const PALACE_STEPS = Array.from({ length: NSQ }, () => []);
  for (const s of PALACE) {
    const r = Math.floor(s / COLS), c = s % COLS, set = new Set(DIAG_ADJ[s]);
    for (const [dr, dc] of ORTH) if (inb(r + dr, c + dc) && PALACE.has(sq(r + dr, c + dc))) set.add(sq(r + dr, c + dc));
    PALACE_STEPS[s] = [...set].sort((a, b) => a - b);
  }
  const HORSE = Array.from({ length: NSQ }, () => []), ELEPH = Array.from({ length: NSQ }, () => []);
  for (let s = 0; s < NSQ; s++) {
    const r = Math.floor(s / COLS), c = s % COLS;
    for (const [dr, dc] of ORTH) {
      const br = r + dr, bc = c + dc;
      if (!inb(br, bc)) continue;
      for (const k of [-1, 1]) {
        const [ddr, ddc] = dr ? [dr, k] : [k, dc];
        const hr = br + ddr, hc = bc + ddc;
        if (inb(hr, hc)) {
          HORSE[s].push([sq(hr, hc), sq(br, bc)]);
          const er = hr + ddr, ec = hc + ddc;
          if (inb(er, ec)) ELEPH[s].push([sq(er, ec), sq(br, bc), sq(hr, hc)]);
        }
      }
    }
  }
  const SOLDIER = [[], []];
  for (const side of [0, 1]) {
    const fw = side === 0 ? -1 : 1;
    for (let s = 0; s < NSQ; s++) {
      const r = Math.floor(s / COLS), c = s % COLS, t = [];
      for (const [dr, dc] of [[fw, 0], [0, -1], [0, 1]]) if (inb(r + dr, c + dc)) t.push(sq(r + dr, c + dc));
      for (const d of DIAG_ADJ[s]) if (Math.floor(d / COLS) === r + fw) t.push(d);
      SOLDIER[side].push(t);
    }
  }
  const H_REV = Array.from({ length: NSQ }, () => []), E_REV = Array.from({ length: NSQ }, () => []);
  const S_REV = [Array.from({ length: NSQ }, () => []), Array.from({ length: NSQ }, () => [])];
  for (let s = 0; s < NSQ; s++) {
    for (const [t, b] of HORSE[s]) H_REV[t].push([s, b]);
    for (const [t, b1, b2] of ELEPH[s]) E_REV[t].push([s, b1, b2]);
    for (const side of [0, 1]) for (const t of SOLDIER[side][s]) S_REV[side][t].push(s);
  }

  // ── 위치 점수 (재료 포함, 초 기준 r0) ──────────────────────
  function pstValue(t, r0, c) {
    let v;
    switch (t) {
      case K: return (r0 === 8 && c === 4) ? 20 : r0 === 9 ? 5 : r0 === 7 ? -15 : 0;
      case S: {
        const adv = Math.max(0, Math.min(6, 6 - r0));
        v = VAL[S] + [0, 10, 25, 45, 60, 60, 35][adv];
        if (r0 <= 2 && c >= 3 && c <= 5) v += 30 + ((r0 === 1 && c === 4) ? 20 : 0);
        if (adv >= 2 && c >= 3 && c <= 5) v += 10;
        if (adv >= 2 && (c === 0 || c === 8)) v -= 10;
        return v;
      }
      case H:
        v = VAL[H] - 6 * Math.abs(c - 4);
        if (c === 0 || c === 8) v -= 20;
        if (r0 === 9) v -= 25;
        if (r0 >= 2 && r0 <= 6) v += 15;
        if (r0 <= 2 && c >= 2 && c <= 6) v += 15;
        return v;
      case E:
        v = VAL[E] - 4 * Math.abs(c - 4);
        if (r0 === 9) v -= 15;
        if (r0 >= 5 && r0 <= 7) v += 10;
        return v;
      case C: return VAL[C] + (r0 <= 2 ? 20 : 0);
      case A:
        v = VAL[A];
        if (r0 === 8 && c === 4) v += 15;
        if (c === 4) v += 10;
        if (r0 <= 2 && c >= 3 && c <= 5) v += 10;
        return v;
      case G: return VAL[G] + ((r0 === 9 && (c === 3 || c === 5)) ? 10 : 0);
    }
    return 0;
  }
  const PSTS = Array.from({ length: 16 }, () => new Int32Array(NSQ));
  for (const side of [0, 1]) for (let t = 1; t <= 7; t++) for (let s = 0; s < NSQ; s++) {
    const r = Math.floor(s / COLS), c = s % COLS, r0 = side === 0 ? r : 9 - r, v = pstValue(t, r0, c);
    PSTS[pc(side, t)][s] = side === 0 ? v : -v;
  }

  // 조브리스트 해시: 21비트(hi) + 32비트(lo) → 53비트 정수 키
  let seed = 20261218;
  const rnd32 = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const ZH = [], ZL = [];
  for (let p = 0; p < 16; p++) { ZH.push(new Int32Array(NSQ)); ZL.push(new Int32Array(NSQ)); for (let s = 0; s < NSQ; s++) { ZH[p][s] = rnd32() & 0x1FFFFF; ZL[p][s] = rnd32() | 0; } }
  const ZSH = rnd32() & 0x1FFFFF, ZSL = rnd32() | 0;

  // ── 국면 ────────────────────────────────────────────────
  class Position {
    constructor() {
      this.b = new Int8Array(NSQ); this.side = 0; this.hh = 0; this.hl = 0;
      this.kings = [-1, -1]; this.score = 0; this.rep = new Map(); this.npieces = 0;
    }
    get key() { return this.hh * 4294967296 + (this.hl >>> 0); }
    static start(cho, han) {
      const p = new Position();
      for (const [side, f] of [[0, cho], [1, han]]) {
        const [p1, p2, p6, p7] = FORMATIONS[f];
        const back = [C, p1, p2, G, 0, G, p6, p7, C], home = side === 0 ? 9 : 0;
        back.forEach((t, c) => { if (t) p.put(sq(home, c), pc(side, t)); });
        p.put(sq(side === 0 ? 8 : 1, 4), pc(side, K));
        for (const c of [1, 7]) p.put(sq(side === 0 ? 7 : 2, c), pc(side, A));
        for (const c of [0, 2, 4, 6, 8]) p.put(sq(side === 0 ? 6 : 3, c), pc(side, S));
      }
      p.rep = new Map([[p.key, 1]]);
      return p;
    }
    put(s, p) {
      this.b[s] = p; this.hh ^= ZH[p][s]; this.hl ^= ZL[p][s]; this.score += PSTS[p][s];
      if ((p & 7) === K) this.kings[p >> 3] = s; else this.npieces++;
    }
    copy() {
      const q = new Position();
      q.b = this.b.slice(); q.side = this.side; q.hh = this.hh; q.hl = this.hl;
      q.kings = this.kings.slice(); q.score = this.score; q.rep = new Map(this.rep); q.npieces = this.npieces;
      return q;
    }
    make(m) {
      if (m === PASS) {
        this.side ^= 1; this.hh ^= ZSH; this.hl ^= ZSL;
        const k = this.key; this.rep.set(k, (this.rep.get(k) || 0) + 1);
        return 0;
      }
      const f = m >> 7, t = m & 127, b = this.b, p = b[f], cap = b[t];
      this.hh ^= ZH[p][f] ^ ZH[p][t] ^ ZSH; this.hl ^= ZL[p][f] ^ ZL[p][t] ^ ZSL;
      this.score += PSTS[p][t] - PSTS[p][f];
      if (cap) { this.hh ^= ZH[cap][t]; this.hl ^= ZL[cap][t]; this.score -= PSTS[cap][t]; this.npieces--; }
      b[t] = p; b[f] = 0;
      if ((p & 7) === K) this.kings[p >> 3] = t;
      this.side ^= 1;
      const k = this.key; this.rep.set(k, (this.rep.get(k) || 0) + 1);
      return cap;
    }
    unmake(m, cap) {
      const k = this.key, n = this.rep.get(k) - 1;
      if (n) this.rep.set(k, n); else this.rep.delete(k);
      if (m === PASS) { this.side ^= 1; this.hh ^= ZSH; this.hl ^= ZSL; return; }
      const f = m >> 7, t = m & 127, b = this.b, p = b[t];
      this.hh ^= ZH[p][f] ^ ZH[p][t] ^ ZSH; this.hl ^= ZL[p][f] ^ ZL[p][t] ^ ZSL;
      this.score -= PSTS[p][t] - PSTS[p][f];
      if (cap) { this.hh ^= ZH[cap][t]; this.hl ^= ZL[cap][t]; this.score += PSTS[cap][t]; this.npieces++; }
      b[f] = p; b[t] = cap;
      if ((p & 7) === K) this.kings[p >> 3] = f;
      this.side ^= 1;
    }
    inCheck(side) { return isAttacked(this.b, this.kings[side], side ^ 1); }
    facing() { return kingsFacing(this.b, this.kings); }
    legalMoves(withPass = true) {
      const side = this.side, facing = this.facing(), out = [];
      for (const m of genMoves(this.b, side, false)) {
        const cap = this.make(m);
        if (!this.inCheck(side) && !(facing && this.facing())) out.push(m);
        this.unmake(m, cap);
      }
      if (withPass && !this.inCheck(side)) out.push(PASS);
      return out;
    }
  }

  function kingsFacing(b, kings) {
    const [k0, k1] = kings;
    if (k0 % COLS !== k1 % COLS) return false;
    const lo = Math.min(k0, k1), hi = Math.max(k0, k1);
    for (let s = lo + COLS; s < hi; s += COLS) if (b[s]) return false;
    return true;
  }

  function isAttacked(b, t, by) {
    const chariot = by * 8 + C, cannon = by * 8 + A, tc = (b[t] & 7) === A;
    for (const ray of RAYS[t]) {
      let screen = false;
      for (const s of ray) {
        const p = b[s];
        if (!p) continue;
        if (!screen) {
          if (p === chariot) return true;
          if ((p & 7) === A) break;
          screen = true;
        } else {
          if (p === cannon && !tc) return true;
          break;
        }
      }
    }
    const horse = by * 8 + H;
    for (const [f, blk] of H_REV[t]) if (b[f] === horse && !b[blk]) return true;
    const el = by * 8 + E;
    for (const [f, b1, b2] of E_REV[t]) if (b[f] === el && !b[b1] && !b[b2]) return true;
    const so = by * 8 + S;
    for (const f of S_REV[by][t]) if (b[f] === so) return true;
    if (PALACE.has(t)) {
      const kk = by * 8 + K, gg = by * 8 + G;
      for (const f of PALACE_STEPS[t]) { const p = b[f]; if (p === kk || p === gg) return true; }
    }
    return false;
  }

  function genMoves(b, side, capsOnly) {
    const out = [];
    for (let s = 0; s < NSQ; s++) {
      const p = b[s];
      if (!p || (p >> 3) !== side) continue;
      const t = p & 7, base = s << 7;
      if (t === C) {
        for (const ray of RAYS[s]) for (const d of ray) {
          const q = b[d];
          if (!q) { if (!capsOnly) out.push(base | d); }
          else { if ((q >> 3) !== side) out.push(base | d); break; }
        }
      } else if (t === A) {
        for (const ray of RAYS[s]) {
          let screen = false;
          for (const d of ray) {
            const q = b[d];
            if (!screen) { if (q) { if ((q & 7) === A) break; screen = true; } }
            else {
              if (!q) { if (!capsOnly) out.push(base | d); }
              else { if ((q >> 3) !== side && (q & 7) !== A) out.push(base | d); break; }
            }
          }
        }
      } else if (t === H) {
        for (const [d, blk] of HORSE[s]) if (!b[blk]) { const q = b[d]; if ((!q && !capsOnly) || (q && (q >> 3) !== side)) out.push(base | d); }
      } else if (t === E) {
        for (const [d, b1, b2] of ELEPH[s]) if (!b[b1] && !b[b2]) { const q = b[d]; if ((!q && !capsOnly) || (q && (q >> 3) !== side)) out.push(base | d); }
      } else if (t === S) {
        for (const d of SOLDIER[side][s]) { const q = b[d]; if ((!q && !capsOnly) || (q && (q >> 3) !== side)) out.push(base | d); }
      } else {
        for (const d of PALACE_STEPS[s]) { const q = b[d]; if ((!q && !capsOnly) || (q && (q >> 3) !== side)) out.push(base | d); }
      }
    }
    return out;
  }

  function evaluate(pos) {
    const b = pos.b;
    let s = pos.score, mob = 0, cannons = 0;
    for (let i = 0; i < NSQ; i++) {
      const p = b[i];
      if (!p) continue;
      const t = p & 7;
      if (t === C) {
        let m = 0;
        for (const ray of ORTH_RAYS[i]) for (const d of ray) {
          const q = b[d];
          if (q) { if ((q >> 3) !== (p >> 3)) m++; break; }
          m++;
        }
        mob += p < 8 ? m : -m;
      } else if (t === A) cannons += p < 8 ? 1 : -1;
    }
    s += 4 * mob;
    s -= Math.max(0, 22 - pos.npieces) * 9 * cannons;
    return (pos.side === 0 ? s : -s) + 10;
  }

  // ── 빅장·대국 판정 ─────────────────────────────────────
  const RULES = { bikjangScoring: true };
  const BIK_WIN = 20000;
  function materialPoints(b, side) {
    let v = 0;
    for (let i = 0; i < NSQ; i++) { const p = b[i]; if (p && (p >> 3) === side) v += VAL[p & 7]; }
    return v / 100 + (side === 1 ? 1.5 : 0);
  }
  function bikjangValue(pos, mover) {
    if (!RULES.bikjangScoring) return 0;
    return materialPoints(pos.b, mover) - materialPoints(pos.b, mover ^ 1) > 0 ? BIK_WIN : -BIK_WIN;
  }
  function perpetualChecker(hist, key) {
    const start = hist.findIndex(e => e[0] === key);
    if (start < 0) return null;
    const all = [true, true], moved = [0, 0];
    for (const e of hist.slice(start + 1)) { const mover = e[1] ^ 1; moved[mover]++; if (!e[2]) all[mover] = false; }
    const g = [0, 1].filter(s => moved[s] && all[s]);
    return g.length === 1 ? g[0] : null;
  }
  /** {over, msg, winner(0/1/null)} */
  function gameResult(pos, facingBefore, doublePass, hist) {
    let ended = null;
    if (facingBefore && pos.facing()) ended = '빅장';
    else if (doublePass) ended = '양쪽 연속 한 수 쉼';
    if (ended) {
      if (!RULES.bikjangScoring) return { over: true, msg: ended + ' — 무승부', winner: null };
      const p0 = materialPoints(pos.b, 0), p1 = materialPoints(pos.b, 1);
      return { over: true, msg: `${ended} — 점수 계산 초 ${p0} : 한 ${p1}`, winner: p0 > p1 ? 0 : 1 };
    }
    if ((pos.rep.get(pos.key) || 0) >= 3) {
      const bad = perpetualChecker(hist, pos.key);
      if (bad !== null) return { over: true, msg: '연속 장군으로 같은 국면 반복(금지) — 반칙패', winner: bad ^ 1 };
      return { over: true, msg: '같은 국면 3회 반복 — 무승부', winner: null };
    }
    if (!pos.legalMoves(false).length && pos.inCheck(pos.side)) return { over: true, msg: '외통', winner: pos.side ^ 1 };
    if (pos.npieces === 0) return { over: true, msg: '궁만 남음 — 무승부', winner: null };
    return { over: false };
  }

  // ── 탐색 ────────────────────────────────────────────────
  const INF = 10000000, MATE = 100000, EXACT = 0, LOWER = 1, UPPER = 2;
  const LEVELS = { 1: [1, 300, 160], 2: [2, 600, 60], 3: [4, 1200, 0], 4: [64, 2500, 0], 5: [64, 6000, 0] };
  const TT_BITS = 20, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;

  class Timeout extends Error {}

  class Engine {
    constructor() {
      this.ttHi = new Int32Array(TT_SIZE).fill(-1); this.ttLo = new Int32Array(TT_SIZE);
      this.ttDepth = new Int8Array(TT_SIZE); this.ttFlag = new Int8Array(TT_SIZE);
      this.ttVal = new Int32Array(TT_SIZE); this.ttMove = new Int32Array(TT_SIZE);
      this.hist = new Int32Array(128 * 128);
    }
    ttGet(pos) {
      const i = pos.hl & TT_MASK;
      return (this.ttHi[i] === pos.hh && this.ttLo[i] === pos.hl) ? i : -1;
    }
    ttPut(pos, depth, flag, val, move) {
      const i = pos.hl & TT_MASK;
      if (this.ttHi[i] !== -1 && this.ttDepth[i] > depth + 2 && this.ttHi[i] !== pos.hh) return;
      this.ttHi[i] = pos.hh; this.ttLo[i] = pos.hl; this.ttDepth[i] = depth; this.ttFlag[i] = flag; this.ttVal[i] = val; this.ttMove[i] = move;
    }
    think(pos, level, timeMs, maxDepth) {
      const L = LEVELS[level] || LEVELS[4];
      return this.search(pos.copy(), timeMs ?? L[1], maxDepth ?? L[0], L[2]);
    }
    search(pos, timeMs, maxDepth, noise) {
      const t0 = Date.now();
      this.deadline = t0 + timeMs; this.nodes = 0;
      this.killers = Array.from({ length: 128 }, () => [0, 0]);
      for (let i = 0; i < this.hist.length; i++) this.hist[i] >>= 3;
      const roots = pos.legalMoves();
      if (!roots.length) return null;
      if (roots.length === 1) return { move: roots[0], score: 0, depth: 0, nodes: 0, ms: 0 };
      if (noise) return this.noisyRoot(pos, roots, maxDepth, noise, t0);
      for (let i = roots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [roots[i], roots[j]] = [roots[j], roots[i]]; }
      const so = m => m === PASS ? -1e6 : (pos.b[m & 127] ? 100000 + VAL[pos.b[m & 127] & 7] * 10 - VAL[pos.b[m >> 7] & 7] : this.hist[m]);
      roots.sort((a, b) => so(b) - so(a));
      let best = roots[0], bestScore = 0, done = 0;
      for (let d = 1; d <= maxDepth; d++) {
        this.rootBest = null;
        try {
          this.root(pos, roots, d);
          [best, bestScore, done] = this.rootBest;
        } catch (e) {
          if (!(e instanceof Timeout)) throw e;
          if (this.rootBest && this.rootBest[1] > bestScore - 30) [best, bestScore, done] = this.rootBest;
          break;
        }
        roots.splice(roots.indexOf(best), 1); roots.unshift(best);
        if (Math.abs(bestScore) > MATE - 500) break;
        if (Date.now() - t0 > timeMs * 0.55) break;
      }
      return { move: best, score: bestScore, depth: done, nodes: this.nodes, ms: Date.now() - t0 };
    }
    noisyRoot(pos, moves, depth, noise, t0) {
      const scored = [];
      try {
        for (const m of moves) {
          const fb = pos.facing(), cap = pos.make(m);
          const v = (fb && pos.facing()) ? bikjangValue(pos, pos.side ^ 1) : -this.negamax(pos, depth - 1, -INF, INF, 1, true);
          pos.unmake(m, cap);
          scored.push([v + Math.round((Math.random() * 2 - 1) * noise), v, m]);
        }
      } catch (e) {
        if (!(e instanceof Timeout)) throw e;
        if (!scored.length) return { move: moves[Math.floor(Math.random() * moves.length)], score: 0, depth: 0, nodes: this.nodes, ms: 0 };
      }
      scored.sort((a, b) => b[0] - a[0]);
      return { move: scored[0][2], score: scored[0][1], depth, nodes: this.nodes, ms: Date.now() - t0 };
    }
    root(pos, moves, depth) {
      let alpha = -INF; const beta = INF, fb = pos.facing();
      let first = true;
      for (const m of moves) {
        const cap = pos.make(m);
        let v;
        try {
          if (fb && pos.facing()) v = bikjangValue(pos, pos.side ^ 1);
          else if (first) v = -this.negamax(pos, depth - 1, -beta, -alpha, 1, true);
          else {
            v = -this.negamax(pos, depth - 1, -alpha - 1, -alpha, 1, true);
            if (v > alpha) v = -this.negamax(pos, depth - 1, -beta, -alpha, 1, true);
          }
        } finally { pos.unmake(m, cap); }
        if (first || v > alpha) { alpha = v; this.rootBest = [m, v, depth]; }
        first = false;
      }
      return alpha;
    }
    negamax(pos, depth, alpha, beta, ply, canNull) {
      if ((++this.nodes & 2047) === 0 && Date.now() > this.deadline) throw new Timeout();
      if ((pos.rep.get(pos.key) || 0) > 1) return 0;
      const side = pos.side, inCheck = pos.inCheck(side);
      if (inCheck && ply < 40) depth++;
      if (depth <= 0) return this.qsearch(pos, alpha, beta, ply);

      let ttMove = 0;
      const ti = this.ttGet(pos);
      if (ti >= 0) {
        ttMove = this.ttMove[ti];
        if (this.ttDepth[ti] >= depth) {
          let v = this.ttVal[ti];
          if (v > MATE - 1000) v -= ply; else if (v < -MATE + 1000) v += ply;
          const f = this.ttFlag[ti];
          if (f === EXACT || (f === LOWER && v >= beta) || (f === UPPER && v <= alpha)) return v;
        }
      }
      const facingNow = pos.facing();
      if (canNull && !inCheck && depth >= 3 && !facingNow && beta < MATE - 1000 && pos.npieces > 6) {
        pos.make(PASS);
        let v;
        try { v = -this.negamax(pos, depth - 3, -beta, -beta + 1, ply + 1, false); } finally { pos.unmake(PASS, 0); }
        if (v >= beta) return beta;
      }
      const b = pos.b, hist = this.hist;
      const [k1, k2] = ply < 128 ? this.killers[ply] : [0, 0];
      const moves = genMoves(b, side, false);
      const keys = new Int32Array(moves.length);
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i], cap = b[m & 127];
        keys[i] = m === ttMove ? 100000000 : cap ? 10000000 + VAL[cap & 7] * 10 - VAL[b[m >> 7] & 7] : m === k1 ? 9000000 : m === k2 ? 8000000 : hist[m];
      }
      const idx = moves.map((_, i) => i).sort((x, y) => keys[y] - keys[x]);
      const ordered = idx.map(i => moves[i]);
      if (!inCheck) { if (ttMove === PASS) ordered.unshift(PASS); else ordered.push(PASS); }

      const origAlpha = alpha;
      let bestVal = -INF, bestMove = 0, legal = 0;
      for (const m of ordered) {
        const isCap = m !== PASS && b[m & 127] !== 0;
        const cap = pos.make(m);
        if (pos.inCheck(side)) { pos.unmake(m, cap); continue; }
        legal++;
        let v;
        try {
          if (facingNow && pos.facing()) v = bikjangValue(pos, side);
          else if (legal === 1) v = -this.negamax(pos, depth - 1, -beta, -alpha, ply + 1, true);
          else {
            let r = 0;
            if (depth >= 3 && !inCheck && !isCap && legal > 3 && m !== k1 && m !== k2 && m !== PASS && !pos.inCheck(side ^ 1)) r = legal < 10 ? 1 : 2;
            v = -this.negamax(pos, depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
            if (v > alpha && (r || v < beta)) v = -this.negamax(pos, depth - 1, -beta, -alpha, ply + 1, true);
          }
        } finally { pos.unmake(m, cap); }
        if (v > bestVal) {
          bestVal = v; bestMove = m;
          if (v > alpha) {
            alpha = v;
            if (alpha >= beta) {
              if (!isCap && m !== PASS) {
                if (ply < 128 && m !== k1) { this.killers[ply][1] = k1; this.killers[ply][0] = m; }
                hist[m] += depth * depth;
              }
              break;
            }
          }
        }
      }
      if (!legal) return -MATE + ply;
      let store = bestVal;
      if (store > MATE - 1000) store += ply; else if (store < -MATE + 1000) store -= ply;
      this.ttPut(pos, depth, bestVal <= origAlpha ? UPPER : bestVal >= beta ? LOWER : EXACT, store, bestMove);
      return bestVal;
    }
    qsearch(pos, alpha, beta, ply) {
      if ((++this.nodes & 2047) === 0 && Date.now() > this.deadline) throw new Timeout();
      const stand = evaluate(pos);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      if (ply > 60) return stand;
      const b = pos.b, side = pos.side;
      const caps = genMoves(b, side, true);
      caps.sort((x, y) => (VAL[b[y & 127] & 7] * 10 - VAL[b[y >> 7] & 7]) - (VAL[b[x & 127] & 7] * 10 - VAL[b[x >> 7] & 7]));
      for (const m of caps) {
        if (stand + VAL[b[m & 127] & 7] + 200 < alpha) continue;
        const cap = pos.make(m);
        if (pos.inCheck(side)) { pos.unmake(m, cap); continue; }
        let v;
        try { v = -this.qsearch(pos, -beta, -alpha, ply + 1); } finally { pos.unmake(m, cap); }
        if (v >= beta) return v;
        if (v > alpha) alpha = v;
      }
      return alpha;
    }
  }

  /** 시작 상차림 + 수 목록으로 국면과 기록을 다시 만듦 */
  function replay(cho, han, moves) {
    const pos = Position.start(cho, han);
    const hist = [[pos.key, pos.side, pos.inCheck(pos.side)]];
    for (const m of moves) { pos.make(m); hist.push([pos.key, pos.side, pos.inCheck(pos.side)]); }
    return { pos, hist };
  }

  root.Janggi = {
    ROWS, COLS, NSQ, K, G, E, H, C, A, S, PASS, VAL, MATE, FORMATIONS, LEVELS, RULES,
    pc, sq, Position, Engine, genMoves, isAttacked, evaluate, gameResult, materialPoints, replay,
  };
})(typeof self !== 'undefined' ? self : globalThis);
