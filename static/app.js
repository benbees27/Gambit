"use strict";
// Gambit UI: board with click and drag moves, promotion picker, engine in a worker, eval bar, move list review, hints, PGN.

const E = window.GambitEngine;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ------------------------------------------------------------ pieces (drawn for Gambit, 45x45)

const PIECE = {
  1: `<path d="M17.5 34c.8-5.5 2.6-9.4 3.3-12.4h3.4c.7 3 2.5 6.9 3.3 12.4z"/><ellipse cx="22.5" cy="20.6" rx="6.4" ry="2.1"/><circle cx="22.5" cy="13.4" r="5.2"/><rect x="12" y="34" width="21" height="5.5" rx="2.2"/>`,
  2: `<path d="M14 38.5c-.3-3.6 1-6.4 3-8.6 2.4-2.6 4.7-4.9 4.4-8.6-1.4 1.3-3.2 1.7-5.1 2.6-1.6.8-2.8 2.3-4.6 2.3-2 0-3.2-1.6-2.5-3.6l3.6-6.4c1.6-3.9 4.3-6.4 7.6-7.6l2-3.6 2.1 3.2c3.3.8 5.6 3.6 4.8 7.9-.7 3.3-1 5.2 1.3 8.4 2.6 3.8 3.5 8.4 2.9 14z"/>
      <rect x="11" y="36.5" width="23" height="3.5" rx="1.7"/><circle class="d" cx="19.2" cy="12.8" r="1.25"/><path class="d f" d="M27.6 15.4c-1.3 3-1 6.2.6 9.2"/>`,
  3: `<rect x="17.5" y="27" width="10" height="5" rx="1"/><ellipse cx="22.5" cy="32.2" rx="8.2" ry="2.6"/><path d="M22.5 7.8c-6.2 5.4-8.6 12.4-6 18.2 1.3 2.6 10.7 2.6 12 0 2.6-5.8.2-12.8-6-18.2z"/>
      <circle cx="22.5" cy="6.3" r="2.3"/><rect x="11" y="34.5" width="23" height="5.5" rx="2.2"/><path class="d f" d="M25.6 13.4l-4.6 6.4"/>`,
  4: `<rect x="10" y="35" width="25" height="5" rx="1.6"/><rect x="13" y="31" width="19" height="4" rx="1"/><path d="M15 31l1.2-14h12.6L30 31z"/>
      <path d="M13 17v-7h4v3h3.8v-3h3.4v3H28v-3h4v7z"/><path class="d f" d="M16.2 17h12.6M15.6 25h13.8"/>`,
  5: `<path d="M12 34 9 15l6.5 10L17 12l2.8 12 2.7-14 2.7 14L28 12l1.5 13L36 15l-3 19z"/><circle cx="9" cy="13.4" r="2.1"/><circle cx="17" cy="10.4" r="2.1"/><circle cx="22.5" cy="8.4" r="2.1"/>
      <circle cx="28" cy="10.4" r="2.1"/><circle cx="36" cy="13.4" r="2.1"/><rect x="10" y="34" width="25" height="6" rx="2.2"/><path class="d f" d="M12.7 30h19.6"/>`,
  6: `<path d="M12 34c-1-7-3-12.4.4-15.4 3.2-2.8 7.2-.8 10.1 4 2.9-4.8 6.9-6.8 10.1-4 3.4 3 1.4 8.4.4 15.4z"/><path d="M22.5 23c-2.6-3.6-2.6-6.6 0-8.8 2.6 2.2 2.6 5.2 0 8.8z"/>
      <path class="f" d="M22.5 5.5V13M19.4 8.8h6.2" stroke-width="2"/><rect x="10" y="34" width="25" height="6" rx="2.2"/><path class="d f" d="M12.6 30h19.8"/>`,
};
function pieceSVG(p) {
  const white = !(p & 8), t = p & 7;
  const fill = white ? "#f6f2ea" : "#2b2925", line = white ? "#24211d" : "#11100e", detail = white ? "#24211d" : "#d8d1c4";
  return `<svg viewBox="0 0 45 45" aria-hidden="true"><style>.x${p} path,.x${p} rect,.x${p} circle,.x${p} ellipse{fill:${fill};stroke:${line};stroke-width:1.5;stroke-linejoin:round;stroke-linecap:round}
    .x${p} .f{fill:none}.x${p} .d{stroke:${detail}}.x${p} circle.d{fill:${detail};stroke:none}</style><g class="x${p}">${PIECE[t]}</g></svg>`;
}
const NAMES = { 1: "pawn", 2: "knight", 3: "bishop", 4: "rook", 5: "queen", 6: "king" };
const ICON = {
  start: '<path d="M6 5v14M18 6l-8 6 8 6z"/>', back: '<path d="M15 6l-6 6 6 6"/>', fwd: '<path d="M9 6l6 6-6 6"/>', end: '<path d="M18 5v14M6 6l8 6-8 6z"/>',
  flip: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
};
const icon = (n, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

const LEVELS = { 1: { depth: 1, ms: 400, noise: 320, name: "Beginner" }, 2: { depth: 2, ms: 500, noise: 140, name: "Casual" },
                 3: { depth: 4, ms: 700, noise: 30, name: "Club" }, 4: { ms: 1500, name: "Strong" }, 5: { ms: 4000, name: "Maximum" } };

const S = { start: E.START, moves: [], sans: [], human: "w", level: 3, flipped: false, view: null, sel: null, hint: null, thinking: false,
            info: null, evalWhite: 0, worker: null, job: 0, game: null, drag: null };

let toastT;
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200); }

// ------------------------------------------------------------ game state

function rebuild() {
  S.game = new E.Position(S.start);
  S.sans = [];
  for (const u of S.moves) { const m = S.game.fromUci(u); S.sans.push(S.game.san(m)); S.game.make(m); }
}
function shown() {  // the position on the board: the live game, or a reviewed earlier move
  if (S.view === null) return S.game;
  const p = new E.Position(S.start);
  for (const u of S.moves.slice(0, S.view)) p.make(p.fromUci(u));
  return p;
}
const humanToMove = () => (S.game.side ? "b" : "w") === S.human;
function save() { localStorage.setItem("gambit.game", JSON.stringify({ start: S.start, moves: S.moves, human: S.human, level: S.level, flipped: S.flipped })); }

function play(uci) {
  const m = S.game.fromUci(uci);
  if (!m) return false;
  S.sans.push(S.game.san(m)); S.game.make(m); S.moves.push(uci);
  S.sel = null; S.hint = null; S.view = null;
  save(); render();
  const r = S.game.result();
  if (!r.over && !humanToMove()) think();
  return true;
}
function newWorker() { if (S.worker) S.worker.terminate(); S.worker = new Worker("/static/worker.js"); S.worker.onmessage = onEngine; S.thinking = false; }
function think(hintOnly = false) {
  const lvl = LEVELS[S.level], id = ++S.job;
  S.thinking = !hintOnly; S.hintJob = hintOnly ? id : 0;
  S.worker.postMessage({ id, fen: S.start, moves: S.moves, ms: hintOnly ? 1200 : lvl.ms, depth: hintOnly ? 64 : lvl.depth ?? 64, noise: hintOnly ? 0 : lvl.noise ?? 0 });
  renderStatus();
}
function onEngine({ data }) {
  if (data.id !== S.job) return;
  const side = S.game.side;  // scores are from the side to move
  const toWhite = sc => side ? -sc : sc;
  if (data.info) {
    S.info = { ...data.info, white: toWhite(data.info.score), fen: S.game.fen() };
    S.evalWhite = S.info.white; renderEval(); renderAnalysis();
    return;
  }
  const res = data.done;
  if (!res) return;
  S.info = { ...res, white: toWhite(res.score), fen: S.game.fen() };
  S.evalWhite = S.info.white;
  if (S.hintJob === data.id) { S.hint = res.move; S.hintJob = 0; render(); toast(`Gambit suggests ${S.game.san(S.game.fromUci(res.move))}`); return; }
  S.thinking = false;
  play(res.move);
}

// ------------------------------------------------------------ rendering

const fileOf = s => s & 7, rankOf = s => s >> 4;
function squareAt(row, col) { const rank = S.flipped ? row : 7 - row, file = S.flipped ? 7 - col : col; return rank * 16 + file; }
function render() { renderBoard(); renderPlayers(); renderMoves(); renderStatus(); renderEval(); renderAnalysis(); renderArrows(); renderNav(); }

function renderBoard() {
  const pos = shown(), b = pos.board;
  const lastIdx = (S.view ?? S.moves.length) - 1, last = lastIdx >= 0 ? S.moves[lastIdx] : null;
  const lastSq = last ? [E.sqParse(last.slice(0, 2)), E.sqParse(last.slice(2, 4))] : [];
  const checkSq = pos.inCheck() ? pos.kings[pos.side >> 3] : -1;
  const targets = new Map();
  if (S.sel !== null && S.view === null) for (const m of S.game.moves()) if (E.mFrom(m) === S.sel) targets.set(E.mTo(m), !!(E.mFlags(m) & E.F_CAP));
  let html = "";
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const sq = squareAt(row, col), light = (rankOf(sq) + fileOf(sq)) % 2 === 1, p = b[sq];
    const cls = ["sq", light ? "l" : "d", lastSq.includes(sq) ? "last" : "", S.sel === sq ? "sel" : "", sq === checkSq ? "check" : "",
                 targets.has(sq) ? "target" + (targets.get(sq) ? " cap" : "") : ""].join(" ");
    const coords = (col === 0 ? `<span class="coord r">${rankOf(sq) + 1}</span>` : "") + (row === 7 ? `<span class="coord f">${"abcdefgh"[fileOf(sq)]}</span>` : "");
    const label = `${E.sqName(sq)}${p ? `, ${p & 8 ? "black" : "white"} ${NAMES[p & 7]}` : ""}`;
    html += `<div class="${cls}" data-sq="${sq}" role="gridcell" aria-label="${label}">${coords}${p ? `<div class="pc" data-sq="${sq}">${pieceSVG(p)}</div>` : ""}</div>`;
  }
  const board = $("#board");
  board.innerHTML = html;
  board.classList.toggle("review", S.view !== null);
}
function material(pos) {
  const counts = { w: [0, 0, 0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0, 0, 0] };
  for (let sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } const p = pos.board[sq]; if (p) counts[p & 8 ? "b" : "w"][p & 7]++; }
  return counts;
}
function renderPlayers() {
  const pos = shown(), mat = material(pos), full = [0, 8, 2, 2, 2, 1, 1], val = [0, 1, 3, 3, 5, 9, 0];
  const score = c => [1, 2, 3, 4, 5].reduce((s, t) => s + mat[c][t] * val[t], 0);
  const diff = score("w") - score("b");
  const caps = c => {  // pieces this side has taken from the other
    const other = c === "w" ? "b" : "w";
    let h = "";
    for (const t of [5, 4, 3, 2, 1]) for (let i = 0; i < Math.max(0, full[t] - mat[other][t]); i++) h += pieceSVG(t | (other === "b" ? 8 : 0));
    const adv = c === "w" ? diff : -diff;
    return h + (adv > 0 ? `<span class="adv">+${adv}</span>` : "");
  };
  const lvl = LEVELS[S.level], turn = (pos.side ? "b" : "w");
  const card = c => `<span class="disc ${c}"></span><div class="who"><b>${c === S.human ? "You" : "Gambit"}</b><span>${c === S.human ? (c === "w" ? "White" : "Black") : `${lvl.name} · ${c === "w" ? "White" : "Black"}`}</span></div><div class="caps">${caps(c)}</div>`;
  const top = S.flipped ? "w" : "b", bottom = S.flipped ? "b" : "w";
  $("#pTop").innerHTML = card(top); $("#pBottom").innerHTML = card(bottom);
  $("#pTop").classList.toggle("turn", turn === top && !S.game.result().over);
  $("#pBottom").classList.toggle("turn", turn === bottom && !S.game.result().over);
}
function renderMoves() {
  const el = $("#moves"), cur = S.view ?? S.moves.length;
  if (!S.sans.length) { el.innerHTML = `<div class="empty">${humanToMove() ? "No moves yet" : "Gambit moves first"}</div>`; return; }
  const startBlack = S.start.split(" ")[1] === "b", fullStart = +S.start.split(" ")[5] || 1;
  let html = "", ply = 0, n = fullStart;
  if (startBlack) { html += `<span class="no">${n}.</span><span class="no" style="text-align:left">…</span><button data-ply="1" class="${cur === 1 ? "on" : ""}">${esc(S.sans[0])}</button>`; ply = 1; n++; }
  for (; ply < S.sans.length; ply += 2, n++) {
    html += `<span class="no">${n}.</span><button data-ply="${ply + 1}" class="${cur === ply + 1 ? "on" : ""}">${esc(S.sans[ply])}</button>`;
    html += S.sans[ply + 1] ? `<button data-ply="${ply + 2}" class="${cur === ply + 2 ? "on" : ""}">${esc(S.sans[ply + 1])}</button>` : "<span></span>";
  }
  el.innerHTML = html;
  el.querySelector(".on")?.scrollIntoView({ block: "nearest" });
}
function renderStatus() {
  const el = $("#status"), r = S.game.result();
  if (S.view !== null) { el.innerHTML = `Reviewing move ${Math.ceil(S.view / 2)} <button class="link" data-nav="end">Back to the game</button>`; return; }
  if (r.over) {
    const youWon = r.winner && r.winner[0] === S.human;
    el.innerHTML = `<span class="result">${r.reason === "checkmate" ? `Checkmate. ${youWon ? "You win" : "Gambit wins"}` : `Draw by ${r.reason}`}</span> <button class="link" id="again">New game</button>`;
    return;
  }
  if (S.thinking) { el.innerHTML = `<span class="dots"><i></i><i></i><i></i></span>Gambit is thinking${S.info?.depth ? `, depth ${S.info.depth}` : ""}`; return; }
  el.textContent = S.game.inCheck() ? "You're in check" : "Your move";
}
function scoreText(white) {
  if (Math.abs(white) > E.MATE - 300) { const n = Math.ceil((E.MATE - Math.abs(white)) / 2); return `${white > 0 ? "" : "-"}M${n}`; }
  return (white >= 0 ? "+" : "") + (white / 100).toFixed(1);
}
function renderEval() {
  const w = S.evalWhite, mate = Math.abs(w) > E.MATE - 300;
  const share = mate ? (w > 0 ? 100 : 0) : 50 + 50 * Math.tanh(w / 600);  // squash centipawns into the bar
  $("#evalFill").style.height = (S.flipped ? 100 - share : share) + "%";
  $("#evalFill").style.top = S.flipped ? "0" : ""; $("#evalFill").style.bottom = S.flipped ? "auto" : "0";
  const t = $("#evalText"), whiteAhead = w >= 0;
  t.textContent = scoreText(w).replace("+", "");
  t.className = "num " + ((whiteAhead !== S.flipped) ? "bottom" : "top");
}
function renderAnalysis() {
  const el = $("#analysis"), i = S.info;
  if (!i || S.view !== null) { el.className = "analysis idle"; el.textContent = S.view !== null ? "Analysis shows for the current position" : "Gambit's evaluation and best line appear here after its first move"; return; }
  const pos = new E.Position(i.fen), line = [];
  for (const u of (i.pv || []).slice(0, 8)) { const m = pos.fromUci(u); if (!m) break; line.push(pos.san(m)); pos.make(m); }
  el.className = "analysis";
  el.innerHTML = `<span class="score">${scoreText(i.white)}</span><span class="meta">depth ${i.depth} · ${(i.nodes / 1000).toFixed(0)}k positions · ${(i.nodes / Math.max(i.ms, 1)).toFixed(0)}k/s</span>
    <span class="pv" title="${esc(line.join(" "))}">${esc(line.join(" ")) || "–"}</span>`;
}
function renderArrows() {
  const svg = $("#arrows");
  if (!S.hint || S.view !== null) { svg.innerHTML = ""; return; }
  const c = sq => { const f = fileOf(sq), r = rankOf(sq), col = S.flipped ? 7 - f : f, row = S.flipped ? r : 7 - r; return [col * 100 + 50, row * 100 + 50]; };
  const [x1, y1] = c(E.sqParse(S.hint.slice(0, 2))), [x2, y2] = c(E.sqParse(S.hint.slice(2, 4)));
  const ang = Math.atan2(y2 - y1, x2 - x1), ex = x2 - Math.cos(ang) * 30, ey = y2 - Math.sin(ang) * 30;
  svg.innerHTML = `<defs><marker id="ah" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto"><path d="M0 0L10 5L0 10z" fill="#d9a441"/></marker></defs>
    <line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="#d9a441" stroke-width="14" stroke-linecap="round" opacity="0.85" marker-end="url(#ah)"/>`;
}
function renderNav() {
  const cur = S.view ?? S.moves.length;
  $$("[data-nav]", $(".nav")).forEach(b => { b.disabled = (b.dataset.nav === "start" || b.dataset.nav === "back") ? cur === 0 : S.view === null; });
  $("#undoBtn").disabled = !S.moves.length;
  $("#hintBtn").disabled = !humanToMove() || S.game.result().over || S.view !== null;
}

// ------------------------------------------------------------ input: click and drag

function tryMove(from, to) {
  const cands = S.game.moves().filter(m => E.mFrom(m) === from && E.mTo(m) === to);
  if (!cands.length) return false;
  if (cands.length > 1) { askPromotion(from, to); return true; }
  play(S.game.uci(cands[0]));
  return true;
}
function askPromotion(from, to) {
  const el = $("#promo"), white = !S.game.side, f = fileOf(to), col = S.flipped ? 7 - f : f, sqPx = $("#board").offsetWidth / 8;
  const topSide = (rankOf(to) === 7) !== S.flipped;
  el.innerHTML = [5, 4, 3, 2].map(t => `<button data-t="${"nbrq"[t - 2]}" title="${NAMES[t]}">${pieceSVG(t | (white ? 0 : 8))}</button>`).join("");
  Object.assign(el.style, { left: col * sqPx + "px", top: topSide ? "0" : "auto", bottom: topSide ? "auto" : "0" });
  if (!topSide) el.style.flexDirection = "column-reverse"; else el.style.flexDirection = "column";
  el.hidden = false;
  el.onclick = e => { const b = e.target.closest("button"); if (!b) return; el.hidden = true; play(E.sqName(from) + E.sqName(to) + b.dataset.t); };
}
const board = $("#board");
board.addEventListener("pointerdown", e => {
  if (S.view !== null || S.thinking || !humanToMove() || S.game.result().over) return;
  $("#promo").hidden = true;
  const cell = e.target.closest(".sq"); if (!cell) return;
  const sq = +cell.dataset.sq, p = S.game.board[sq], mine = p && ((p & 8) ? "b" : "w") === S.human;
  if (S.sel !== null && S.sel !== sq && !mine) { const from = S.sel; S.sel = null; if (!tryMove(from, sq)) renderBoard(); return; }
  if (!mine) { S.sel = null; renderBoard(); return; }
  S.sel = sq; renderBoard();
  const pc = $(`.pc[data-sq="${sq}"]`); if (!pc) return;
  const ghost = pc.cloneNode(true); ghost.classList.add("dragging"); document.body.appendChild(ghost);
  ghost.style.left = e.clientX + "px"; ghost.style.top = e.clientY + "px"; pc.classList.add("ghost");
  S.drag = { from: sq, ghost, moved: false, x: e.clientX, y: e.clientY };
  board.setPointerCapture(e.pointerId);
});
board.addEventListener("pointermove", e => {
  const d = S.drag; if (!d) return;
  d.moved ||= Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4;
  d.ghost.style.left = e.clientX + "px"; d.ghost.style.top = e.clientY + "px";
  $$(".sq.hover").forEach(x => x.classList.remove("hover"));
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".sq");
  if (over && d.moved) over.classList.add("hover");
});
board.addEventListener("pointerup", e => {
  const d = S.drag; if (!d) return;
  S.drag = null; d.ghost.remove();
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".sq");
  if (d.moved && over && +over.dataset.sq !== d.from) { S.sel = null; if (!tryMove(d.from, +over.dataset.sq)) renderBoard(); }
  else renderBoard();  // a click: keep the piece selected and show its moves
});

// ------------------------------------------------------------ controls

function go(view) {
  const n = S.moves.length;
  S.view = view === null || view >= n ? null : Math.max(0, view);
  S.sel = null; $("#promo").hidden = true; render();
}
document.addEventListener("click", e => {
  const nav = e.target.closest("[data-nav]");
  if (nav) {
    const cur = S.view ?? S.moves.length;
    go({ start: 0, back: cur - 1, fwd: cur + 1, end: null }[nav.dataset.nav]);
  }
  const ply = e.target.closest("[data-ply]"); if (ply) go(+ply.dataset.ply);
  if (e.target.id === "again") $("#newGame").click();
});
function undo() {
  if (!S.moves.length) return;
  newWorker();
  S.moves.pop(); rebuild();
  while (S.moves.length && !humanToMove()) { S.moves.pop(); rebuild(); }  // take back Gambit's reply too
  S.view = null; S.sel = null; S.hint = null; S.info = null; save(); render();
  if (!humanToMove() && !S.game.result().over) think();
}
$("#undoBtn").addEventListener("click", undo);
$("#hintBtn").addEventListener("click", () => { if (humanToMove()) { toast("Looking for a good move"); think(true); } });
$("#flipBtn").addEventListener("click", () => { S.flipped = !S.flipped; save(); render(); });
$("#level").addEventListener("change", e => { S.level = +e.target.value; save(); renderPlayers(); });
function startGame(side, fen = E.START) {
  newWorker();
  S.human = side === "r" ? (Math.random() < 0.5 ? "w" : "b") : side;
  S.start = fen; S.moves = []; S.view = null; S.sel = null; S.hint = null; S.info = null; S.evalWhite = 0; S.flipped = S.human === "b";
  rebuild(); save(); render();
  if (!humanToMove()) think();
}
$("#newGame").addEventListener("click", () => { $("#newDialog").hidden = false; });
$("#newCancel").addEventListener("click", () => { $("#newDialog").hidden = true; });
$("#newDialog").addEventListener("click", e => {
  const b = e.target.closest("[data-side]"); if (b) { $("#newDialog").hidden = true; startGame(b.dataset.side); }
  else if (e.target.id === "newDialog") $("#newDialog").hidden = true;
});
$("#fenLoad").addEventListener("click", () => {
  const fen = $("#fenIn").value.trim();
  try { new E.Position(fen); } catch (err) { toast(err.message); return; }
  startGame(fen.split(" ")[1] === "b" ? "b" : "w", fen); toast("Position loaded. You move first");
});
async function copy(text, what) { try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { prompt(`Copy the ${what}:`, text); } }
$("#copyFen").addEventListener("click", () => copy(shown().fen(), "FEN"));
$("#copyPgn").addEventListener("click", () => {
  const r = S.game.result(), res = !r.over ? "*" : r.winner === "white" ? "1-0" : r.winner === "black" ? "0-1" : "1/2-1/2";
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, ".");
  const tags = [["Event", "Casual game"], ["Site", "Gambit"], ["Date", date], ["White", S.human === "w" ? "You" : `Gambit (${LEVELS[S.level].name})`],
                ["Black", S.human === "b" ? "You" : `Gambit (${LEVELS[S.level].name})`], ["Result", res]];
  if (S.start !== E.START) tags.push(["SetUp", "1"], ["FEN", S.start]);
  let body = "", n = +S.start.split(" ")[5] || 1, black = S.start.split(" ")[1] === "b";
  S.sans.forEach((s, i) => { if (!black) body += `${n}. `; else if (i === 0) body += `${n}... `; body += s + " "; if (black) n++; black = !black; });
  copy(tags.map(([k, v]) => `[${k} "${v}"]`).join("\n") + "\n\n" + body + res, "PGN");
});
document.addEventListener("keydown", e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const cur = S.view ?? S.moves.length;
  if (e.key === "ArrowLeft") { e.preventDefault(); go(cur - 1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); go(cur + 1); }
  else if (e.key === "f") $("#flipBtn").click();
  else if (e.key === "h") $("#hintBtn").click();
  else if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); undo(); }
  else if (e.key === "Escape") { S.sel = null; $("#promo").hidden = true; $("#newDialog").hidden = true; renderBoard(); }
});

// ------------------------------------------------------------ boot

$("#brandMark").innerHTML = pieceSVG(2).replace("<svg", '<svg width="22" height="22"');
$$("[data-nav]", $(".nav")).forEach(b => { b.innerHTML = icon(b.dataset.nav); });
$("#flipBtn").innerHTML = icon("flip");
$$(".side").forEach(b => {
  const s = b.dataset.side;
  const art = s === "r" ? `<span style="display:flex;height:56px;align-items:center">${pieceSVG(6).replace("<svg", '<svg style="width:34px;height:34px"')}${pieceSVG(14).replace("<svg", '<svg style="width:34px;height:34px"')}</span>`
                        : pieceSVG(s === "w" ? 6 : 14);
  b.innerHTML = art + `<span>${{ w: "White", b: "Black", r: "Random" }[s]}</span>`;
});
try {
  const saved = JSON.parse(localStorage.getItem("gambit.game") || "null");
  if (saved) Object.assign(S, { start: saved.start, moves: saved.moves, human: saved.human, level: saved.level, flipped: saved.flipped });
  rebuild();
} catch { S.start = E.START; S.moves = []; rebuild(); }
$("#level").value = S.level;
newWorker(); render();
if (!humanToMove() && !S.game.result().over) think();
