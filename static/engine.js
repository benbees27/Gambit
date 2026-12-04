// Gambit chess engine: 0x88 board, legal move generation, Zobrist hashing, and an alpha-beta search with
// iterative deepening, a transposition table, quiescence, null-move pruning, late-move reductions, killers and history.
// Works in the page, in a Web Worker, and in Node (`node engine.js --test` runs perft and search tests).
(function (root) {
"use strict";

const WHITE = 0, BLACK = 8;
const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
const VALUE = [0, 100, 320, 330, 500, 900, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];
const N_DIR = [33, 31, 18, 14, -33, -31, -18, -14], B_DIR = [15, 17, -15, -17], R_DIR = [1, -1, 16, -16], K_DIR = [1, -1, 16, -16, 15, 17, -15, -17];
const F_CAP = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const mk = (f, t, p = 0, fl = 0) => f | (t << 7) | (p << 14) | (fl << 17);
const mFrom = m => m & 127, mTo = m => (m >> 7) & 127, mPromo = m => (m >> 14) & 7, mFlags = m => m >> 17;
const sqName = s => "abcdefgh"[s & 7] + ((s >> 4) + 1);
const sqParse = n => (n.charCodeAt(1) - 49) * 16 + (n.charCodeAt(0) - 97);

// Zobrist keys: two independent 32-bit hashes (one indexes the table, the other verifies)
let seed = 0x9e3779b9;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
const Z1 = new Int32Array(16 * 128), Z2 = new Int32Array(16 * 128);
for (let i = 0; i < Z1.length; i++) { Z1[i] = rnd(); Z2[i] = rnd(); }
const SIDE1 = rnd(), SIDE2 = rnd(), CAS1 = Int32Array.from({ length: 16 }, rnd), CAS2 = Int32Array.from({ length: 16 }, rnd);
const EP1 = Int32Array.from({ length: 8 }, rnd), EP2 = Int32Array.from({ length: 8 }, rnd);
const CASTLE_MASK = new Int8Array(128).fill(15);
CASTLE_MASK[4] = 12; CASTLE_MASK[7] = 14; CASTLE_MASK[0] = 13; CASTLE_MASK[116] = 3; CASTLE_MASK[119] = 11; CASTLE_MASK[112] = 7;

class Position {
  constructor(fen = START) { this.board = new Int8Array(128); this.kings = [0, 0]; this.load(fen); }

  load(fen) {
    const [place, side = "w", cas = "-", ep = "-", half = "0", full = "1"] = String(fen).trim().split(/\s+/);
    const b = this.board; b.fill(0);
    let r = 7, f = 0;
    const kings = [0, 0];
    for (const ch of place) {
      if (ch === "/") { r--; f = 0; continue; }
      if (/[1-8]/.test(ch)) { f += +ch; continue; }
      const t = "pnbrqk".indexOf(ch.toLowerCase()) + 1;
      if (!t || r < 0 || f > 7) throw new Error("That isn't a valid FEN position");
      const sq = r * 16 + f, c = ch === ch.toLowerCase() ? BLACK : WHITE;
      b[sq] = t | c;
      if (t === KING) { this.kings[c >> 3] = sq; kings[c >> 3]++; }
      f++;
    }
    if (kings[0] !== 1 || kings[1] !== 1) throw new Error("A position needs exactly one king on each side");
    this.side = side === "b" ? BLACK : WHITE;
    this.castling = (cas.includes("K") ? 1 : 0) | (cas.includes("Q") ? 2 : 0) | (cas.includes("k") ? 4 : 0) | (cas.includes("q") ? 8 : 0);
    this.ep = ep === "-" ? -1 : sqParse(ep);
    this.half = +half || 0; this.full = +full || 1;
    this.stack = [];
    [this.h1, this.h2] = this.computeHash();
    this.keys1 = [this.h1]; this.keys2 = [this.h2];
    if (this.attacked(this.kings[(this.side ^ 8) >> 3], this.side)) throw new Error("The side not to move is in check");
    return this;
  }
  computeHash() {
    let a = 0, c = 0;
    for (let sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } const p = this.board[sq]; if (p) { a ^= Z1[p * 128 + sq]; c ^= Z2[p * 128 + sq]; } }
    if (this.side) { a ^= SIDE1; c ^= SIDE2; }
    a ^= CAS1[this.castling]; c ^= CAS2[this.castling];
    if (this.ep >= 0) { a ^= EP1[this.ep & 7]; c ^= EP2[this.ep & 7]; }
    return [a, c];
  }
  fen() {
    let s = "";
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 16 + f];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        const ch = " pnbrqk"[p & 7];
        s += p & 8 ? ch : ch.toUpperCase();
      }
      if (empty) s += empty;
      if (r) s += "/";
    }
    const c = this.castling, cas = (c & 1 ? "K" : "") + (c & 2 ? "Q" : "") + (c & 4 ? "k" : "") + (c & 8 ? "q" : "") || "-";
    return `${s} ${this.side ? "b" : "w"} ${cas} ${this.ep >= 0 ? sqName(this.ep) : "-"} ${this.half} ${this.full}`;
  }

  attacked(sq, by) {
    const b = this.board;
    if (by === WHITE) { if (!((sq - 15) & 0x88) && b[sq - 15] === PAWN) return true; if (!((sq - 17) & 0x88) && b[sq - 17] === PAWN) return true; }
    else { if (!((sq + 15) & 0x88) && b[sq + 15] === (PAWN | BLACK)) return true; if (!((sq + 17) & 0x88) && b[sq + 17] === (PAWN | BLACK)) return true; }
    for (const d of N_DIR) { const t = sq + d; if (!(t & 0x88) && b[t] === (KNIGHT | by)) return true; }
    for (const d of K_DIR) { const t = sq + d; if (!(t & 0x88) && b[t] === (KING | by)) return true; }
    for (const d of B_DIR) for (let t = sq + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === (BISHOP | by) || p === (QUEEN | by)) return true; break; } }
    for (const d of R_DIR) for (let t = sq + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === (ROOK | by) || p === (QUEEN | by)) return true; break; } }
    return false;
  }
  inCheck() { return this.attacked(this.kings[this.side >> 3], this.side ^ 8); }

  // pseudo-legal moves (legality is checked after making them)
  gen(list, capsOnly = false) {
    const b = this.board, us = this.side, them = us ^ 8;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (!p || (p & 8) !== us) continue;
      const t = p & 7;
      if (t === PAWN) {
        const fwd = us === WHITE ? 16 : -16, rank = sq >> 4, promoRank = us === WHITE ? 6 : 1, one = sq + fwd;
        if (!b[one]) {
          if (rank === promoRank) { list.push(mk(sq, one, QUEEN)); if (!capsOnly) { list.push(mk(sq, one, KNIGHT)); list.push(mk(sq, one, ROOK)); list.push(mk(sq, one, BISHOP)); } }
          else if (!capsOnly) { list.push(mk(sq, one)); if (rank === (us === WHITE ? 1 : 6) && !b[one + fwd]) list.push(mk(sq, one + fwd, 0, F_DOUBLE)); }
        }
        for (const d of us === WHITE ? [15, 17] : [-15, -17]) {
          const to = sq + d;
          if (to & 0x88) continue;
          const q = b[to];
          if (q && (q & 8) === them) {
            if (rank === promoRank) { list.push(mk(sq, to, QUEEN, F_CAP)); if (!capsOnly) { list.push(mk(sq, to, KNIGHT, F_CAP)); list.push(mk(sq, to, ROOK, F_CAP)); list.push(mk(sq, to, BISHOP, F_CAP)); } }
            else list.push(mk(sq, to, 0, F_CAP));
          } else if (to === this.ep) list.push(mk(sq, to, 0, F_CAP | F_EP));
        }
      } else if (t === KNIGHT || t === KING) {
        for (const d of t === KNIGHT ? N_DIR : K_DIR) {
          const to = sq + d;
          if (to & 0x88) continue;
          const q = b[to];
          if (!q) { if (!capsOnly) list.push(mk(sq, to)); } else if ((q & 8) === them) list.push(mk(sq, to, 0, F_CAP));
        }
        if (t === KING && !capsOnly) {
          if (us === WHITE && sq === 4) {
            if ((this.castling & 1) && !b[5] && !b[6] && b[7] === ROOK && !this.attacked(4, them) && !this.attacked(5, them) && !this.attacked(6, them)) list.push(mk(4, 6, 0, F_CASTLE));
            if ((this.castling & 2) && !b[3] && !b[2] && !b[1] && b[0] === ROOK && !this.attacked(4, them) && !this.attacked(3, them) && !this.attacked(2, them)) list.push(mk(4, 2, 0, F_CASTLE));
          } else if (us === BLACK && sq === 116) {
            if ((this.castling & 4) && !b[117] && !b[118] && b[119] === (ROOK | BLACK) && !this.attacked(116, them) && !this.attacked(117, them) && !this.attacked(118, them)) list.push(mk(116, 118, 0, F_CASTLE));
            if ((this.castling & 8) && !b[115] && !b[114] && !b[113] && b[112] === (ROOK | BLACK) && !this.attacked(116, them) && !this.attacked(115, them) && !this.attacked(114, them)) list.push(mk(116, 114, 0, F_CASTLE));
          }
        }
      } else {
        for (const d of t === BISHOP ? B_DIR : t === ROOK ? R_DIR : K_DIR) {
          for (let to = sq + d; !(to & 0x88); to += d) {
            const q = b[to];
            if (!q) { if (!capsOnly) list.push(mk(sq, to)); continue; }
            if ((q & 8) === them) list.push(mk(sq, to, 0, F_CAP));
            break;
          }
        }
      }
    }
    return list;
  }
  moves() {
    const out = [];
    for (const m of this.gen([])) { this.make(m); if (!this.attacked(this.kings[(this.side ^ 8) >> 3], this.side)) out.push(m); this.unmake(); }
    return out;
  }

  make(m) {
    const b = this.board, from = mFrom(m), to = mTo(m), fl = mFlags(m), pc = b[from], us = this.side;
    let capSq = to;
    if (fl & F_EP) capSq = to + (us === WHITE ? -16 : 16);
    const cap = b[capSq];
    this.stack.push({ m, cap, castling: this.castling, ep: this.ep, half: this.half, h1: this.h1, h2: this.h2 });
    let a = this.h1, c = this.h2;
    if (this.ep >= 0) { a ^= EP1[this.ep & 7]; c ^= EP2[this.ep & 7]; }
    a ^= CAS1[this.castling]; c ^= CAS2[this.castling];
    if (cap) { b[capSq] = 0; a ^= Z1[cap * 128 + capSq]; c ^= Z2[cap * 128 + capSq]; }
    b[from] = 0; a ^= Z1[pc * 128 + from]; c ^= Z2[pc * 128 + from];
    const placed = mPromo(m) ? mPromo(m) | us : pc;
    b[to] = placed; a ^= Z1[placed * 128 + to]; c ^= Z2[placed * 128 + to];
    if (fl & F_CASTLE) {
      const [rf, rt] = to > from ? [from + 3, from + 1] : [from - 4, from - 1], rook = ROOK | us;
      b[rf] = 0; b[rt] = rook;
      a ^= Z1[rook * 128 + rf] ^ Z1[rook * 128 + rt]; c ^= Z2[rook * 128 + rf] ^ Z2[rook * 128 + rt];
    }
    if ((pc & 7) === KING) this.kings[us >> 3] = to;
    this.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
    this.ep = fl & F_DOUBLE ? (from + to) >> 1 : -1;
    if (this.ep >= 0) { a ^= EP1[this.ep & 7]; c ^= EP2[this.ep & 7]; }
    a ^= CAS1[this.castling] ^ SIDE1; c ^= CAS2[this.castling] ^ SIDE2;
    this.h1 = a; this.h2 = c;
    this.half = cap || (pc & 7) === PAWN ? 0 : this.half + 1;
    if (us === BLACK) this.full++;
    this.side = us ^ 8;
    this.keys1.push(a); this.keys2.push(c);
  }
  unmake() {
    const u = this.stack.pop(), b = this.board;
    this.keys1.pop(); this.keys2.pop();
    this.side ^= 8;
    const us = this.side;
    if (u.m === 0) { this.ep = u.ep; this.h1 = u.h1; this.h2 = u.h2; return; }  // null move
    const m = u.m, from = mFrom(m), to = mTo(m), fl = mFlags(m);
    const pc = mPromo(m) ? PAWN | us : b[to];
    b[from] = pc; b[to] = 0;
    if (fl & F_EP) b[to + (us === WHITE ? -16 : 16)] = u.cap; else b[to] = u.cap;
    if (fl & F_CASTLE) { const [rf, rt] = to > from ? [from + 3, from + 1] : [from - 4, from - 1]; b[rf] = ROOK | us; b[rt] = 0; }
    if ((pc & 7) === KING) this.kings[us >> 3] = from;
    this.castling = u.castling; this.ep = u.ep; this.half = u.half; this.h1 = u.h1; this.h2 = u.h2;
    if (us === BLACK) this.full--;
  }
  makeNull() {
    this.stack.push({ m: 0, ep: this.ep, h1: this.h1, h2: this.h2 });
    if (this.ep >= 0) { this.h1 ^= EP1[this.ep & 7]; this.h2 ^= EP2[this.ep & 7]; }
    this.ep = -1; this.h1 ^= SIDE1; this.h2 ^= SIDE2; this.side ^= 8;
    this.keys1.push(this.h1); this.keys2.push(this.h2);
  }

  repeated(times = 2) {  // has this exact position occurred `times` times (including now)?
    const k1 = this.keys1, k2 = this.keys2, n = k1.length - 1;
    let seen = 1;
    for (let i = n - 2; i >= 0 && i >= n - this.half; i -= 2) if (k1[i] === this.h1 && k2[i] === this.h2 && ++seen >= times) return true;
    return false;
  }
  insufficient() {
    let minors = 0;
    const bishops = [];
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const t = this.board[sq] & 7;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      if (t === KNIGHT || t === BISHOP) { minors++; if (t === BISHOP) bishops.push(((sq >> 4) + (sq & 7)) & 1); }
    }
    return minors <= 1 || (minors === bishops.length && bishops.every(x => x === bishops[0]));
  }
  result() {
    const legal = this.moves();
    if (!legal.length) return this.inCheck() ? { over: true, reason: "checkmate", winner: this.side ? "white" : "black" } : { over: true, reason: "stalemate", winner: null };
    if (this.half >= 100) return { over: true, reason: "the 50-move rule", winner: null };
    if (this.repeated(3)) return { over: true, reason: "threefold repetition", winner: null };
    if (this.insufficient()) return { over: true, reason: "insufficient material", winner: null };
    return { over: false };
  }

  uci(m) { return sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? "nbrq"[mPromo(m) - 2] : ""); }
  fromUci(s) { return this.moves().find(m => this.uci(m) === s) || 0; }
  san(m, legal = this.moves()) {
    const from = mFrom(m), to = mTo(m), pc = this.board[from], t = pc & 7, fl = mFlags(m);
    let s;
    if (fl & F_CASTLE) s = to > from ? "O-O" : "O-O-O";
    else if (t === PAWN) s = (fl & F_CAP ? "abcdefgh"[from & 7] + "x" : "") + sqName(to) + (mPromo(m) ? "=" + "NBRQ"[mPromo(m) - 2] : "");
    else {
      s = " PNBRQK"[t];
      const rivals = legal.filter(o => o !== m && mTo(o) === to && this.board[mFrom(o)] === pc);
      if (rivals.length) {
        const sameFile = rivals.some(o => (mFrom(o) & 7) === (from & 7)), sameRank = rivals.some(o => mFrom(o) >> 4 === from >> 4);
        s += !sameFile ? "abcdefgh"[from & 7] : !sameRank ? (from >> 4) + 1 : sqName(from);
      }
      s += (fl & F_CAP ? "x" : "") + sqName(to);
    }
    this.make(m);
    const check = this.inCheck(), mate = check && !this.moves().length;
    this.unmake();
    return s + (mate ? "#" : check ? "+" : "");
  }
  fromSan(s) {
    const clean = s.replace(/[+#?!]/g, "").replace(/^0-0-0$/, "O-O-O").replace(/^0-0$/, "O-O");
    const legal = this.moves();
    return legal.find(m => this.san(m, legal).replace(/[+#]/g, "") === clean) || 0;
  }
}

// ------------------------------------------------------------ evaluation

// Piece-square tables from the "Simplified Evaluation Function" (Michniewski), written from White's side, rank 8 first.
const PST = [null,
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
];
const KING_END = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
const PASSED = [0, 5, 10, 20, 35, 60, 100, 0];

function evaluate(pos) {  // centipawns from the side to move's point of view
  const b = pos.board, mg = [0, 0], eg = [0, 0], bishops = [0, 0];
  const wMin = new Int8Array(8).fill(8), bMax = new Int8Array(8).fill(-1), pawnsOn = [new Int8Array(8), new Int8Array(8)];
  let phase = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const p = b[sq];
    if (!p) continue;
    const c = p >> 3, t = p & 7, r = sq >> 4, f = sq & 7;
    const idx = c ? r * 8 + f : (7 - r) * 8 + f;
    phase += PHASE[t];
    if (t === KING) { mg[c] += PST[KING][idx]; eg[c] += KING_END[idx]; continue; }
    const v = VALUE[t] + PST[t][idx];
    mg[c] += v; eg[c] += v;
    if (t === BISHOP) bishops[c]++;
    if (t === PAWN) { pawnsOn[c][f]++; if (c) bMax[f] = Math.max(bMax[f], r); else wMin[f] = Math.min(wMin[f], r); }
  }
  for (let sq = 0; sq < 128; sq++) {  // pawn structure: passed and isolated pawns
    if (sq & 0x88) { sq += 7; continue; }
    const p = b[sq];
    if ((p & 7) !== PAWN) continue;
    const c = p >> 3, r = sq >> 4, f = sq & 7, own = pawnsOn[c];
    let passed = true;
    for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff++) if (c ? wMin[ff] < r : bMax[ff] > r) { passed = false; break; }
    if (passed) { const rel = c ? 7 - r : r; mg[c] += PASSED[rel] >> 1; eg[c] += PASSED[rel]; }
    if ((f === 0 || !own[f - 1]) && (f === 7 || !own[f + 1])) { mg[c] -= 10; eg[c] -= 15; }
  }
  for (let c = 0; c < 2; c++) {
    for (let f = 0; f < 8; f++) if (pawnsOn[c][f] > 1) { mg[c] -= 12 * (pawnsOn[c][f] - 1); eg[c] -= 18 * (pawnsOn[c][f] - 1); }
    if (bishops[c] >= 2) { mg[c] += 30; eg[c] += 40; }
  }
  const ph = Math.min(phase, 24);
  const score = Math.round(((mg[0] - mg[1]) * ph + (eg[0] - eg[1]) * (24 - ph)) / 24);
  return (pos.side ? -score : score) + 10;  // +10 for having the move
}

// ------------------------------------------------------------ search

const MATE = 30000, INF = 32000, TT_BITS = 20, TT_MASK = (1 << TT_BITS) - 1;
const EXACT = 1, LOWER = 2, UPPER = 3;
const ttKey = new Int32Array(1 << TT_BITS), ttMove = new Int32Array(1 << TT_BITS), ttScore = new Int16Array(1 << TT_BITS);
const ttDepth = new Int8Array(1 << TT_BITS), ttFlag = new Int8Array(1 << TT_BITS);
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function search(pos, { ms = 1000, depth: maxDepth = 64, noise = 0, onInfo } = {}) {
  const killers = Array.from({ length: 128 }, () => [0, 0]), history = new Int32Array(16 * 128);
  const t0 = now(), deadline = t0 + ms;
  let nodes = 0, stop = false, rootBest = 0, rootScore = 0, done = 0;
  const legal = pos.moves();
  if (!legal.length) return null;

  const nonPawn = side => { for (let sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } const p = pos.board[sq]; if (p && (p & 8) === side && (p & 7) > PAWN && (p & 7) < KING) return true; } return false; };
  const orderScore = (m, tt, ply) => {
    if (m === tt) return 1e7;
    const fl = mFlags(m);
    if (fl & F_CAP) { const victim = fl & F_EP ? PAWN : pos.board[mTo(m)] & 7; return 1e6 + VALUE[victim] * 10 - VALUE[pos.board[mFrom(m)] & 7] / 10; }
    if (mPromo(m)) return 9e5 + VALUE[mPromo(m)];
    if (m === killers[ply][0]) return 8e5;
    if (m === killers[ply][1]) return 7e5;
    return history[pos.board[mFrom(m)] * 128 + mTo(m)];
  };
  const sorted = (list, tt, ply) => list.map(m => [orderScore(m, tt, ply), m]).sort((a, b) => b[0] - a[0]).map(x => x[1]);

  function quiesce(alpha, beta, ply) {
    if ((++nodes & 2047) === 0 && now() > deadline) stop = true;
    if (stop) return 0;
    let stand = evaluate(pos);
    if (noise) stand += Math.round((Math.random() - 0.5) * noise);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (ply > 100) return stand;
    for (const m of sorted(pos.gen([], true), 0, Math.min(ply, 127))) {
      pos.make(m);
      if (pos.attacked(pos.kings[(pos.side ^ 8) >> 3], pos.side)) { pos.unmake(); continue; }
      const score = -quiesce(-beta, -alpha, ply + 1);
      pos.unmake();
      if (stop) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(depth, alpha, beta, ply, allowNull) {
    if ((++nodes & 2047) === 0 && now() > deadline) stop = true;
    if (stop) return 0;
    if (ply && (pos.half >= 100 || pos.repeated(2))) return 0;
    if (ply >= 120) return evaluate(pos);
    const check = pos.inCheck();
    if (check) depth++;
    if (depth <= 0) return quiesce(alpha, beta, ply);
    const i = pos.h1 & TT_MASK;
    let tmove = 0;
    if (ttKey[i] === pos.h2) {
      tmove = ttMove[i];
      if (ply && ttDepth[i] >= depth) {
        let s = ttScore[i];
        if (s > MATE - 200) s -= ply; else if (s < -MATE + 200) s += ply;
        if (ttFlag[i] === EXACT || (ttFlag[i] === LOWER && s >= beta) || (ttFlag[i] === UPPER && s <= alpha)) return s;
      }
    }
    if (allowNull && !check && ply && depth >= 3 && beta < MATE - 200 && nonPawn(pos.side) && evaluate(pos) >= beta) {
      pos.makeNull();
      const s = -negamax(depth - 3, -beta, -beta + 1, ply + 1, false);
      pos.unmake();
      if (stop) return 0;
      if (s >= beta) return beta;
    }
    const origAlpha = alpha, kp = Math.min(ply, 127);
    let best = -INF, bestMove = 0, played = 0;
    for (const m of sorted(pos.gen([]), tmove, kp)) {
      pos.make(m);
      if (pos.attacked(pos.kings[(pos.side ^ 8) >> 3], pos.side)) { pos.unmake(); continue; }
      played++;
      const quiet = !(mFlags(m) & F_CAP) && !mPromo(m);
      let score;
      if (played === 1) score = -negamax(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        const reduce = depth >= 3 && played > 4 && quiet && !check && !pos.inCheck() ? 1 + (played > 12 && depth > 5 ? 1 : 0) : 0;
        score = -negamax(depth - 1 - reduce, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && !stop && (reduce || score < beta)) score = -negamax(depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmake();
      if (stop) return 0;
      if (score > best) {
        best = score; bestMove = m;
        if (!ply) { rootBest = m; rootScore = score; }
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (quiet) { if (killers[kp][0] !== m) { killers[kp][1] = killers[kp][0]; killers[kp][0] = m; } history[pos.board[mFrom(m)] * 128 + mTo(m)] += depth * depth; }
            break;
          }
        }
      }
    }
    if (!played) return check ? -MATE + ply : 0;
    let store = best;
    if (store > MATE - 200) store += ply; else if (store < -MATE + 200) store -= ply;
    ttKey[i] = pos.h2; ttMove[i] = bestMove; ttScore[i] = store; ttDepth[i] = depth;
    ttFlag[i] = best <= origAlpha ? UPPER : best >= beta ? LOWER : EXACT;
    return best;
  }

  function pv(max) {
    const line = [];
    let made = 0;
    for (let k = 0; k < max; k++) {
      const i = pos.h1 & TT_MASK;
      if (ttKey[i] !== pos.h2 || !ttMove[i]) break;
      const m = ttMove[i];
      if (!pos.moves().includes(m)) break;
      line.push(pos.uci(m)); pos.make(m); made++;
      if (pos.repeated(2)) break;
    }
    while (made--) pos.unmake();
    return line;
  }

  let committed = legal[0], committedScore = 0;
  for (let d = 1; d <= maxDepth; d++) {
    const score = negamax(d, -INF, INF, 0, false);
    if (stop && d > 1) {  // keep a move from the unfinished iteration only if it already beat the old best
      if (rootBest && rootScore > committedScore) committed = rootBest;
      break;
    }
    committed = rootBest || committed; committedScore = score; done = d;
    const elapsed = now() - t0;
    if (onInfo) onInfo({ depth: d, score, pv: pv(d + 4), nodes, ms: Math.round(elapsed) });
    if (Math.abs(score) > MATE - 200 && d >= 4) break;  // a forced mate is already found
    if (elapsed > ms * 0.55) break;  // the next depth would likely not finish in time
  }
  return { move: pos.uci(committed), score: committedScore, depth: done, pv: pv(done + 4), nodes, ms: Math.round(now() - t0) };
}

function perft(pos, depth) {
  if (!depth) return 1;
  let n = 0;
  for (const m of pos.gen([])) {
    pos.make(m);
    if (!pos.attacked(pos.kings[(pos.side ^ 8) >> 3], pos.side)) n += perft(pos, depth - 1);
    pos.unmake();
  }
  return n;
}

const API = { Position, search, evaluate, perft, START, MATE, sqName, sqParse, mFrom, mTo, mPromo, mFlags, F_CAP, F_CASTLE, F_EP };
if (typeof module !== "undefined" && module.exports) module.exports = API; else root.GambitEngine = API;

// ------------------------------------------------------------ tests: node engine.js --test

if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module && process.argv.includes("--test")) {
  const assert = require("assert");
  const t0 = Date.now();
  // perft: exact counts of legal move sequences, the standard proof that move generation is right
  const cases = [
    [START, [20, 400, 8902, 197281]],
    ["r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862]],
    ["8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812, 43238]],
    ["r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467]],
    ["rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486, 62379]],
  ];
  for (const [fen, counts] of cases) {
    const p = new Position(fen);
    counts.forEach((n, i) => assert.strictEqual(perft(p, i + 1), n, `perft ${i + 1} of ${fen}`));
    assert.strictEqual(p.fen(), fen, "make/unmake must restore the position exactly");
    const [h1, h2] = p.computeHash(); assert.ok(h1 === p.h1 && h2 === p.h2, "incremental hash matches");
  }
  // notation
  const p = new Position();
  assert.strictEqual(p.san(p.fromUci("e2e4")), "e4"); assert.strictEqual(p.san(p.fromUci("g1f3")), "Nf3");
  const r = new Position("1k6/8/8/4K3/8/8/8/R6R w - - 0 1"); assert.strictEqual(r.san(r.fromUci("a1d1")), "Rad1");
  const kiwi = new Position(cases[1][0]); assert.strictEqual(kiwi.san(kiwi.fromUci("e1g1")), "O-O"); assert.strictEqual(kiwi.san(kiwi.fromUci("e5f7")), "Nxf7");
  assert.strictEqual(kiwi.uci(kiwi.fromSan("Nxf7")), "e5f7");
  // fool's mate: checkmate detection and the # suffix
  const f = new Position();
  for (const u of ["f2f3", "e7e5", "g2g4"]) f.make(f.fromUci(u));
  const qh4 = f.fromUci("d8h4"); assert.strictEqual(f.san(qh4), "Qh4#"); f.make(qh4);
  assert.deepStrictEqual(f.result(), { over: true, reason: "checkmate", winner: "black" });
  assert.strictEqual(new Position("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").result().reason, "stalemate");
  assert.strictEqual(new Position("8/8/4k3/8/8/2B5/4K3/8 w - - 0 1").result().reason, "insufficient material");
  // threefold repetition: both knights out and back twice
  const rep = new Position();
  for (let i = 0; i < 2; i++) for (const u of ["g1f3", "g8f6", "f3g1", "f6g8"]) rep.make(rep.fromUci(u));
  assert.strictEqual(rep.result().reason, "threefold repetition");
  // search: mate in one, a hanging queen, and a mate in two that needs a sacrifice
  const m1 = search(new Position("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"), { ms: 500 });
  assert.strictEqual(m1.move, "a1a8"); assert.ok(m1.score > MATE - 10);
  const hang = search(new Position("rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1"), { ms: 600 });
  assert.strictEqual(hang.move, "c1g5", "takes the free queen");
  const m2 = search(new Position("r5k1/5ppp/8/8/8/8/1R3PPP/1R4K1 w - - 0 1"), { ms: 1500 });
  assert.ok(["b2b8", "b1b8"].includes(m2.move) && m2.score > MATE - 10, "sees the back-rank mate in two: " + JSON.stringify(m2));
  const speed = search(new Position(), { ms: 1000 });
  console.log(`engine tests passed in ${((Date.now() - t0) / 1000).toFixed(1)} s (start position: depth ${speed.depth} in 1 s, ${Math.round(speed.nodes / speed.ms)}k nodes/s)`);
}
})(typeof window !== "undefined" ? window : globalThis);
