'use strict';

(function () {
  const U = App.util;
  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_TEXT = { red: '红', yellow: '黄', green: '绿', blue: '蓝', wild: '万能' };
  const COLOR_HEX = { red: '#dc2626', yellow: '#eab308', green: '#16a34a', blue: '#2563eb', wild: '#111827' };

  function makeDeck() {
    const deck = [];
    let id = 0;
    COLORS.forEach((color) => {
      const add = (value, count) => {
        for (let i = 0; i < count; i++) deck.push({ id: 'c' + id++, color, value });
      };
      add('0', 1);
      for (let v = 1; v <= 9; v++) add(String(v), 2);
      add('skip', 2); add('reverse', 2); add('+2', 2);
    });
    for (let i = 0; i < 4; i++) {
      deck.push({ id: 'c' + id++, color: 'wild', value: 'wild' });
      deck.push({ id: 'c' + id++, color: 'wild', value: '+4' });
    }
    return deck;
  }

  function rand(s) {
    s.rng = (s.rng * 1664525 + 1013904223) >>> 0;
    return s.rng / 4294967296;
  }
  function shuffleState(s, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand(s) * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function drawCard(s) {
    if (!s.deck.length) {
      const keep = s.discard.pop();
      s.deck = shuffleState(s, s.discard);
      s.discard = [keep];
    }
    return s.deck.pop();
  }

  function createState(seed) {
    const s = {
      rng: (seed >>> 0) || 1,
      deck: [], discard: [], hands: [], turn: 0,
      direction: 1, currentColor: 'red', winner: null
    };
    s.deck = shuffleState(s, makeDeck());
    const count = 2;
    for (let p = 0; p < count; p++) s.hands[p] = [];
    for (let i = 0; i < 7; i++) for (let p = 0; p < count; p++) s.hands[p].push(drawCard(s));
    let top = drawCard(s);
    while (top.color === 'wild') { s.deck.unshift(top); top = drawCard(s); }
    s.discard = [top];
    s.currentColor = top.color;
    return s;
  }

  function currentSeat(state) { return state.turn; }
  function isOver(state) { return state.winner === null || state.winner === undefined ? null : state.winner; }
  function nextSeat(s, steps) { return (s.turn + s.direction * steps + s.hands.length * 4) % s.hands.length; }

  function playable(card, s) {
    if (card.color === 'wild') return true;
    const top = s.discard[s.discard.length - 1];
    return card.color === s.currentColor || card.value === top.value;
  }

  function applyAction(state, action) {
    if (action.seat !== state.turn) return { state, log: null };
    const s = U.clone(state);
    const logs = [];
    const name = '玩家 ' + (action.seat + 1);

    if (action.type === 'draw') {
      const c = drawCard(s);
      s.hands[action.seat].push(c);
      logs.push(name + ' 摸了一张牌');
      s.turn = nextSeat(s, 1);
      return { state: s, log: logs };
    }

    if (action.type !== 'play') return { state, log: null };
    const hand = s.hands[action.seat];
    const idx = hand.findIndex((c) => c.id === action.cardId);
    if (idx < 0) return { state, log: null };
    const card = hand[idx];
    if (!playable(card, s)) return { state, log: null };
    if (card.color === 'wild' && !COLORS.includes(action.color)) return { state, log: null };

    hand.splice(idx, 1);
    s.discard.push(card);
    s.currentColor = card.color === 'wild' ? action.color : card.color;
    logs.push(name + ' 打出 ' + COLOR_TEXT[card.color] + ' ' + card.value +
      (card.color === 'wild' ? '（指定' + COLOR_TEXT[s.currentColor] + '）' : ''));
    if (hand.length === 1) logs.push(name + ' 喊出 UNO！');

    if (!hand.length) {
      s.winner = action.seat;
      logs.push(name + ' 获胜！');
      return { state: s, log: logs };
    }

    if (card.value === 'reverse') {
      s.direction *= -1;
      logs.push('方向反转');
      s.turn = s.hands.length === 2 ? nextSeat(s, 2) : nextSeat(s, 1);
    } else if (card.value === 'skip') {
      logs.push('下家被跳过');
      s.turn = nextSeat(s, 2);
    } else if (card.value === '+2' || card.value === '+4') {
      const victim = nextSeat(s, 1);
      const n = card.value === '+2' ? 2 : 4;
      for (let i = 0; i < n; i++) s.hands[victim].push(drawCard(s));
      logs.push('玩家 ' + (victim + 1) + ' 摸 ' + n + ' 张并跳过回合');
      s.turn = nextSeat(s, 2);
    } else {
      s.turn = nextSeat(s, 1);
    }
    return { state: s, log: logs };
  }

  function aiAction(state, seat) {
    const hand = state.hands[seat];
    const playableCards = hand.filter((c) => playable(c, state));
    if (!playableCards.length) return { type: 'draw', seat };
    const score = (c) => {
      let v = 0;
      if (c.value === '+4') v = 20;
      else if (c.value === '+2') v = 18;
      else if (c.value === 'skip') v = 14;
      else if (c.value === 'reverse') v = 12;
      else if (c.value === 'wild') v = 10;
      else v = Number(c.value);
      if (c.color !== 'wild' && c.color === state.currentColor) v += 2;
      return v;
    };
    playableCards.sort((a, b) => score(b) - score(a));
    const card = playableCards[0];
    let color = card.color;
    if (card.color === 'wild') {
      const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
      hand.forEach((c) => { if (COLORS.includes(c.color)) counts[c.color]++; });
      color = COLORS.slice().sort((a, b) => counts[b] - counts[a])[0];
    }
    return { type: 'play', cardId: card.id, color, seat };
  }

  /* ---------- UI ---------- */
  function mount(root, ctx) {
    const strip = U.el('div', 'opponent-strip');
    root.appendChild(strip);
    const table = U.el('div', 'uno-table');
    const stack = U.el('div', 'uno-stack');
    const deckEl = U.el('div', 'uno-deck', '摸牌');
    const pileEl = U.el('div', 'uno-pile');
    deckEl.onclick = () => { if (ctx.canAct()) ctx.submit({ type: 'draw' }); };
    stack.appendChild(deckEl); stack.appendChild(pileEl);
    table.appendChild(stack);
    const colorRow = U.el('div', 'panel-row');
    colorRow.style.justifyContent = 'center';
    table.appendChild(colorRow);
    root.appendChild(table);
    const handEl = U.el('div', 'card-hand');
    root.appendChild(handEl);
    const actions = U.el('div', 'action-row');
    actions.style.justifyContent = 'center';
    const playBtn = U.el('button', 'btn primary', '打出选中牌');
    const drawBtn = U.el('button', 'btn', '摸一张');
    playBtn.onclick = () => {
      if (!selected || !ctx.canAct()) return;
      const card = state.hands[ctx.actor()].find((c) => c.id === selected);
      if (!card || !playable(card, state)) return;
      if (card.color === 'wild') {
        let pick = 'red';
        ctx.dialog({
          title: '选择颜色',
          content: (body) => {
            const row = U.el('div', 'color-row');
            COLORS.forEach((c) => {
              const chip = U.el('div', 'color-chip');
              chip.style.background = COLOR_HEX[c];
              chip.dataset.c = c;
              if (c === pick) chip.classList.add('active');
              chip.onclick = () => {
                pick = c;
                U.$$('.color-chip', row).forEach((x) => x.classList.toggle('active', x.dataset.c === pick));
              };
              row.appendChild(chip);
            });
            body.appendChild(U.el('p', '', '为万能牌指定一个颜色：'));
            body.appendChild(row);
          },
          buttons: [{ label: '确定', value: true, cls: 'primary' }]
        }).then(() => {
          ctx.submit({ type: 'play', cardId: card.id, color: pick });
          selected = null;
        });
      } else {
        ctx.submit({ type: 'play', cardId: card.id });
        selected = null;
      }
    };
    drawBtn.onclick = () => { selected = null; ctx.submit({ type: 'draw' }); };
    actions.appendChild(playBtn); actions.appendChild(drawBtn);
    root.appendChild(actions);

    let state = ctx.state;
    let selected = null;
    let lastTopId = null;

    function cardNode(c, mini, onClick) {
      const node = U.el('div', 'uno-card' + (mini ? ' mini' : '') + (c.color === 'wild' ? ' wild' : ''));
      node.style.background = COLOR_HEX[c.color];
      if (c.color === 'wild') {
        node.innerHTML = '<div class="uno-wild-inner"></div>';
        node.textContent = c.value === '+4' ? '+4' : '★';
        node.style.fontSize = mini ? '12px' : '18px';
      } else node.textContent = c.value;
      if (onClick) node.onclick = onClick;
      return node;
    }

    function update(next) {
      state = next;
      strip.innerHTML = '';
      state.hands.forEach((h, s) => {
        if (s === ctx.actor() && ctx.mode !== 'hotseat') return;
        const chip = U.el('div', 'player-chip' + (s === state.turn ? ' active' : ''));
        chip.appendChild(U.el('span', '', (ctx.mode === 'ai' && s !== 0 ? '电脑' : '玩家') + (s + 1)));
        chip.appendChild(U.el('span', 'hp', h.length + '张'));
        strip.appendChild(chip);
      });
      const top = state.discard[state.discard.length - 1];
      pileEl.innerHTML = '';
      const topCard = cardNode(top, false);
      topCard.style.cursor = 'default';
      if (top.id !== lastTopId) {
        pileEl.classList.remove('pile-pop');
        void pileEl.offsetWidth;
        pileEl.classList.add('pile-pop');
        lastTopId = top.id;
        if (App.sound) App.sound.play(top.value === '+4' || top.value === 'wild' ? 'uno' : 'card');
      }
      pileEl.appendChild(topCard);
      pileEl.style.background = COLOR_HEX[state.currentColor];
      deckEl.style.opacity = ctx.canAct() ? '1' : '.5';

      colorRow.innerHTML = '';
      colorRow.appendChild(U.el('span', 'small-note', '当前颜色：' + COLOR_TEXT[state.currentColor] + ' · 方向：' + (state.direction === 1 ? '顺时针' : '逆时针')));
      COLORS.forEach((c) => {
        const dot = U.el('span', '', '');
        dot.style.cssText = 'width:12px;height:12px;border-radius:50%;display:inline-block;margin-left:6px;border:2px solid ' +
          (state.currentColor === c ? '#111827' : 'transparent') + ';background:' + COLOR_HEX[c];
        colorRow.appendChild(dot);
      });

      handEl.innerHTML = '';
      const hand = state.hands[ctx.actor()];
      const mid = (hand.length - 1) / 2;
      hand.forEach((c, ci) => {
        const node = cardNode(c, false, () => {
          if (!ctx.canAct()) return;
          if (!playable(c, state)) return;
          selected = selected === c.id ? null : c.id;
          update(state);
        });
        node.style.setProperty('--r', ((ci - mid) * 1.8).toFixed(2) + 'deg');
        if (selected === c.id) node.classList.add('selected');
        if (!playable(c, state)) node.style.opacity = '.45';
        handEl.appendChild(node);
      });
      playBtn.disabled = !ctx.canAct() || !selected;
      drawBtn.disabled = !ctx.canAct();
      ctx.status(state.winner !== null && state.winner !== undefined ? '对局结束' :
        (ctx.mode === 'ai' ? (state.turn === ctx.mySeat ? '轮到你了' : '电脑思考中…') :
          '轮到玩家 ' + (state.turn + 1)));
    }

    return { update };
  }

  App.registerGame({
    id: 'uno',
    name: 'UNO',
    short: 'U',
    desc: '2 人快速局，数字牌与功能牌，万能牌可指定颜色',
    color: '#7c3aed',
    players: 2,
    createState,
    currentSeat,
    isOver,
    applyAction,
    aiAction,
    mount
  });
})();
