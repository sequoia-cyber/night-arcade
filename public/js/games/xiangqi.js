'use strict';

(function () {
  const U = App.util;
  const LABELS = {
    0: { K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵' },
    1: { K: '将', A: '士', B: '象', N: '马', R: '车', C: '炮', P: '卒' }
  };
  const VALUE = { K: 100000, R: 900, C: 500, N: 450, A: 200, B: 200, P: 100 };

  const idx = (r, c) => r * 9 + c;
  const rowOf = (i) => Math.floor(i / 9);
  const colOf = (i) => i % 9;

  function inPalace(side, r, c) {
    return c >= 3 && c <= 5 && (side === 1 ? r <= 2 : r >= 7);
  }
  function crossed(side, r) { return side === 0 ? r <= 4 : r >= 5; }
  function other(side) { return 1 - side; }

  function createState() {
    const board = Array(90).fill(null);
    const back = ['R', 'N', 'B', 'A', 'K', 'A', 'B', 'N', 'R'];
    let id = 0;
    const put = (r, c, side, type) => { board[idx(r, c)] = { side, type, id: id++ }; };
    back.forEach((t, c) => { put(0, c, 1, t); put(9, c, 0, t); });
    put(2, 1, 1, 'C'); put(2, 7, 1, 'C');
    put(7, 1, 0, 'C'); put(7, 7, 0, 'C');
    [0, 2, 4, 6, 8].forEach((c) => { put(3, c, 1, 'P'); put(6, c, 0, 'P'); });
    return { board, turn: 0, winner: null };
  }

  function currentSeat(state) { return state.turn; }
  function isOver(state) { return state.winner === null ? null : state.winner; }

  function pseudoMoves(state, i) {
    const p = state.board[i];
    if (!p) return [];
    const r = rowOf(i), c = colOf(i), out = [];
    const add = (rr, cc) => {
      if (rr < 0 || rr > 9 || cc < 0 || cc > 8) return;
      const t = state.board[idx(rr, cc)];
      if (!t || t.side !== p.side) out.push(idx(rr, cc));
    };

    if (p.type === 'R' || p.type === 'C') {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      dirs.forEach(([dr, dc]) => {
        let rr = r + dr, cc = c + dc, screen = 0;
        while (rr >= 0 && rr <= 9 && cc >= 0 && cc <= 8) {
          const t = state.board[idx(rr, cc)];
          if (!t) {
            if (p.type === 'C' && screen === 0) out.push(idx(rr, cc));
            if (p.type === 'R') out.push(idx(rr, cc));
          } else {
            if (p.type === 'R') { if (t.side !== p.side) out.push(idx(rr, cc)); break; }
            screen++;
            if (screen === 2) { if (t.side !== p.side) out.push(idx(rr, cc)); break; }
          }
          rr += dr; cc += dc;
        }
      });
    } else if (p.type === 'N') {
      [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]].forEach(([dr, dc]) => {
        const lr = Math.abs(dr) === 2 ? r + dr / 2 : r;
        const lc = Math.abs(dc) === 2 ? c + dc / 2 : c;
        if (!state.board[idx(lr, lc)]) add(r + dr, c + dc);
      });
    } else if (p.type === 'B') {
      [[2, 2], [2, -2], [-2, 2], [-2, -2]].forEach(([dr, dc]) => {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 9 || cc < 0 || cc > 8) return;
        if (!crossed(p.side, rr)) return;
        if (!state.board[idx(r + dr / 2, c + dc / 2)]) add(rr, cc);
      });
    } else if (p.type === 'A') {
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([dr, dc]) => {
        const rr = r + dr, cc = c + dc;
        if (inPalace(p.side, rr, cc)) add(rr, cc);
      });
    } else if (p.type === 'K') {
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
        const rr = r + dr, cc = c + dc;
        if (inPalace(p.side, rr, cc)) add(rr, cc);
      });
      const dir = p.side === 0 ? -1 : 1;
      for (let rr = r + dir; rr >= 0 && rr < 10; rr += dir) {
        const t = state.board[idx(rr, c)];
        if (!t) continue;
        if (t.type === 'K' && t.side !== p.side) out.push(idx(rr, c));
        break;
      }
    } else if (p.type === 'P') {
      const dr = p.side === 0 ? -1 : 1;
      add(r + dr, c);
      if (crossed(p.side, r)) { add(r, c - 1); add(r, c + 1); }
    }
    return out;
  }

  function makeMove(state, from, to) {
    const s = { board: state.board.slice(), turn: other(state.turn), winner: state.winner };
    const p = s.board[from];
    s.board[to] = p;
    s.board[from] = null;
    return s;
  }

  function findGeneral(state, side) {
    for (let i = 0; i < 90; i++) {
      const p = state.board[i];
      if (p && p.side === side && p.type === 'K') return i;
    }
    return -1;
  }

  function isInCheck(state, side) {
    const g = findGeneral(state, side);
    if (g < 0) return true;
    const c = colOf(g), gr = rowOf(g);
    for (const dir of [-1, 1]) {
      for (let r = gr + dir; r >= 0 && r < 10; r += dir) {
        const p = state.board[idx(r, c)];
        if (!p) continue;
        if (p.type === 'K' && p.side !== side) return true;
        break;
      }
    }
    for (let i = 0; i < 90; i++) {
      const p = state.board[i];
      if (!p || p.side === side) continue;
      if (pseudoMoves(state, i).includes(g)) return true;
    }
    return false;
  }

  function legalForPiece(state, i) {
    const p = state.board[i];
    if (!p || p.side !== state.turn) return [];
    return pseudoMoves(state, i).filter((to) => !isInCheck(makeMove(state, i, to), p.side));
  }

  function allLegalMoves(state, seat) {
    if (state.turn !== seat) return [];
    const out = [];
    for (let i = 0; i < 90; i++) {
      const p = state.board[i];
      if (!p || p.side !== seat) continue;
      legalForPiece(state, i).forEach((to) => out.push({ from: i, to }));
    }
    return out;
  }

  function terminal(state) {
    if (findGeneral(state, 0) < 0) return 1;
    if (findGeneral(state, 1) < 0) return 0;
    return null;
  }

  function applyAction(state, action) {
    if (action.seat !== state.turn) return { state, log: null };
    if (action.type === 'resign') {
      const s = U.clone(state);
      s.winner = other(action.seat);
      return { state: s, log: '玩家 ' + (action.seat + 1) + ' 认输' };
    }
    if (action.type !== 'move') return { state, log: null };
    if (!legalForPiece(state, action.from).includes(action.to)) return { state, log: null };

    const mover = state.board[action.from];
    const captured = state.board[action.to];
    const s = makeMove(state, action.from, action.to);
    const logs = [];
    logs.push((mover.side === 0 ? '红方' : '黑方') + LABELS[mover.side][mover.type] +
      ' (' + rowOf(action.from) + ',' + colOf(action.from) + ')→(' + rowOf(action.to) + ',' + colOf(action.to) + ')' +
      (captured ? ' 吃掉' + LABELS[captured.side][captured.type] : ''));

    const t = terminal(s);
    if (t !== null) s.winner = t;
    else if (!allLegalMoves(s, s.turn).length) {
      s.winner = other(s.turn);
      logs.push('无子可走，' + (s.winner === 0 ? '红方' : '黑方') + '获胜');
    }
    return { state: s, log: logs };
  }

  /* ---------- evaluation + search ---------- */
  function evaluate(state, seat) {
    let score = 0;
    for (let i = 0; i < 90; i++) {
      const p = state.board[i];
      if (!p) continue;
      let v = VALUE[p.type];
      const r = rowOf(i);
      if (p.type === 'P') v += crossed(p.side, r) ? (p.side === 0 ? (9 - r) * 8 : r * 8) : 0;
      if (p.type === 'N' || p.type === 'R') v += crossed(p.side, r) ? 20 : 0;
      score += p.side === 0 ? v : -v;
    }
    return seat === 0 ? score : -score;
  }

  function search(state, depth, alpha, beta, aiSeat) {
    const t = terminal(state);
    if (t !== null) return t === aiSeat ? 99000 + depth : -99000 - depth;
    if (depth === 0) return evaluate(state, aiSeat);
    const moves = allLegalMoves(state, state.turn);
    if (!moves.length) return state.turn === aiSeat ? -98000 : 98000;

    moves.sort((a, b) => {
      const av = state.board[a.to] ? VALUE[state.board[a.to].type] : 0;
      const bv = state.board[b.to] ? VALUE[state.board[b.to].type] : 0;
      return bv - av;
    });

    if (state.turn === aiSeat) {
      let best = -Infinity;
      for (const m of moves) {
        const v = search(makeMove(state, m.from, m.to), depth - 1, alpha, beta, aiSeat);
        if (v > best) best = v;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return best;
    }
    let best = Infinity;
    for (const m of moves) {
      const v = search(makeMove(state, m.from, m.to), depth - 1, alpha, beta, aiSeat);
      if (v < best) best = v;
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function aiAction(state, seat) {
    const moves = allLegalMoves(state, seat);
    if (!moves.length) return { type: 'pass', seat };
    let best = -Infinity, chosen = moves[0];
    moves.forEach((m) => {
      const v = search(makeMove(state, m.from, m.to), 1, -Infinity, Infinity, seat);
      if (v > best) { best = v; chosen = m; }
    });
    return { type: 'move', from: chosen.from, to: chosen.to, seat };
  }

  /* ---------- UI ---------- */
  function mount(root, ctx) {
    const boardEl = U.el('div', 'xiangqi-board');
    root.appendChild(boardEl);
    const cells = [];
    const marks = []; // reusable child nodes: never re-created on update
    for (let i = 0; i < 90; i++) {
      const c = U.el('div', 'xq-cell');
      if (rowOf(i) === 4 || rowOf(i) === 5) c.classList.add('river');
      if (inPalace(1, rowOf(i), colOf(i)) || inPalace(0, rowOf(i), colOf(i))) c.classList.add('palace');
      c.dataset.i = i;
      const piece = U.el('div', 'xq-piece');
      const dot = U.el('div', 'xq-dot');
      const cap = U.el('div', 'xq-capture');
      piece.style.display = 'none';
      dot.style.display = 'none';
      cap.style.display = 'none';
      c.appendChild(piece); c.appendChild(dot); c.appendChild(cap);
      marks.push({ piece, dot, cap });
      cells.push(c);
      boardEl.appendChild(c);
    }
    const row = U.el('div', 'action-row');
    row.style.justifyContent = 'center';
    const resign = U.el('button', 'btn small', '认输');
    resign.onclick = () => { if (ctx.canAct()) ctx.submit({ type: 'resign' }); };
    row.appendChild(resign);
    root.appendChild(row);

    let state = ctx.state;
    let selected = null;
    let targets = [];
    let prevCheck = false;

    function onClick(i) {
      if (!ctx.canAct() || state.winner !== null) return;
      const p = state.board[i];
      if (selected !== null && targets.includes(i)) {
        ctx.submit({ type: 'move', from: selected, to: i });
        selected = null; targets = [];
        return;
      }
      if (p && p.side === ctx.actor()) {
        selected = i;
        targets = ctx.mode === 'net' && ctx.mySeat !== ctx.actor() ? [] : legalForPiece(state, i);
        update(state);
      } else {
        selected = null; targets = []; update(state);
      }
    }
    cells.forEach((c) => { c.onclick = () => onClick(Number(c.dataset.i)); });

    function update(next) {
      state = next;
      const inCheck = state.winner === null && isInCheck(state, state.turn);
      if (inCheck && !prevCheck && App.sound) App.sound.play('check');
      prevCheck = inCheck;
      cells.forEach((c, i) => {
        const p = state.board[i];
        const m = marks[i];
        const isTarget = selected !== null && targets.indexOf(i) >= 0;
        const key = p
          ? 'P' + p.side + p.type + (selected === i ? 's' : '') + (inCheck && p.side === state.turn && p.type === 'K' ? 'c' : '')
          : (isTarget ? 'T' : '');
        if (m.key === key) return; // unchanged: skip DOM work
        m.key = key;
        m.piece.style.display = 'none';
        m.dot.style.display = 'none';
        m.cap.style.display = 'none';
        m.piece.className = 'xq-piece';
        if (p) {
          m.piece.textContent = LABELS[p.side][p.type];
          if (p.side === 1) m.piece.classList.add('black');
          if (selected === i) m.piece.classList.add('selected');
          if (inCheck && p.side === state.turn && p.type === 'K') m.piece.classList.add('in-check');
          m.piece.style.display = '';
        } else if (isTarget) {
          (p ? m.cap : m.dot).style.display = '';
        }
      });
      ctx.status(state.winner !== null ? '对局结束' :
        (inCheck ? '将军！' :
          (ctx.mode === 'ai'
            ? (state.turn === ctx.mySeat ? '轮到你（红方）走棋' : '电脑思考中…')
            : (state.turn === 0 ? '红方走棋' : '黑方走棋'))));
    }

    return { update };
  }

  App.registerGame({
    id: 'xiangqi',
    name: '中国象棋',
    short: '象',
    desc: '完整走法规则，将军与将死判定，轻量 AI 不卡顿',
    color: '#b45309',
    players: 2,
    createState,
    currentSeat,
    isOver,
    applyAction,
    aiAction,
    mount
  });
})();
