'use strict';

(function () {
  const U = App.util;
  const COLS = 5, ROWS = 10, N = COLS * ROWS;
  const RANKS = [
    { v: 9, label: '司令' }, { v: 8, label: '军长' },
    { v: 7, label: '师长' }, { v: 7, label: '师长' },
    { v: 6, label: '旅长' }, { v: 6, label: '旅长' },
    { v: 5, label: '团长' }, { v: 5, label: '团长' },
    { v: 4, label: '营长' }, { v: 4, label: '营长' },
    { v: 3, label: '连长' }, { v: 3, label: '连长' }, { v: 3, label: '连长' },
    { v: 2, label: '排长' }, { v: 2, label: '排长' }, { v: 2, label: '排长' },
    { v: 1, label: '工兵' }, { v: 1, label: '工兵' }, { v: 1, label: '工兵' },
    { v: 'mine', label: '地雷' }, { v: 'mine', label: '地雷' }, { v: 'mine', label: '地雷' },
    { v: 'bomb', label: '炸弹' }, { v: 'bomb', label: '炸弹' },
    { v: 'flag', label: '军旗' }
  ];

  function label(piece) { return piece ? RANKS.find((r) => r.v === piece.rank).label : ''; }
  function sideName(s) { return s === 0 ? '红方' : '蓝方'; }
  function neighbors(i) {
    const r = Math.floor(i / COLS), c = i % COLS;
    const out = [];
    if (r > 0) out.push(i - COLS);
    if (r < ROWS - 1) out.push(i + COLS);
    if (c > 0) out.push(i - 1);
    if (c < COLS - 1) out.push(i + 1);
    return out;
  }

  function createState(seed) {
    const rnd = U.mulberry32(seed);
    const pieces = [];
    for (let owner = 0; owner < 2; owner++) {
      RANKS.forEach((r) => pieces.push({ owner, rank: r.v, revealed: false }));
    }
    const board = U.shuffle(pieces, rnd);
    return { board, turn: 0, winner: null };
  }

  function currentSeat(state) { return state.turn; }
  function isOver(state) { return state.winner === null ? null : state.winner; }

  function checkEnd(state) {
    const has = (s) => state.board.some((p) => p && p.owner === s);
    if (!has(0)) state.winner = 1;
    else if (!has(1)) state.winner = 0;
  }

  function battle(attacker, defender) {
    if (defender.rank === 'flag') return { win: true, removeAttacker: false, removeDefender: true, flag: true };
    if (attacker.rank === 'bomb' || defender.rank === 'bomb') {
      return { win: false, removeAttacker: true, removeDefender: true };
    }
    if (defender.rank === 'mine') {
      if (attacker.rank === 1) return { win: true, removeAttacker: false, removeDefender: true };
      return { win: false, removeAttacker: true, removeDefender: false };
    }
    if (attacker.rank > defender.rank) return { win: true, removeAttacker: false, removeDefender: true };
    if (attacker.rank === defender.rank) return { win: false, removeAttacker: true, removeDefender: true };
    return { win: false, removeAttacker: true, removeDefender: false };
  }

  function applyAction(state, action) {
    if (action.seat !== state.turn) return { state, log: null };
    const s = U.clone(state);
    const logs = [];

    if (action.type === 'pass') {
      logs.push(sideName(action.seat) + '跳过回合');
      s.turn = 1 - s.turn;
      return { state: s, log: logs };
    }

    if (action.type === 'flip') {
      const p = s.board[action.index];
      if (!p || p.revealed) return { state, log: null };
      p.revealed = true;
      logs.push(sideName(action.seat) + '翻开一枚棋子：' + label(p));
      s.turn = 1 - s.turn;
      return { state: s, log: logs };
    }

    if (action.type === 'move') {
      const p = s.board[action.from];
      if (!p || !p.revealed || p.owner !== action.seat) return { state, log: null };
      if (p.rank === 'mine' || p.rank === 'flag') return { state, log: null };
      if (!neighbors(action.from).includes(action.to)) return { state, log: null };
      const target = s.board[action.to];
      if (target && (!target.revealed || target.owner === action.seat)) return { state, log: null };

      if (!target) {
        s.board[action.to] = p;
        s.board[action.from] = null;
        logs.push(sideName(action.seat) + '移动' + label(p));
      } else {
        const res = battle(p, target);
        logs.push(sideName(action.seat) + '的' + label(p) + '攻击' + sideName(target.owner) + '的' + label(target));
        if (res.removeDefender) s.board[action.to] = null;
        if (res.removeAttacker) s.board[action.from] = null;
        else if (res.win || (!res.removeDefender && !res.removeAttacker)) {
          s.board[action.to] = p;
          s.board[action.from] = null;
        }
        if (res.flag) {
          s.winner = action.seat;
          logs.push(sideName(action.seat) + '夺旗获胜！');
        }
        if (res.removeAttacker && res.removeDefender) logs.push('双方同归于尽');
        else if (res.win) logs.push('攻击方获胜');
        else logs.push('攻击方阵亡');
      }
      checkEnd(s);
      s.turn = 1 - s.turn;
      return { state: s, log: logs };
    }
    return { state, log: null };
  }

  function aiAction(state, seat) {
    const moves = [];
    state.board.forEach((p, i) => {
      if (!p || !p.revealed || p.owner !== seat || p.rank === 'mine' || p.rank === 'flag') return;
      neighbors(i).forEach((j) => {
        const t = state.board[j];
        if (t && (!t.revealed || t.owner === seat)) return;
        let score = 0;
        if (!t) score = 0.1;
        else {
          const res = battle(p, t);
          if (res.flag) score = 1000;
          else if (res.win) {
            score = 10 + (typeof t.rank === 'number' ? t.rank : 12);
            if (p.rank === 'bomb') score = 3;
          } else if (res.removeAttacker && res.removeDefender) {
            score = typeof t.rank === 'number' ? 4 - t.rank * 0.2 : 0;
          } else score = -5;
        }
        moves.push({ score, action: { type: 'move', from: i, to: j } });
      });
    });
    moves.sort((a, b) => b.score - a.score);
    if (moves.length && moves[0].score > 0.5) return moves[0].action;

    const hidden = [];
    state.board.forEach((p, i) => { if (p && !p.revealed) hidden.push(i); });
    if (hidden.length) return { type: 'flip', index: hidden[Math.floor(Math.random() * hidden.length)] };
    if (moves.length) return moves[0].action;
    return { type: 'pass', seat };
  }

  function mount(root, ctx) {
    const boardEl = U.el('div', 'junqi-board');
    root.appendChild(boardEl);
    const row = U.el('div', 'action-row');
    row.style.justifyContent = 'center';
    const passBtn = U.el('button', 'btn small', '跳过回合');
    passBtn.onclick = () => { if (ctx.canAct()) { selected = null; ctx.submit({ type: 'pass' }); } };
    row.appendChild(passBtn);
    root.appendChild(row);
    const cells = [];
    for (let i = 0; i < N; i++) {
      const c = U.el('div', 'junqi-cell');
      c.dataset.i = i;
      cells.push(c);
      boardEl.appendChild(c);
    }
    let selected = null;
    let state = ctx.state;
    let seenRevealed = new Set();

    function legalTargets(from) {
      if (from === null) return [];
      const p = state.board[from];
      if (!p || !p.revealed || p.owner !== ctx.actor()) return [];
      if (p.rank === 'mine' || p.rank === 'flag') return [];
      return neighbors(from).filter((j) => {
        const t = state.board[j];
        return !t || (t.revealed && t.owner !== ctx.actor());
      });
    }

    function onClick(i) {
      if (!ctx.canAct() || state.winner !== null) return;
      const p = state.board[i];
      if (selected !== null) {
        if (i === selected) { selected = null; update(state); return; }
        if (legalTargets(selected).includes(i)) {
          ctx.submit({ type: 'move', from: selected, to: i });
          selected = null;
          return;
        }
      }
      if (p && !p.revealed) {
        selected = null;
        ctx.submit({ type: 'flip', index: i });
      } else if (p && p.revealed && p.owner === ctx.actor() && p.rank !== 'mine' && p.rank !== 'flag') {
        selected = i;
        update(state);
      } else {
        selected = null;
        update(state);
      }
    }
    cells.forEach((c) => { c.onclick = () => onClick(Number(c.dataset.i)); });

    function update(next) {
      state = next;
      const nowRevealed = new Set();
      state.board.forEach((p, i) => { if (p && p.revealed) nowRevealed.add(i); });
      const newly = Array.from(nowRevealed).filter((i) => !seenRevealed.has(i));
      seenRevealed = nowRevealed.size ? nowRevealed : new Set();
      const targets = legalTargets(selected);
      cells.forEach((c, i) => {
        const p = state.board[i];
        const isNew = newly.indexOf(i) >= 0;
        let cls = 'junqi-cell', text = '';
        if (!p) cls += ' empty';
        else if (!p.revealed) { cls += ' hidden-piece'; text = '?'; }
        else {
          cls += p.owner === 0 ? ' red' : ' blue';
          text = label(p);
          if (selected === i) cls += ' selected';
          if (targets.indexOf(i) >= 0) cls += ' target';
        }
        if (c._vk === cls + '|' + text) return; // unchanged: skip DOM writes
        c._vk = cls + '|' + text;
        c.className = cls;
        if (c.textContent !== text) c.textContent = text;
        if (isNew) {
          c.classList.add('just-revealed');
          setTimeout(() => c.classList.remove('just-revealed'), 520);
        }
      });
      if (selected !== null && !legalTargets(selected).length) selected = null;
      ctx.status(state.winner !== null ? '对局结束' :
        (ctx.mode === 'ai'
          ? (state.turn === ctx.mySeat ? '轮到你：翻棋或移动棋子' : '电脑思考中…')
          : '玩家 ' + (state.turn + 1) + '：翻棋或移动棋子'));
    }

    return { update };
  }

  App.registerGame({
    id: 'junqi',
    name: '军棋 · 翻棋',
    short: '军',
    desc: '暗棋翻子，军旗、地雷、炸弹规则，适合快速对局',
    color: '#dc2626',
    players: 2,
    createState,
    currentSeat,
    isOver,
    applyAction,
    aiAction,
    mount
  });
})();
