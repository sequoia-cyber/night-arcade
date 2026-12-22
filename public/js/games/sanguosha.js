'use strict';

(function () {
  const U = App.util;
  const HEROES = [
    { id: 'guanyu', name: '关羽', skill: '武圣：红色牌可当杀使用', hp: 4 },
    { id: 'zhangfei', name: '张飞', skill: '咆哮：每回合可无限出杀', hp: 4 },
    { id: 'zhaoyun', name: '赵云', skill: '龙胆：杀可当闪，闪可当杀', hp: 4 },
    { id: 'machao', name: '马超', skill: '铁骑：你的杀需两张闪抵消', hp: 4 },
    { id: 'zhugeliang', name: '诸葛亮', skill: '空城：无手牌时不能成为杀的目标', hp: 3 },
    { id: 'huangyueying', name: '黄月英', skill: '集智：每回合首次出杀后摸一张', hp: 3 }
  ];
  const SUITS = ['♠', '♥', '♣', '♦'];

  function heroOf(state, seat) { return HEROES.find((h) => h.id === state.heroes[seat]); }
  function nameOf(seat) { return '玩家 ' + (seat + 1); }

  function makeDeck(rnd) {
    const deck = [];
    let id = 0;
    const add = (type, n) => {
      for (let i = 0; i < n; i++) {
        deck.push({ id: 's' + id++, type, suit: SUITS[Math.floor(rnd() * 4)] });
      }
    };
    add('sha', 30); add('shan', 20); add('tao', 10);
    return U.shuffle(deck, rnd);
  }

  function createState(seed) {
    const rnd = U.mulberry32(seed >>> 0);
    const heroes = U.shuffle(HEROES.map((h) => h.id), rnd).slice(0, 2);
    const deck = makeDeck(rnd);
    const hands = [[], []];
    for (let i = 0; i < 4; i++) {
      hands[0].push(deck.pop()); hands[1].push(deck.pop());
    }
    return {
      heroes,
      hp: heroes.map((h) => HEROES.find((x) => x.id === h).hp),
      maxHp: heroes.map((h) => HEROES.find((x) => x.id === h).hp),
      deck, discard: [], hands,
      turn: 0, phase: 'play', pending: null,
      usedKill: [false, false], huangBonus: [false, false], winner: null
    };
  }

  function currentSeat(state) { return state.turn; }
  function isOver(state) { return state.winner === null || state.winner === undefined ? null : state.winner; }

  function drawOne(s) {
    if (!s.deck.length && s.discard.length) {
      s.deck = U.shuffle(s.discard, Math.random);
      s.discard = [];
    }
    return s.deck.pop();
  }

  function isRed(card) { return card.suit === '♥' || card.suit === '♦'; }
  function usableKill(hero, card) {
    return card.type === 'sha' || (hero.id === 'guanyu' && isRed(card)) || (hero.id === 'zhaoyun' && card.type === 'shan');
  }
  function usableFlash(hero, card) {
    return card.type === 'shan' || (hero.id === 'zhaoyun' && card.type === 'sha');
  }

  function applyAction(state, action) {
    if (action.seat !== state.turn) return { state, log: null };
    const s = U.clone(state);
    const logs = [];

    function hit(defender, attacker) {
      s.hp[defender]--;
      logs.push(nameOf(defender) + '受到 1 点伤害，剩余 ' + s.hp[defender] + ' 血');
      if (s.hp[defender] <= 0) {
        s.winner = attacker;
        logs.push(nameOf(attacker) + '获胜！');
      }
    }

    if (action.type === 'kill') {
      if (s.phase !== 'play') return { state, log: null };
      const hero = heroOf(s, action.seat);
      if (s.usedKill[action.seat] && hero.id !== 'zhangfei') return { state, log: null };
      const hand = s.hands[action.seat];
      const i = hand.findIndex((c) => c.id === action.cardId);
      if (i < 0 || !usableKill(hero, hand[i])) return { state, log: null };
      const defender = 1 - action.seat;
      const targetHero = heroOf(s, defender);
      const card = hand.splice(i, 1)[0];
      s.discard.push(card);
      s.usedKill[action.seat] = true;
      logs.push(nameOf(action.seat) + '对' + nameOf(defender) + '使用杀');
      if (hero.id === 'huangyueying' && !s.huangBonus[action.seat]) {
        const d = drawOne(s);
        if (d) s.hands[action.seat].push(d);
        s.huangBonus[action.seat] = true;
        logs.push('集智：摸一张牌');
      }
      if (targetHero.id === 'zhugeliang' && !s.hands[defender].length) {
        logs.push('空城生效，杀直接命中');
        hit(defender, action.seat);
        s.phase = 'play';
        s.pending = null;
        return { state: s, log: logs };
      }
      s.pending = {
        attacker: action.seat, defender,
        need: targetHero.id === 'machao' ? 2 : 1,
        flashes: 0, killCard: card
      };
      s.phase = 'respond';
      s.turn = defender;
      return { state: s, log: logs };
    }

    if (action.type === 'flash') {
      if (s.phase !== 'respond' || !s.pending || action.seat !== s.pending.defender) return { state, log: null };
      const hand = s.hands[action.seat];
      const i = hand.findIndex((c) => c.id === action.cardId);
      if (i < 0 || !usableFlash(heroOf(s, action.seat), hand[i])) return { state, log: null };
      const card = hand.splice(i, 1)[0];
      s.discard.push(card);
      s.pending.flashes++;
      logs.push(nameOf(action.seat) + '打出闪（' + s.pending.flashes + '/' + s.pending.need + '）');
      if (s.pending.flashes >= s.pending.need) {
        logs.push('杀被抵消');
        s.phase = 'play';
        s.turn = s.pending.attacker;
        s.pending = null;
      }
      return { state: s, log: logs };
    }

    if (action.type === 'noDodge') {
      if (s.phase !== 'respond' || !s.pending || action.seat !== s.pending.defender) return { state, log: null };
      logs.push(nameOf(action.seat) + '未打出闪');
      const attacker = s.pending.attacker;
      s.pending = null;
      s.phase = 'play';
      s.turn = attacker;
      hit(action.seat, attacker);
      return { state: s, log: logs };
    }

    if (action.type === 'peach') {
      if (s.phase !== 'play' || s.hp[action.seat] >= s.maxHp[action.seat]) return { state, log: null };
      const hand = s.hands[action.seat];
      const i = hand.findIndex((c) => c.id === action.cardId && c.type === 'tao');
      if (i < 0) return { state, log: null };
      hand.splice(i, 1);
      s.hp[action.seat]++;
      logs.push(nameOf(action.seat) + '使用桃，恢复 1 血');
      return { state: s, log: logs };
    }

    if (action.type === 'endTurn') {
      if (s.phase !== 'play') return { state, log: null };
      const next = 1 - action.seat;
      s.turn = next;
      s.usedKill = [false, false];
      s.huangBonus = [false, false];
      for (let i = 0; i < 2; i++) {
        const c = drawOne(s);
        if (c) s.hands[next].push(c);
      }
      logs.push(nameOf(next) + '的回合，摸两张牌');
      return { state: s, log: logs };
    }
    return { state, log: null };
  }

  function aiAction(state, seat) {
    const hand = state.hands[seat];
    if (state.phase === 'respond') {
      const flashes = hand.filter((c) => usableFlash(heroOf(state, seat), c));
      if (flashes.length && (state.hp[seat] <= 1 || Math.random() < 0.85)) {
        return { type: 'flash', cardId: flashes[0].id, seat };
      }
      return { type: 'noDodge', seat };
    }
    const hero = heroOf(state, seat);
    if (state.hp[seat] < state.maxHp[seat]) {
      const peach = hand.find((c) => c.type === 'tao');
      if (peach) return { type: 'peach', cardId: peach.id, seat };
    }
    if (!state.usedKill[seat] || hero.id === 'zhangfei') {
      const kill = hand.find((c) => usableKill(hero, c));
      if (kill) return { type: 'kill', cardId: kill.id, seat };
    }
    return { type: 'endTurn', seat };
  }

  /* ---------- UI ---------- */
  function mount(root, ctx) {
    const strip = U.el('div', 'player-chip');
    strip.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-bottom:14px';
    root.appendChild(strip);
    const handEl = U.el('div', 'card-hand');
    root.appendChild(handEl);
    const actions = U.el('div', 'action-row');
    actions.style.justifyContent = 'center';
    const killBtn = U.el('button', 'btn primary', '出杀');
    const peachBtn = U.el('button', 'btn', '吃桃');
    const endBtn = U.el('button', 'btn', '结束回合');
    const flashBtn = U.el('button', 'btn primary', '出闪');
    const noBtn = U.el('button', 'btn', '不出闪');
    killBtn.onclick = () => { if (selected && ctx.canAct()) { ctx.submit({ type: 'kill', cardId: selected }); selected = null; } };
    peachBtn.onclick = () => { if (selected && ctx.canAct()) { ctx.submit({ type: 'peach', cardId: selected }); selected = null; } };
    endBtn.onclick = () => { if (ctx.canAct()) { selected = null; ctx.submit({ type: 'endTurn' }); } };
    flashBtn.onclick = () => { if (selected && ctx.canAct()) { ctx.submit({ type: 'flash', cardId: selected }); selected = null; } };
    noBtn.onclick = () => { if (ctx.canAct()) { selected = null; ctx.submit({ type: 'noDodge' }); } };
    actions.appendChild(killBtn); actions.appendChild(peachBtn); actions.appendChild(endBtn);
    actions.appendChild(flashBtn); actions.appendChild(noBtn);
    root.appendChild(actions);

    let state = ctx.state;
    let selected = null;
    let shownKey = '';
    let prevHp = state.hp.slice();
    let hurtSeat = -1;
    let hurtAt = 0;

    function cardNode(card) {
      const hero = heroOf(state, ctx.actor());
      const node = U.el('div', 'playing-card ' + (isRed(card) ? 'red' : 'black'));
      const text = card.type === 'sha' ? '杀' : card.type === 'shan' ? '闪' : '桃';
      node.appendChild(U.el('span', '', text));
      node.appendChild(U.el('span', 'suit', card.suit));
      if (selected === card.id) node.classList.add('selected');
      node.onclick = () => {
        if (!ctx.canAct()) return;
        selected = selected === card.id ? null : card.id;
        update(state);
      };
      return node;
    }

    function update(next) {
      state = next;
      const hurt = state.hp.findIndex((hp, i) => hp < prevHp[i]);
      if (hurt >= 0) {
        hurtSeat = hurt;
        hurtAt = Date.now();
        if (App.sound) App.sound.play('hp');
      }
      prevHp = state.hp.slice();
      strip.innerHTML = '';
      state.heroes.forEach((hid, seat) => {
        const h = HEROES.find((x) => x.id === hid);
        const chip = U.el('div', 'player-chip' + (seat === state.turn ? ' active' : '') + (hurtSeat === seat && Date.now() - hurtAt < 700 ? ' hurt' : ''));
        chip.style.minWidth = '180px';
        chip.appendChild(U.el('strong', '', (ctx.mode === 'ai' && seat === 1 ? '电脑：' : '玩家' + (seat + 1) + '：') + h.name));
        chip.appendChild(U.el('div', 'hp-pips', '◆'.repeat(Math.max(0, state.hp[seat])) + '◇'.repeat(Math.max(0, state.maxHp[seat] - state.hp[seat]))));
        chip.appendChild(U.el('div', 'small-note', h.skill + ' · 手牌 ' + state.hands[seat].length));
        strip.appendChild(chip);
      });

      handEl.innerHTML = '';
      state.hands[ctx.actor()].forEach((c) => handEl.appendChild(cardNode(c)));

      const responding = state.phase === 'respond' && state.pending && ctx.actor() === state.pending.defender;
      const hero = heroOf(state, ctx.actor());
      const canKill = state.usedKill[ctx.actor()] && hero.id !== 'zhangfei';
      killBtn.hidden = responding;
      peachBtn.hidden = responding;
      endBtn.hidden = responding;
      flashBtn.hidden = !responding;
      noBtn.hidden = !responding;
      killBtn.disabled = !ctx.canAct() || responding || canKill || !state.hands[ctx.actor()].some((c) => usableKill(hero, c));
      peachBtn.disabled = !ctx.canAct() || responding || state.hp[ctx.actor()] >= state.maxHp[ctx.actor()] || !state.hands[ctx.actor()].some((c) => c.type === 'tao');
      endBtn.disabled = !ctx.canAct() || responding;
      flashBtn.disabled = !ctx.canAct() || !selected || !state.hands[ctx.actor()].some((c) => c.id === selected && usableFlash(hero, c));
      noBtn.disabled = !ctx.canAct();

      if (responding && ctx.canAct()) {
        const key = state.pending.killCard.id + '-' + state.pending.flashes;
        if (key !== shownKey) {
          shownKey = key;
          ctx.dialog({
            title: '响应杀',
            content: '<p>你需要打出 <strong>' + state.pending.need + '</strong> 张闪（已出 ' + state.pending.flashes + ' 张）。也可以选择不出闪。</p>',
            buttons: [
              { label: '出闪', value: 'flash', cls: 'primary' },
              { label: '不出', value: 'no' }
            ]
          }).then((choice) => {
            if (choice === 'no') ctx.submit({ type: 'noDodge' });
            else {
              const flash = state.hands[ctx.actor()].find((c) => usableFlash(heroOf(state, ctx.actor()), c));
              if (flash) ctx.submit({ type: 'flash', cardId: flash.id });
              else ctx.submit({ type: 'noDodge' });
            }
          });
        }
      } else shownKey = '';

      ctx.status(state.winner !== null && state.winner !== undefined ? '对局结束' :
        (state.phase === 'respond'
          ? '等待' + nameOf(state.pending.defender) + '响应杀'
          : (ctx.mode === 'ai' ? (state.turn === ctx.mySeat ? '轮到你出牌' : '电脑思考中…') : nameOf(state.turn) + '的回合')));
    }

    return { update };
  }

  App.registerGame({
    id: 'sanguosha',
    name: '三国杀 · 1v1',
    short: '杀',
    desc: '武将技能与杀闪桃基础回合，快速决斗',
    color: '#b91c1c',
    players: 2,
    createState,
    currentSeat,
    isOver,
    applyAction,
    aiAction,
    mount
  });
})();
