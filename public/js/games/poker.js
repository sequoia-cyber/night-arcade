'use strict';

(function () {
  const U = App.util;
  const SUITS = ['♠', '♥', '♣', '♦'];
  const RANK_TEXT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王' };

  function rankText(r) { return RANK_TEXT[r] || String(r); }
  function cardText(c) { return c.rank >= 16 ? rankText(c.rank) : c.suit + rankText(c.rank); }
  function isRed(c) { return c.suit === '♥' || c.suit === '♦' || c.rank === 17; }

  function makeDeck() {
    const deck = [];
    SUITS.forEach((suit) => {
      for (let r = 3; r <= 15; r++) deck.push({ id: suit + r, rank: r, suit });
    });
    deck.push({ id: 'joker-s', rank: 16, suit: 'joker' });
    deck.push({ id: 'joker-b', rank: 17, suit: 'joker' });
    return deck;
  }

  function createState(seed) {
    const rnd = U.mulberry32(seed >>> 0);
    const deck = U.shuffle(makeDeck(), rnd);
    const hands = [deck.slice(0, 17), deck.slice(17, 34), deck.slice(34, 51)];
    return {
      seed: seed >>> 0,
      hands,
      kitty: deck.slice(51),
      discard: [],
      phase: 'bid',
      landlord: -1,
      turn: 0,
      lastPlay: null,
      passes: 0,
      winner: null,
      bidCount: 0
    };
  }

  function currentSeat(state) { return state.turn; }
  function isOver(state) { return state.winner === null || state.winner === undefined ? null : state.winner; }

  function next(s) { return (s.turn + 1) % 3; }

  function parseCombo(cards) {
    if (!cards.length) return null;
    const ranks = cards.map((c) => c.rank).sort((a, b) => a - b);
    const counts = {};
    ranks.forEach((r) => { counts[r] = (counts[r] || 0) + 1; });
    const keys = Object.keys(counts).map(Number).sort((a, b) => a - b);
    const n = cards.length;

    if (n === 2 && ranks[0] === 16 && ranks[1] === 17) return { type: 'rocket', main: 100, len: 1 };
    if (n === 4 && keys.length === 1) return { type: 'bomb', main: ranks[0], len: 1 };
    if (n === 1) return { type: 'single', main: ranks[0], len: 1 };
    if (n === 2 && keys.length === 1) return { type: 'pair', main: ranks[0], len: 1 };
    if (n === 3 && keys.length === 1) return { type: 'triple', main: ranks[0], len: 1 };
    if (n === 4 && keys.some((k) => counts[k] === 3)) {
      return { type: 'tripleSingle', main: keys.find((k) => counts[k] === 3), len: 1 };
    }
    if (n === 5 && keys.length === 2 && keys.some((k) => counts[k] === 3 && counts[keys.find((x) => x !== k)] === 2)) {
      return { type: 'triplePair', main: keys.find((k) => counts[k] === 3), len: 1 };
    }

    const consecutive = (arr) => arr.every((v, i) => i === 0 || v === arr[i - 1] + 1);
    const maxAllowed = (r) => r <= 14;

    if (n >= 5 && keys.length === n && maxAllowed(keys[keys.length - 1]) && consecutive(keys)) {
      return { type: 'straight', main: keys[keys.length - 1], len: n };
    }
    if (n >= 6 && n % 2 === 0 && keys.length === n / 2 && keys.every((k) => counts[k] === 2) &&
        maxAllowed(keys[keys.length - 1]) && consecutive(keys)) {
      return { type: 'pairStraight', main: keys[keys.length - 1], len: keys.length };
    }

    if (n >= 6 && n % 3 === 0 && keys.every((k) => counts[k] === 3) && consecutive(keys)) {
      return { type: 'plane', main: keys[keys.length - 1], len: keys.length };
    }
    if (n >= 8 && n % 4 === 0) {
      const k = n / 4;
      for (let start = 3; start + k - 1 <= 14; start++) {
        const tri = Array.from({ length: k }, (_, i) => start + i);
        if (!tri.every((r) => counts[r] >= 3)) continue;
        const rest = cards.filter((c) => !tri.includes(c.rank));
        if (rest.length === k) return { type: 'planeSingle', main: tri[k - 1], len: k };
      }
    }
    if (n >= 10 && n % 5 === 0) {
      const k = n / 5;
      for (let start = 3; start + k - 1 <= 14; start++) {
        const tri = Array.from({ length: k }, (_, i) => start + i);
        if (!tri.every((r) => counts[r] >= 3)) continue;
        const restKeys = keys.filter((x) => !tri.includes(x));
        if (restKeys.length === k && restKeys.every((x) => counts[x] === 2)) {
          return { type: 'planePair', main: tri[k - 1], len: k };
        }
      }
    }
    return null;
  }

  function beats(combo, prev) {
    if (!combo) return false;
    if (!prev) return true;
    if (combo.type === 'rocket') return true;
    if (prev.type === 'rocket') return false;
    if (combo.type === 'bomb') {
      if (prev.type === 'bomb') return combo.main > prev.main;
      return true;
    }
    if (prev.type === 'bomb') return false;
    if (combo.type !== prev.type || combo.len !== prev.len) return false;
    return combo.main > prev.main;
  }

  function handStrength(hand) {
    const counts = {};
    hand.forEach((c) => { counts[c.rank] = (counts[c.rank] || 0) + 1; });
    let score = (counts[17] || 0) * 4 + (counts[16] || 0) * 3 + (counts[15] || 0) * 1.5 + (counts[14] || 0) * 0.6;
    Object.values(counts).forEach((v) => { if (v === 4) score += 3; });
    return score;
  }

  function applyAction(state, action) {
    // 作弊类动作是场外辅助（换牌/洗牌/切牌），不受当前回合座位限制；
    // 其余动作仍要求必须是当前回合玩家。
    const isCheat = /^cheat/.test(action.type || '');
    if (!isCheat && action.seat !== state.turn) return { state, log: null };
    const s = U.clone(state);
    const logs = [];

    if (s.phase === 'bid') {
      if (action.type !== 'bid') return { state, log: null };
      if (action.call) {
        s.landlord = action.seat;
        s.hands[action.seat] = s.hands[action.seat].concat(s.kitty).sort((a, b) => a.rank - b.rank);
        s.phase = 'play';
        s.turn = action.seat;
        logs.push('玩家 ' + (action.seat + 1) + ' 成为地主，拿走底牌');
      } else {
        s.bidCount++;
        logs.push('玩家 ' + (action.seat + 1) + ' 不叫');
        if (s.bidCount >= 3) {
          s.landlord = 0;
          s.hands[0] = s.hands[0].concat(s.kitty).sort((a, b) => a.rank - b.rank);
          s.phase = 'play';
          s.turn = 0;
          logs.push('无人叫地主，玩家 1 默认成为地主');
        } else s.turn = next(s);
      }
      return { state: s, log: logs };
    }

    if (s.phase !== 'play') return { state, log: null };

    if (action.type === 'pass') {
      const p = s.lastPlay;
      if (!p || p.seat === action.seat) return { state, log: null };
      logs.push('玩家 ' + (action.seat + 1) + ' 不出');
      s.passes++;
      if (s.passes >= 2) {
        logs.push('本轮结束，玩家 ' + (p.seat + 1) + ' 先出');
        s.turn = p.seat;
        s.lastPlay = null;
        s.passes = 0;
      } else s.turn = next(s);
      return { state: s, log: logs };
    }

    /* --- cheat mode: only reachable from human-controlled seats --- */
    if (action.type === 'cheatSwapDiscard') {
      const mine = action.mine || [];
      const theirs = action.theirs || [];
      if (!mine.length || mine.length !== theirs.length) return { state, log: null };
      const hand = s.hands[action.seat];
      if (!mine.every((id) => hand.some((c) => c.id === id))) return { state, log: null };
      if (!theirs.every((id) => s.discard.some((c) => c.id === id))) return { state, log: null };
      const give = hand.filter((c) => mine.includes(c.id));
      const take = s.discard.filter((c) => theirs.includes(c.id));
      s.hands[action.seat] = hand.filter((c) => !mine.includes(c.id)).concat(take).sort((a, b) => a.rank - b.rank);
      s.discard = s.discard.filter((c) => !theirs.includes(c.id)).concat(give);
      logs.push('玩家 ' + (action.seat + 1) + '【作弊】与弃牌堆交换 ' + mine.length + ' 张牌');
      return { state: s, log: logs };
    }

    if (action.type === 'cheatSwapMate') {
      const farmers = [0, 1, 2].filter((x) => x !== s.landlord);
      const mate = farmers.find((x) => x !== action.seat);
      const mine = action.mine || [];
      const mateCards = action.mate || [];
      if (action.seat === s.landlord || mate === undefined) return { state, log: null };
      if (!mine.length || mine.length !== mateCards.length) return { state, log: null };
      const hand = s.hands[action.seat];
      const mateHand = s.hands[mate];
      if (!mine.every((id) => hand.some((c) => c.id === id))) return { state, log: null };
      if (!mateCards.every((id) => mateHand.some((c) => c.id === id))) return { state, log: null };
      const give = hand.filter((c) => mine.includes(c.id));
      const take = mateHand.filter((c) => mateCards.includes(c.id));
      s.hands[action.seat] = hand.filter((c) => !mine.includes(c.id)).concat(take).sort((a, b) => a.rank - b.rank);
      s.hands[mate] = mateHand.filter((c) => !mateCards.includes(c.id)).concat(give).sort((a, b) => a.rank - b.rank);
      logs.push('玩家 ' + (action.seat + 1) + '【作弊】与队友玩家 ' + (mate + 1) + '交换 ' + mine.length + ' 张牌');
      return { state: s, log: logs };
    }

    if (action.type === 'cheatShuffle') {
      const hand = s.hands[action.seat];
      if (!hand || hand.length < 2) return { state, log: null };
      s.hands[action.seat] = U.shuffle(hand, U.mulberry32((action.seed || Date.now()) >>> 0));
      logs.push('玩家 ' + (action.seat + 1) + '【作弊】重新洗了自己的手牌');
      return { state: s, log: logs };
    }

    if (action.type === 'cheatCut') {
      const hand = s.hands[action.seat];
      const cut = Number(action.cut);
      if (!hand || hand.length < 2 || !Number.isInteger(cut) || cut < 0 || cut >= hand.length) return { state, log: null };
      s.hands[action.seat] = hand.slice(cut).concat(hand.slice(0, cut));
      logs.push('玩家 ' + (action.seat + 1) + '【作弊】在第 ' + (cut + 1) + ' 张处切牌');
      return { state: s, log: logs };
    }

    if (action.type !== 'play') return { state, log: null };
    const ids = action.cards || [];
    const hand = s.hands[action.seat];
    const chosen = ids.map((id) => hand.find((c) => c.id === id)).filter(Boolean);
    if (chosen.length !== ids.length) return { state, log: null };
    const combo = parseCombo(chosen);
    if (!combo || !beats(combo, s.lastPlay ? s.lastPlay.combo : null)) return { state, log: null };

    s.hands[action.seat] = hand.filter((c) => !ids.includes(c.id));
    s.discard = s.discard.concat(chosen);
    s.lastPlay = { seat: action.seat, combo, cards: chosen };
    s.passes = 0;
    logs.push('玩家 ' + (action.seat + 1) + ' 出 ' + combo.type + '：' + chosen.map(cardText).join(' '));
    if (!s.hands[action.seat].length) {
      s.winner = action.seat;
      logs.push('玩家 ' + (action.seat + 1) + ' 出完牌，获胜！');
      return { state: s, log: logs };
    }
    s.turn = next(s);
    return { state: s, log: logs };
  }

  function allCombos(hand) {
    const out = [];
    const counts = {};
    hand.forEach((c) => { counts[c.rank] = (counts[c.rank] || 0) + 1; });
    const keys = Object.keys(counts).map(Number).sort((a, b) => a - b);
    const take = (rank, n) => hand.filter((c) => c.rank === rank).slice(0, n);
    const push = (cards) => {
      const combo = parseCombo(cards);
      if (combo) out.push({ cards, combo });
    };

    keys.forEach((r) => {
      push(take(r, 1));
      if (counts[r] >= 2) push(take(r, 2));
      if (counts[r] >= 3) push(take(r, 3));
      if (counts[r] === 4) push(take(r, 4));
    });
    if (counts[16] && counts[17]) push([hand.find((c) => c.rank === 16), hand.find((c) => c.rank === 17)]);

    keys.forEach((r) => {
      if (counts[r] >= 3) {
        const triple = take(r, 3);
        keys.forEach((x) => { if (x !== r) push(triple.concat(take(x, 1))); });
        keys.forEach((x) => { if (x !== r && counts[x] >= 2) push(triple.concat(take(x, 2))); });
      }
    });

    const maxRank = 14;
    for (let start = 3; start <= maxRank; start++) {
      let seq = [];
      for (let r = start; r <= maxRank; r++) {
        if (!counts[r]) break;
        seq.push(r);
        if (seq.length >= 5) push(seq.flatMap((x) => take(x, 1)));
      }
    }
    for (let start = 3; start <= maxRank; start++) {
      let seq = [];
      for (let r = start; r <= maxRank; r++) {
        if (!counts[r] || counts[r] < 2) break;
        seq.push(r);
        if (seq.length >= 3) push(seq.flatMap((x) => take(x, 2)));
      }
    }
    for (let start = 3; start <= maxRank; start++) {
      let seq = [];
      for (let r = start; r <= maxRank; r++) {
        if (!counts[r] || counts[r] < 3) break;
        seq.push(r);
        if (seq.length >= 2) push(seq.flatMap((x) => take(x, 3)));
      }
    }
    return out;
  }

  function comboCost(c) {
    const penalty = { rocket: 1000, bomb: 500, planePair: 10, planeSingle: 12, plane: 14, pairStraight: 16, straight: 18, triplePair: 20, tripleSingle: 22, triple: 24, pair: 26, single: 30 };
    return (penalty[c.combo.type] || 50) * 100 + c.combo.main;
  }

  function aiAction(state, seat) {
    if (state.phase === 'bid') {
      return { type: 'bid', call: handStrength(state.hands[seat]) >= 4.5, seat };
    }
    const prev = state.lastPlay && state.lastPlay.seat !== seat ? state.lastPlay.combo : null;
    const combos = allCombos(state.hands[seat]);
    let candidates = prev ? combos.filter((c) => beats(c.combo, prev)) : combos;
    if (prev && state.lastPlay.seat === seat) candidates = [];
    if (!candidates.length) return { type: 'pass', seat };
    candidates.sort((a, b) => comboCost(a) - comboCost(b));
    const chosen = candidates[0];
    return { type: 'play', cards: chosen.cards.map((c) => c.id), seat };
  }

  function hint(state, seat) {
    if (state.phase !== 'play') return null;
    const prev = state.lastPlay && state.lastPlay.seat !== seat ? state.lastPlay.combo : null;
    const combos = allCombos(state.hands[seat]);
    const candidates = combos.filter((c) => beats(c.combo, prev));
    if (!candidates.length) return null;
    candidates.sort((a, b) => comboCost(a) - comboCost(b));
    return candidates[0].cards.map((c) => c.id);
  }

  /* ---------- UI ---------- */
  function mount(root, ctx) {
    const opponentStrip = U.el('div', 'opponent-strip');
    root.appendChild(opponentStrip);
    const info = U.el('div', 'panel-row');
    info.style.justifyContent = 'center';
    root.appendChild(info);
    const last = U.el('div', 'last-play');
    root.appendChild(last);
    const handEl = U.el('div', 'card-hand');
    root.appendChild(handEl);
    const actions = U.el('div', 'action-row');
    actions.style.justifyContent = 'center';
    root.appendChild(actions);

    const callBtn = U.el('button', 'btn primary', '叫地主');
    const noBtn = U.el('button', 'btn', '不叫');
    const playBtn = U.el('button', 'btn primary', '出牌');
    const passBtn = U.el('button', 'btn', '不出');
    const hintBtn = U.el('button', 'btn', '提示');
    callBtn.onclick = () => ctx.submit({ type: 'bid', call: true });
    noBtn.onclick = () => ctx.submit({ type: 'bid', call: false });
    playBtn.onclick = () => {
      if (!selected.size) return;
      ctx.submit({ type: 'play', cards: Array.from(selected) });
      selected.clear();
    };
    passBtn.onclick = () => { selected.clear(); ctx.submit({ type: 'pass' }); };
    hintBtn.onclick = () => {
      const ids = hint(state, ctx.actor());
      selected.clear();
      (ids || []).forEach((id) => selected.add(id));
      update(state);
    };

    const cheatBtn = U.el('button', 'btn', '作弊：关');
    const discardSwapBtn = U.el('button', 'btn', '与弃牌堆换牌');
    const mateSwapBtn = U.el('button', 'btn', '与队友换牌');
    let cheatOn = false;

    function pickCardsDialog(title, sourceName, pool, count) {
      let picked = new Set();
      let tip;
      return ctx.dialog({
        title,
        content: (body) => {
          body.appendChild(U.el('p', '', '从' + sourceName + '选择 ' + count + ' 张牌，数量需与选中手牌一致。'));
          const row = U.el('div', 'card-row');
          row.style.maxHeight = '230px';
          row.style.overflowY = 'auto';
          pool.forEach((c) => {
            const node = U.el('div', 'playing-card mini ' + (isRed(c) ? 'red' : 'black'));
            node.appendChild(U.el('span', '', rankText(c.rank)));
            node.appendChild(U.el('span', 'suit', c.suit));
            node.onclick = () => {
              if (picked.has(c.id)) { picked.delete(c.id); node.classList.remove('selected'); }
              else if (picked.size < count) { picked.add(c.id); node.classList.add('selected'); }
              tip.textContent = '已选 ' + picked.size + '/' + count;
            };
            row.appendChild(node);
          });
          tip = U.el('p', 'small-note', '已选 0/' + count);
          body.appendChild(row);
          body.appendChild(tip);
        },
        buttons: [
          { label: '交换', value: () => Array.from(picked), cls: 'primary' },
          { label: '取消', value: null }
        ]
      });
    }

    cheatBtn.onclick = () => {
      cheatOn = !cheatOn;
      cheatBtn.textContent = '作弊：' + (cheatOn ? '开' : '关');
      cheatBtn.classList.toggle('primary', cheatOn);
      App.toast(cheatOn ? '作弊模式已开启 · 仅真人可用' : '作弊模式已关闭');
      update(state);
    };

    discardSwapBtn.onclick = async () => {
      const mine = Array.from(selected);
      if (!mine.length) { App.alert('先选中要换出的手牌'); return; }
      if (!(state.discard || []).length) { App.alert('弃牌堆还没有牌'); return; }
      const theirs = await pickCardsDialog('作弊 · 与弃牌堆换牌', '弃牌堆', state.discard, mine.length);
      if (theirs && theirs.length === mine.length) ctx.submit({ type: 'cheatSwapDiscard', mine, theirs }, { bypassTurn: true });
      selected.clear();
      update(state);
    };

    mateSwapBtn.onclick = async () => {
      const mine = Array.from(selected);
      if (!mine.length) { App.alert('先选中要换出的手牌'); return; }
      const mate = [0, 1, 2].find((s) => s !== state.landlord && s !== ctx.actor());
      if (mate === undefined || ctx.mode === 'ai') { App.alert('这一段没有真人队友'); return; }
      const mateCards = await pickCardsDialog('作弊 · 与队友换牌', '队友手牌', state.hands[mate], mine.length);
      if (mateCards && mateCards.length === mine.length) ctx.submit({ type: 'cheatSwapMate', mine, mate: mateCards }, { bypassTurn: true });
      selected.clear();
      update(state);
    };

    const counterBtn = U.el('button', 'btn', '记牌：关');
    const autoBtn = U.el('button', 'btn', '15秒自动过：关');
    const shuffleBtn = U.el('button', 'btn', '洗牌');
    const cutBtn = U.el('button', 'btn', '切牌');
    const tracker = U.el('div', 'card-counter');
    tracker.hidden = true;
    root.appendChild(tracker);
    let counterOn = false;
    let autoOn = false;
    let autoTimer = null;
    let autoDeadline = 0;
    let autoKey = '';
    let baseStatus = '';

    counterBtn.onclick = () => {
      counterOn = !counterOn;
      counterBtn.textContent = '记牌：' + (counterOn ? '开' : '关');
      counterBtn.classList.toggle('primary', counterOn);
      tracker.hidden = !counterOn;
      App.toast(counterOn ? '记牌器已开启' : '记牌器已关闭');
      update(state);
    };

    autoBtn.onclick = () => {
      autoOn = !autoOn;
      autoBtn.textContent = '15秒自动过：' + (autoOn ? '开' : '关');
      autoBtn.classList.toggle('primary', autoOn);
      App.toast(autoOn ? '15 秒未操作将自动不出' : '自动跳过已关闭');
      resetAuto(true);
      setStatus();
    };

    shuffleBtn.onclick = () => {
      ctx.submit({ type: 'cheatShuffle', seed: Date.now() >>> 0 }, { bypassTurn: true });
      resetAuto(true);
    };

    cutBtn.onclick = async () => {
      const hand = state.hands[ctx.actor()] || [];
      if (hand.length < 2) return;
      let cutIndex = null;
      const choice = await ctx.dialog({
        title: '作弊 · 切牌',
        content: (body) => {
          body.appendChild(U.el('p', '', '点击一张牌，以它为起点重新排列手牌。'));
          const row = U.el('div', 'card-row');
          hand.forEach((c, i) => {
            const node = U.el('div', 'playing-card mini ' + (isRed(c) ? 'red' : 'black'));
            node.appendChild(U.el('span', '', rankText(c.rank)));
            node.appendChild(U.el('span', 'suit', c.suit));
            node.onclick = () => {
              cutIndex = i;
              U.$$('.playing-card', row).forEach((x) => x.classList.remove('selected'));
              node.classList.add('selected');
            };
            row.appendChild(node);
          });
          body.appendChild(row);
        },
        buttons: [
          { label: '在此切牌', value: () => cutIndex, cls: 'primary' },
          { label: '取消', value: null }
        ]
      });
      if (choice !== null && choice !== undefined) {
        ctx.submit({ type: 'cheatCut', cut: choice }, { bypassTurn: true });
        resetAuto(true);
      }
    };

    let state = ctx.state;
    const selected = new Set();
    let lastRenderedKey = '';
    let lastHandKey = '';
    let fxKey = '';

    function playKey() {
      if (!state.lastPlay) return '';
      return state.lastPlay.combo.type + ':' + state.lastPlay.cards.map((c) => c.id).join(',');
    }

    function autoSeconds() {
      if (!autoOn || !autoTimer) return 0;
      return Math.max(0, Math.ceil((autoDeadline - Date.now()) / 1000));
    }

    function setStatus() {
      const sec = autoSeconds();
      ctx.status(baseStatus + (sec ? ' · 自动不出 ' + sec + 's' : ''));
    }

    function resetAuto(force) {
      clearInterval(autoTimer);
      autoTimer = null;
      autoDeadline = 0;
      if (!autoOn) return;
      const key = state.phase + '-' + state.turn + '-' + playKey();
      if (!force && key === autoKey) return;
      autoKey = key;
      if (!ctx.canAct()) return;
      autoDeadline = Date.now() + 15000;
      autoTimer = setInterval(() => {
        if (autoDeadline - Date.now() <= 0) {
          clearInterval(autoTimer);
          autoTimer = null;
          if (ctx.canAct()) ctx.submit(state.phase === 'bid' ? { type: 'bid', call: false } : { type: 'pass' });
        } else setStatus();
      }, 250);
      setStatus();
    }

    function cheatAllowed() {
      // 作弊是场外辅助，只要进入出牌阶段即可；AI 模式下仅地主（座位 0）能用，
      // 因为农民在 AI 模式没有真人队友可换，且 AI 永远不暴露作弊入口。
      if (state.phase !== 'play') return false;
      if (state.winner !== null && state.winner !== undefined) return false;
      if (ctx.mode === 'ai') return ctx.mySeat === 0 && state.landlord === 0;
      return true;
    }

    function triggerComboFX(type) {
      const names = { straight: '顺子', pairStraight: '连对', bomb: '炸弹', rocket: '王炸', plane: '飞机', planeSingle: '飞机', planePair: '飞机' };
      if (!names[type]) return;
      const sfx = { straight: 'card', pairStraight: 'deal', bomb: 'bomb', rocket: 'rocket', plane: 'shuffle', planeSingle: 'shuffle', planePair: 'shuffle' };
      if (App.sound) App.sound.play(sfx[type] || 'card');
      const banner = U.el('div', 'combo-banner fx-' + type, names[type] + '！');
      root.appendChild(banner);
      setTimeout(() => banner.remove(), 1500);
    }

    function renderTracker() {
      tracker.innerHTML = '';
      if (!counterOn) return;
      const played = {};
      (state.discard || []).forEach((c) => { played[c.rank] = (played[c.rank] || 0) + 1; });
      const ranks = [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3];
      const head = U.el('div', 'counter-head', '记牌器 / 剩余');
      tracker.appendChild(head);
      const row = U.el('div', 'counter-row');
      ranks.forEach((r) => {
        const total = r >= 16 ? 1 : 4;
        const left = Math.max(0, total - (played[r] || 0));
        const chip = U.el('span', 'counter-chip' + (left === 0 ? ' gone' : ''), rankText(r) + '·' + left);
        row.appendChild(chip);
      });
      tracker.appendChild(row);
    }

    function seatName(seat) {
      if (ctx.mode === 'ai') return seat === 0 ? '你' : '电脑' + seat;
      return '玩家' + (seat + 1);
    }

    function update(next) {
      state = next;
      const my = ctx.actor();
      opponentStrip.innerHTML = '';
      [0, 1, 2].forEach((s) => {
        if (s === my && ctx.mode !== 'hotseat') return;
        const chip = U.el('div', 'player-chip' + (s === state.turn ? ' active' : ''));
        chip.appendChild(U.el('span', '', seatName(s) + (state.landlord === s ? ' 地主' : ' 农民')));
        chip.appendChild(U.el('span', 'hp', state.hands[s].length + '张'));
        opponentStrip.appendChild(chip);
      });

      info.innerHTML = '';
      if (state.landlord < 0) {
        info.appendChild(U.el('span', 'small-note', '抢地主阶段 · 轮到' + seatName(state.turn)));
      } else {
        info.appendChild(U.el('span', 'small-note', '底牌：' + (state.landlord === my || ctx.mode === 'hotseat'
          ? state.kitty.map(cardText).join(' ')
          : '? ? ?')));
        info.appendChild(U.el('span', 'small-note', '弃牌堆 ' + (state.discard || []).length + ' 张'));
      }

      const key = playKey();
      if (key && key !== lastRenderedKey) {
        fxKey = key;
        triggerComboFX(state.lastPlay.combo.type);
      }
      if (key !== lastRenderedKey) {
        lastRenderedKey = key;
        last.innerHTML = '';
        if (state.lastPlay) {
          const label = U.el('div', 'small-note', seatName(state.lastPlay.seat) + ' 出了 ' + state.lastPlay.combo.type);
          const row = U.el('div', 'card-row');
          const fxClass = key === fxKey ? ' combo-fx fx-' + state.lastPlay.combo.type : '';
          state.lastPlay.cards.forEach((c, ci) => {
            const card = U.el('div', 'playing-card mini ' + (isRed(c) ? 'red' : 'black') + fxClass);
            card.appendChild(U.el('span', '', rankText(c.rank)));
            card.appendChild(U.el('span', 'suit', c.suit));
            if (fxClass) card.style.animationDelay = (ci * 0.06) + 's';
            row.appendChild(card);
          });
          last.appendChild(label); last.appendChild(row);
        } else last.appendChild(U.el('span', 'small-note', '新的一轮，可自由出牌'));
      }

      const hand = state.hands[my] || [];
      const handKey = hand.map((c) => c.id).join(',') + '|' + Array.from(selected).sort().join(',');
      if (handKey !== lastHandKey) {
        lastHandKey = handKey;
        handEl.innerHTML = '';
        hand.forEach((c, ci) => {
          const card = U.el('div', 'playing-card ' + (isRed(c) ? 'red' : 'black'));
          const mid = (hand.length - 1) / 2;
          card.style.setProperty('--r', ((ci - mid) * 1.4).toFixed(2) + 'deg');
          card.appendChild(U.el('span', '', rankText(c.rank)));
          card.appendChild(U.el('span', 'suit', c.suit));
          if (selected.has(c.id)) card.classList.add('selected');
          card.onclick = () => {
            if (!ctx.canAct() || state.phase !== 'play') return;
            if (selected.has(c.id)) selected.delete(c.id); else selected.add(c.id);
            update(state);
          };
          handEl.appendChild(card);
        });
      }

      actions.innerHTML = '';
      const can = ctx.canAct();
      if (state.phase === 'bid') {
        callBtn.disabled = !can; noBtn.disabled = !can;
        actions.appendChild(callBtn); actions.appendChild(noBtn);
        actions.appendChild(autoBtn);
      } else {
        playBtn.disabled = !can; passBtn.disabled = !can; hintBtn.disabled = !can;
        passBtn.disabled = passBtn.disabled || !state.lastPlay || state.lastPlay.seat === my;
        actions.appendChild(playBtn); actions.appendChild(passBtn); actions.appendChild(hintBtn);
        actions.appendChild(counterBtn); actions.appendChild(autoBtn);
        if (cheatAllowed()) {
          actions.appendChild(cheatBtn);
          if (cheatOn) {
            actions.appendChild(discardSwapBtn);
            actions.appendChild(shuffleBtn);
            actions.appendChild(cutBtn);
            if (state.landlord !== my && ctx.mode !== 'ai') actions.appendChild(mateSwapBtn);
          }
        }
      }
      const cheatActive = cheatAllowed() && cheatOn;
      discardSwapBtn.disabled = !cheatActive || !can || !selected.size || !(state.discard || []).length;
      mateSwapBtn.disabled = !cheatActive || !can || !selected.size || state.landlord === my || ctx.mode === 'ai';
      shuffleBtn.disabled = !cheatActive || !can;
      cutBtn.disabled = !cheatActive || !can;

      baseStatus = state.winner !== null && state.winner !== undefined ? '对局结束' :
        (state.phase === 'bid' ? '抢地主：轮到' + seatName(state.turn) :
          (ctx.mode === 'ai' ? (state.turn === my ? '轮到你出牌' : '电脑思考中…') :
            '轮到' + seatName(state.turn) + '出牌'));
      setStatus();
      renderTracker();
      resetAuto(false);
    }

    if (App.sound) setTimeout(() => App.sound.play('deal'), 80);
    return { update };
  }

  App.registerGame({
    id: 'poker',
    name: '斗地主',
    short: '斗',
    desc: '三人斗地主，记牌器、特殊牌型动画、真人作弊与自动跳过',
    color: '#059669',
    players: 3,
    createState,
    currentSeat,
    isOver,
    applyAction,
    aiAction,
    mount
  });
})();
