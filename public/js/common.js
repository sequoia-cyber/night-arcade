'use strict';

(function () {
  const App = window.App = {
    games: {},
    engine: null,
    selectedGame: 'junqi',
    selectedMode: 'ai'
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  };
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, shuffler) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(shuffler() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const last = (a) => a[a.length - 1];
  const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  App.util = { $, $$, el, mulberry32, shuffle, rnd: (r, n) => Math.floor(r() * n), clone, sleep, last };

  /* ---------- sound: lightweight WebAudio foley, no assets ---------- */
  const sound = {
    enabled: true,
    volume: 0.7,
    ctx: null,

    toggle() {
      this.enabled = !this.enabled;
      try { localStorage.setItem('na-sound', this.enabled ? '1' : '0'); } catch (e) {}
      const btn = $('#soundBtn');
      if (btn) btn.setAttribute('aria-pressed', String(this.enabled));
      return this.enabled;
    },
    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, Number(v)));
      try { localStorage.setItem('na-volume', String(Math.round(this.volume * 100))); } catch (e) {}
    },
    load() {
      try { this.enabled = localStorage.getItem('na-sound') !== '0'; } catch (e) {}
      try {
        const saved = Number(localStorage.getItem('na-volume'));
        if (!Number.isNaN(saved)) this.volume = Math.max(0, Math.min(1, saved / 100));
      } catch (e) {}
    },
    ctxReady() {
      if (!this.enabled || this.volume <= 0) return null;
      try {
        if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return this.ctx;
      } catch (e) { return null; }
    },
    tone(freq, dur, type, gain, delay) {
      const ctx = this.ctxReady();
      if (!ctx) return;
      try {
        const t = ctx.currentTime + (delay || 0);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, (gain || 0.03) * this.volume), t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      } catch (e) {}
    },
    noise(dur, gain, freq, q, delay) {
      const ctx = this.ctxReady();
      if (!ctx) return;
      try {
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = freq || 1200;
        filter.Q.value = q || 0.8;
        const g = ctx.createGain();
        const t = ctx.currentTime + (delay || 0);
        g.gain.setValueAtTime(Math.max(0.0002, (gain || 0.02) * this.volume), t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(filter).connect(g).connect(ctx.destination);
        src.start(t);
        src.stop(t + dur + 0.01);
      } catch (e) {}
    },
    play(kind) {
      switch (kind) {
        case 'card':
          this.noise(.055, .035, 2600, .7);
          this.tone(720, .04, 'triangle', .012, .01);
          break;
        case 'deal':
          for (let i = 0; i < 3; i++) { this.noise(.04, .022, 2400 + i * 300, .8, i * .055); }
          break;
        case 'shuffle':
          for (let i = 0; i < 5; i++) this.noise(.06, .018, 1500 + i * 220, .6, i * .045);
          break;
        case 'place':
          this.noise(.04, .028, 520, 1.2);
          this.tone(170, .09, 'sine', .035);
          break;
        case 'flip':
          this.noise(.05, .025, 1800, .9);
          this.tone(440, .07, 'triangle', .022, .01);
          break;
        case 'capture':
          this.noise(.09, .045, 700, .7);
          this.tone(180, .14, 'triangle', .05);
          this.tone(120, .2, 'sine', .035, .03);
          break;
        case 'bomb':
          this.noise(.28, .085, 420, .5);
          this.tone(90, .3, 'sawtooth', .04);
          this.tone(60, .38, 'sine', .045, .04);
          break;
        case 'rocket':
          this.noise(.18, .04, 1900, .5);
          [330, 440, 660, 880].forEach((f, i) => this.tone(f, .16, 'triangle', .028, i * .07));
          break;
        case 'check':
          this.tone(880, .16, 'sine', .03);
          this.tone(1320, .2, 'sine', .022, .06);
          break;
        case 'hp':
          this.noise(.1, .04, 350, .8);
          this.tone(95, .18, 'sine', .04);
          break;
        case 'uno':
          this.tone(960, .07, 'square', .018);
          this.tone(1280, .09, 'square', .015, .06);
          break;
        case 'win':
          [523, 659, 784, 1046].forEach((f, i) => this.tone(f, .3, 'sine', .03, i * .11));
          break;
        case 'error':
          this.tone(110, .14, 'square', .016);
          this.tone(90, .18, 'square', .012, .07);
          break;
        default:
          this.noise(.03, .018, 1600, .8);
          this.tone(320, .05, 'sine', .02);
      }
    }
  };
  sound.load();
  App.sound = sound;

  /* ---------- toast ---------- */
  let toastTimer = null;
  App.toast = function (msg) {
    const node = $('#toast');
    if (!node) return;
    node.textContent = msg;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2200);
  };

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const ta = el('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      App.toast('房间码已复制：' + text);
    } catch (e) {
      App.toast('房间码：' + text);
    }
  }

  /* ---------- dialog ---------- */
  function dialog(opts) {
    const overlay = $('#overlay');
    const title = $('#dialogTitle');
    const body = $('#dialogBody');
    const actions = $('#dialogActions');
    title.textContent = opts.title || '提示';
    body.innerHTML = '';
    actions.innerHTML = '';
    if (typeof opts.content === 'string') body.innerHTML = opts.content;
    else if (typeof opts.content === 'function') opts.content(body);
    return new Promise((resolve) => {
      const buttons = opts.buttons || [{ label: '知道了', value: true }];
      buttons.forEach((b) => {
        const btn = el('button', 'btn ' + (b.cls || ''), b.label);
        btn.onclick = () => {
          overlay.hidden = true;
          sound.play('click');
          resolve(typeof b.value === 'function' ? b.value() : b.value);
        };
        actions.appendChild(btn);
      });
      overlay.hidden = false;
      setTimeout(() => { const f = actions.querySelector('button'); if (f) f.focus(); }, 30);
    });
  }
  App.dialog = dialog;
  App.alert = (msg) => { sound.play('error'); return dialog({ title: '提示', content: String(msg) }); };

  /* ---------- anti-addiction guard: 3 min play / 1 min rest, optional ---------- */
  const PLAY_MS = 180000;
  const REST_MS = 60000;
  const guard = {
    enabled: true,
    phase: 'idle',
    remaining: PLAY_MS,
    last: 0,
    timer: null,

    get resting() { return this.enabled && this.phase === 'resting'; },
    fmt(ms) {
      const s = Math.max(0, Math.ceil(ms / 1000));
      return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    },
    persist() { try { localStorage.setItem('na-guard', this.enabled ? '1' : '0'); } catch (e) {} },
    load() { try { this.enabled = localStorage.getItem('na-guard') !== '0'; } catch (e) {} },

    init() {
      this.switchEl = $('#guardSwitch');
      this.chip = $('#guardChip');
      this.fill = $('#guardFill');
      this.track = $('.guard-track');
      this.overlay = $('#guardOverlay');
      this.count = $('#guardCount');
      this.ring = $('#guardRing');
      this.load();
      this.applyButton();
      this.render();
      this.switchEl.onclick = () => {
        this.toggle();
        sound.play('click');
        App.toast(this.enabled ? '防沉迷已开启 · 玩 3 分钟休息 1 分钟' : '防沉迷已关闭');
      };
      this.chip.onclick = () => dialog({
        title: '防沉迷规则',
        content: '<p>开启后：连续游戏 <strong>3 分钟</strong>，强制休息 <strong>1 分钟</strong>；休息期间无法操作，也无法跳过。切到后台时计时暂停。</p>' +
          '<p class="small-note">顶栏开关可随时关闭或重新打开，设置保存在本机。快捷键 <kbd>G</kbd>。</p>',
        buttons: [{ label: '知道了', value: true, cls: 'primary' }]
      });
      document.addEventListener('visibilitychange', () => { this.last = performance.now(); });
    },

    applyButton() {
      if (!this.switchEl) return;
      this.switchEl.setAttribute('aria-pressed', String(this.enabled));
      this.switchEl.classList.toggle('off', !this.enabled);
    },

    start() {
      if (!this.enabled) return;
      if (this.phase === 'idle') { this.phase = 'playing'; this.remaining = PLAY_MS; }
      this.last = performance.now();
      if (!this.timer) this.timer = setInterval(() => this.tick(), 200);
      this.render();
    },

    stop() {
      if (!this.enabled || this.phase === 'resting') return;
      this.phase = 'idle';
      clearInterval(this.timer);
      this.timer = null;
      this.render();
    },

    enable() {
      this.enabled = true;
      this.phase = 'idle';
      this.remaining = PLAY_MS;
      this.persist();
      this.applyButton();
      if (!$('#gameView').hidden) this.start();
      else this.render();
      if (App.engine) App.engine.update();
    },

    disable() {
      this.enabled = false;
      this.phase = 'idle';
      this.remaining = PLAY_MS;
      clearInterval(this.timer);
      this.timer = null;
      this.overlay.hidden = true;
      this.persist();
      this.applyButton();
      this.render();
      if (App.engine) App.engine.update();
    },

    toggle() { this.enabled ? this.disable() : this.enable(); },

    tick() {
      const now = performance.now();
      if (document.hidden) { this.last = now; return; }
      const dt = Math.min(now - this.last, 1000);
      this.last = now;
      if (!this.enabled || this.phase === 'idle') return;
      this.remaining -= dt;
      if (this.remaining <= 0) {
        if (this.phase === 'playing') this.beginRest();
        else this.endRest();
      }
      this.render();
    },

    beginRest() {
      this.phase = 'resting';
      this.remaining = REST_MS;
      this.overlay.hidden = false;
      sound.play('error');
      App.toast('已连续游戏 3 分钟，请休息 1 分钟');
      if (App.engine) { App.engine.update(); App.engine.status('防沉迷休息中…'); }
      this.render();
    },

    endRest() {
      this.phase = 'playing';
      this.remaining = PLAY_MS;
      this.overlay.hidden = true;
      sound.play('win');
      App.toast('休息结束，继续游戏');
      if (App.engine) { App.engine.update(); App.engine.maybeAI(); }
      this.render();
    },

    render() {
      if (!this.chip) return;
      const on = this.enabled;
      this.chip.hidden = !on;
      this.track.hidden = !on;
      if (!on) return;
      const total = this.phase === 'resting' ? REST_MS : PLAY_MS;
      const p = Math.max(0, Math.min(100, this.remaining / total * 100));
      this.fill.style.setProperty('--guard-progress', (p / 100).toFixed(4));
      this.track.classList.toggle('resting', this.phase === 'resting');
      const label = this.fmt(this.remaining);
      this.chip.textContent = (this.phase === 'resting' ? '休 ' : this.phase === 'idle' ? '待 ' : '玩 ') + label;
      this.chip.classList.toggle('resting', this.phase === 'resting');
      if (this.phase === 'resting') {
        this.count.textContent = label;
        this.ring.style.setProperty('--p', p.toFixed(2));
      }
    }
  };
  App.guard = guard;

  /* ---------- websocket ---------- */
  class Net {
    constructor(handlers) {
      this.handlers = handlers || {};
      this.ws = null;
      this.closed = false;
    }
    connect() {
      return new Promise((resolve, reject) => {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        const ws = new WebSocket(proto + '://' + location.host);
        this.ws = ws;
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error('无法连接到本地服务器'));
        ws.onclose = () => { if (!this.closed && this.handlers.onClose) this.handlers.onClose(); };
        ws.onmessage = (ev) => {
          let msg;
          try { msg = JSON.parse(ev.data); } catch (e) { return; }
          if (this.handlers.onMessage) this.handlers.onMessage(msg);
        };
      });
    }
    send(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
    }
    close() { this.closed = true; if (this.ws) this.ws.close(); }
  }
  App.Net = Net;

  /* ---------- celebration ---------- */
  function celebrate() {
    if (reducedMotion()) return;
    sound.play('win');
    const layer = el('div', 'win-flare');
    const colors = ['#c9f464', '#9b7bff', '#ff6b81', '#59d9e8', '#f3b44b'];
    for (let i = 0; i < 26; i++) {
      const p = el('i');
      p.style.left = Math.random() * 100 + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (1.6 + Math.random() * 1.4) + 's';
      p.style.animationDelay = (Math.random() * .5) + 's';
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3600);
  }

  /* ---------- engine ---------- */
  class Engine {
    constructor(game, opts) {
      this.game = game;
      this.mode = opts.mode;
      this.mySeat = opts.mySeat || 0;
      this.isHost = !!opts.isHost;
      this.playerCount = opts.playerCount || game.players;
      this.state = opts.state || game.createState(Date.now() >>> 0, this.playerCount);
      this.net = opts.net || null;
      this.roomCode = opts.roomCode || '';
      this.connectedSeats = new Set(opts.connectedSeats || [0]);
      this.controller = null;
      this.aiTimer = null;
      this.destroyed = false;
      this.busy = false;
      this.celebrated = false;
    }

    mount() {
      const root = $('#gameRoot');
      root.innerHTML = '';
      root.dataset.game = this.game.id;
      const engineRef = this;
      const ctx = {
        engine: this,
        get state() { return engineRef.state; },
        mySeat: this.mySeat,
        mode: this.mode,
        isHost: this.isHost,
        playerCount: this.playerCount,
        actor: () => this.actor(),
        canAct: () => this.canAct(),
        submit: (action, opts) => this.submit(action, opts),
        log: (msg) => this.log(msg),
        status: (msg) => this.status(msg),
        dialog: dialog,
        get connectedSeats() { return engineRef.connectedSeats; },
        get roomCode() { return engineRef.roomCode; }
      };
      this.controller = this.game.mount(root, ctx) || {};
      this.update();
      this.refreshBadges();
      this.maybeAI();
    }

    actor() { return this.mode === 'hotseat' ? this.game.currentSeat(this.state) : this.mySeat; }

    canAct() {
      if (this.destroyed || guard.resting) return false;
      const seat = this.game.currentSeat(this.state);
      if (this.game.isOver && this.game.isOver(this.state) !== null) return false;
      if (this.mode === 'hotseat') return true;
      if (this.mode === 'ai') return seat === this.mySeat;
      if (this.mode === 'net') return seat === this.mySeat && this.connectedSeats.has(this.mySeat);
      return false;
    }

    update() {
      if (this.destroyed || !this.controller) return;
      if (this.controller.update) this.controller.update(this.state);
      const over = this.game.isOver ? this.game.isOver(this.state) : null;
      if (over !== null && over !== undefined) {
        const myWin = over === this.mySeat || (this.mode === 'ai' && over === 0);
        const text = myWin ? '你赢了！' : (this.mode === 'ai' ? '电脑获胜' : '玩家 ' + (over + 1) + ' 获胜');
        this.status(text);
        if (!this.celebrated) { this.celebrated = true; celebrate(); }
      }
    }

    status(msg) {
      const bar = $('#statusBar');
      if (!bar) return;
      if (!bar._txt || !bar.contains(bar._txt)) {
        bar.textContent = '';
        bar._txt = el('span');
        bar._badge = el('span', 'badge');
        bar.appendChild(bar._txt);
        bar.appendChild(bar._badge);
      }
      const text = msg || '';
      if (bar._txt.textContent !== text) bar._txt.textContent = text;
      const badge = this.mode === 'ai' ? '单人挑战'
        : this.mode === 'hotseat' ? '当前：玩家 ' + (this.game.currentSeat(this.state) + 1)
        : '房间 ' + this.roomCode + ' · 玩家 ' + (this.mySeat + 1);
      if (bar._badge.textContent !== badge) bar._badge.textContent = badge;
    }

    log(msg) {
      if (!msg) return;
      const list = $('#logList');
      if (!list) return;
      (Array.isArray(msg) ? msg : [msg]).forEach((m) => list.insertBefore(el('div', '', m), list.firstChild));
      while (list.children.length > 60) list.removeChild(list.lastChild);
    }

    refreshBadges() {
      const badge = $('#modeBadge');
      const room = $('#roomBadge');
      if (!badge) return;
      badge.textContent = this.mode === 'ai' ? '单人挑战' : this.mode === 'hotseat' ? '同屏轮流' : '联机对战';
      if (room) {
        room.hidden = this.mode !== 'net';
        room.textContent = this.roomCode + ' · ' + this.connectedSeats.size + '/' + this.playerCount;
        room.onclick = () => copyText(this.roomCode);
      }
    }

    submit(action, opts) {
      const bypassTurn = opts && opts.bypassTurn;
      if (!action || guard.resting) return;
      if (!bypassTurn && !this.canAct()) return;
      action.seat = this.actor();
      const soundMap = {
        flip: 'flip', draw: 'card', bid: 'card', play: 'card',
        move: 'place', pass: 'click', shuffle: 'shuffle',
        cheatShuffle: 'shuffle', cheatCut: 'card',
        cheatSwapDiscard: 'card', cheatSwapMate: 'card',
        kill: 'place', flash: 'card', peach: 'card', endTurn: 'click'
      };
      sound.play(soundMap[action.type] || 'click');
      if (this.mode === 'net' && !this.isHost) {
        this.net.send({ type: 'action', seat: action.seat, action });
        this.status('已发送操作，等待房主同步…');
        return;
      }
      this.apply(action);
    }

    apply(action) {
      if (guard.resting) {
        if (this.mode === 'net' && this.net) this.net.send({ type: 'error', message: '房主正在休息，请稍候' });
        return;
      }
      const seat = this.game.currentSeat(this.state);
      const isCheat = /^cheat/.test(action.type || '');
      if (!isCheat && action.seat !== seat) return;
      let result;
      try { result = this.game.applyAction(this.state, action); }
      catch (e) { console.error(e); App.alert('操作无效：' + e.message); return; }
      this.state = result.state || this.state;
      if (result.log) {
        this.log(result.log);
        const text = Array.isArray(result.log) ? result.log.join(' ') : String(result.log);
        if (/吃|获胜|夺旗|命中/.test(text)) sound.play('capture');
      }
      this.update();
      if (this.mode === 'net' && this.isHost && this.net) this.net.send({ type: 'state', state: this.state });
      const over = this.game.isOver ? this.game.isOver(this.state) : null;
      if (over !== null && over !== undefined) return;
      if (this.mode === 'hotseat' && this.game.currentSeat(this.state) !== seat) this.handoff(this.game.currentSeat(this.state));
      this.maybeAI();
    }

    maybeAI() {
      if (this.mode !== 'ai' || this.destroyed || this.busy) return;
      const over = this.game.isOver ? this.game.isOver(this.state) : null;
      if (over !== null && over !== undefined) return;
      if (this.game.currentSeat(this.state) === this.mySeat) { this.status('轮到你了'); return; }
      this.busy = true;
      clearTimeout(this.aiTimer);
      this.aiTimer = setTimeout(() => {
        if (this.destroyed) return;
        const seat = this.game.currentSeat(this.state);
        let action = null;
        try { action = this.game.aiAction(this.state, seat); } catch (e) { console.error(e); }
        this.busy = false;
        this.apply(action || { type: 'pass', seat });
      }, 420);
    }

    async handoff(seat) {
      await dialog({
        title: '交接设备',
        content: '<p>请把设备交给 <strong>玩家 ' + (seat + 1) + '</strong>，确认后再继续。</p>',
        buttons: [{ label: '我准备好了', value: true, cls: 'primary' }]
      });
      this.update();
      this.status('玩家 ' + (seat + 1) + ' 行动中');
    }

    restart() {
      if (this.mode === 'net' && !this.isHost) { App.alert('联机模式只有房主可以重新开始'); return; }
      clearTimeout(this.aiTimer);
      this.celebrated = false;
      this.state = this.game.createState(Date.now() >>> 0, this.playerCount);
      if (this.net && this.isHost) this.net.send({ type: 'state', state: this.state });
      this.update();
      this.log('--- 新的一局 ---');
      App.toast('已重新开局');
      this.maybeAI();
    }

    onNet(msg) {
      if (this.destroyed) return;
      switch (msg.type) {
        case 'state':
          this.state = msg.state;
          this.update();
          this.maybeAI();
          break;
        case 'action':
          if (this.isHost) { this.status('对手操作中…'); this.apply(msg.action); }
          break;
        case 'playerJoined':
          this.connectedSeats = new Set(Array.from({ length: msg.playerCount }, (_, i) => i));
          this.refreshBadges();
          this.log('玩家 ' + (msg.seat + 1) + ' 加入了房间');
          App.toast('玩家 ' + (msg.seat + 1) + ' 加入');
          this.update();
          break;
        case 'playerLeft':
          this.connectedSeats = new Set(Array.from({ length: msg.playerCount }, (_, i) => i));
          this.refreshBadges();
          this.log('玩家 ' + (msg.seat + 1) + ' 离开了房间');
          this.update();
          break;
        case 'roomClosed':
          dialog({ title: '房间关闭', content: msg.reason || '房间已关闭', buttons: [{ label: '返回大厅', value: true, cls: 'primary' }] })
            .then(() => App.backToLobby());
          break;
        case 'error': App.alert(msg.message || '发生错误'); break;
      }
    }

    destroy() {
      this.destroyed = true;
      clearTimeout(this.aiTimer);
      if (this.net) { this.net.send({ type: 'leave' }); this.net.close(); }
      if (this.controller && this.controller.destroy) this.controller.destroy();
      const root = $('#gameRoot');
      if (root) { root.innerHTML = ''; delete root.dataset.game; }
      App.engine = null;
    }
  }
  App.Engine = Engine;

  /* ---------- lobby ---------- */
  App.registerGame = function (game) { App.games[game.id] = game; };

  function renderGames() {
    const grid = $('#gameGrid');
    grid.innerHTML = '';
    Object.values(App.games).forEach((g, i) => {
      const active = g.id === App.selectedGame;
      const card = el('div', 'game-card' + (i === 0 ? ' large' : '') + (active ? ' active' : ''));
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', String(active));
      card.tabIndex = active ? 0 : -1;
      card.style.setProperty('--card-accent', g.color || '#c9f464');
      card.style.setProperty('--card-glow', (g.color || '#c9f464') + '2b');

      const num = String(i + 1).padStart(2, '0');
      card.appendChild(el('span', 'card-num', num));
      const top = el('div', 'card-top');
      const glyph = el('span', 'card-glyph', g.short || g.name.slice(0, 1));
      top.appendChild(glyph);
      top.appendChild(el('span', 'card-id', 'NO.' + num));
      card.appendChild(top);

      if (i === 0) {
        const art = el('div', 'card-art');
        art.setAttribute('aria-hidden', 'true');
        art.appendChild(el('span', 'art-tile t1'));
        art.appendChild(el('span', 'art-tile t2'));
        art.appendChild(el('span', 'art-tile t3'));
        card.appendChild(art);
      }

      const body = el('div', 'card-body');
      body.appendChild(el('h3', '', g.name));
      body.appendChild(el('p', '', g.desc));
      const meta = el('div', 'card-meta');
      meta.appendChild(el('span', '', g.players + ' PLAYERS'));
      meta.appendChild(el('span', '', i === 0 ? 'CLASSIC' : 'QUICK PLAY'));
      body.appendChild(meta);
      card.appendChild(body);

      let raf = null;
      card.addEventListener('pointermove', (e) => {
        if (raf !== null) return;
        raf = requestAnimationFrame(() => {
          const r = card.getBoundingClientRect();
          card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
          card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
          raf = null;
        });
      }, { passive: true });

      const choose = () => {
        App.selectedGame = g.id;
        sound.play('click');
        renderGames();
        updateSelection();
      };
      card.onclick = choose;
      card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } };
      grid.appendChild(card);
    });
  }

  function updateSelection() {
    const g = App.games[App.selectedGame];
    const modeText = { ai: '单人挑战', hotseat: '同屏轮流', net: '联机对战' }[App.selectedMode];
    $('#selectionInfo').textContent = '已选 · ' + g.name + ' / ' + modeText;
    $('#netBlock').hidden = App.selectedMode !== 'net';
    $$('.mode-option').forEach((b) => {
      const on = b.dataset.mode === App.selectedMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
  }

  function swapView(fn) {
    if (document.startViewTransition && !reducedMotion()) document.startViewTransition(fn);
    else fn();
  }

  App.showGameView = function (instant) {
    const fn = () => {
      $('#lobby').hidden = true;
      $('#gameView').hidden = false;
      $('#logList').innerHTML = '';
      $('#modeTag').textContent = '游戏中';
    };
    if (!instant && document.startViewTransition && !reducedMotion()) document.startViewTransition(fn);
    else fn();
  };

  App.backToLobby = function () {
    guard.stop();
    if (App.engine) App.engine.destroy();
    swapView(() => {
      $('#gameView').hidden = true;
      $('#lobby').hidden = false;
      $('#modeTag').textContent = '大厅';
    });
  };

  function startLocal(mode) {
    const g = App.games[App.selectedGame];
    App.engine = new Engine(g, { mode, mySeat: 0, playerCount: g.players });
    App.showGameView(App.selectedInstantView);
    $('#gameTitle').textContent = g.name;
    App.engine.mount();
    guard.start();
    App.engine.log('游戏开始 · ' + g.name);
    App.toast('开局：' + g.name);
  }

  function startNetCreate() {
    const g = App.games[App.selectedGame];
    const net = new Net({
      onMessage: (msg) => App.engine && App.engine.onNet(msg),
      onClose: () => App.alert('与本地服务器的连接已断开')
    });
    net.connect().then(() => {
      net.send({ type: 'create', gameId: g.id, maxPlayers: g.players, state: g.createState(Date.now() >>> 0, g.players) });
    }).catch((e) => App.alert(e.message));
    net.handlers.onMessage = (msg) => {
      if (!App.engine && msg.type === 'created') {
        App.engine = new Engine(g, {
          mode: 'net', mySeat: 0, isHost: true, playerCount: g.players,
          state: msg.state, net, roomCode: msg.code, connectedSeats: [0]
        });
        App.showGameView();
        $('#gameTitle').textContent = g.name;
        App.engine.mount();
        guard.start();
        App.engine.log('房间创建成功，房间码：' + msg.code);
        App.toast('房间 ' + msg.code + ' 已创建');
      } else if (App.engine) App.engine.onNet(msg);
    };
  }

  function startNetJoin() {
    const code = $('#roomCodeInput').value.trim().toUpperCase();
    if (!code) { App.alert('请输入房间码'); return; }
    const g = App.games[App.selectedGame];
    const net = new Net({
      onMessage: (msg) => {
        if (!App.engine && msg.type === 'joined') {
          App.engine = new Engine(g, {
            mode: 'net', mySeat: msg.seat, isHost: false,
            playerCount: msg.maxPlayers, state: msg.state, net,
            roomCode: msg.code, connectedSeats: Array.from({ length: msg.playerCount }, (_, i) => i)
          });
          App.showGameView();
          $('#gameTitle').textContent = msg.gameId && App.games[msg.gameId] ? App.games[msg.gameId].name : g.name;
          App.engine.mount();
          guard.start();
          App.engine.log('已加入房间 ' + msg.code + '，你是玩家 ' + (msg.seat + 1));
          App.toast('已加入房间 ' + msg.code);
        } else if (App.engine) App.engine.onNet(msg);
      },
      onClose: () => App.alert('与本地服务器的连接已断开')
    });
    net.connect().then(() => net.send({ type: 'join', code })).catch((e) => App.alert(e.message));
  }

  function bindLobby() {
    $$('.mode-option').forEach((btn) => {
      btn.onclick = () => { App.selectedMode = btn.dataset.mode; sound.play('click'); updateSelection(); };
    });
    $('#startBtn').onclick = () => {
      sound.play('click');
      if (App.selectedMode === 'net') startNetCreate();
      else startLocal(App.selectedMode);
    };
    $('#createRoomBtn').onclick = startNetCreate;
    $('#joinRoomBtn').onclick = startNetJoin;
    $('#roomCodeInput').onkeydown = (e) => { if (e.key === 'Enter') startNetJoin(); };
    $('#backBtn').onclick = App.backToLobby;
    $('#restartBtn').onclick = () => App.engine && App.engine.restart();
    $('#soundBtn').onclick = () => {
      const on = sound.toggle();
      $('#soundBtn').setAttribute('aria-pressed', String(on));
      App.toast(on ? '音效已开启' : '音效已关闭');
      if (on) sound.play('click');
    };
    $('#soundBtn').setAttribute('aria-pressed', String(sound.enabled));
    const vol = $('#volumeRange');
    if (vol) {
      vol.value = String(Math.round(sound.volume * 100));
      vol.oninput = () => sound.setVolume(Number(vol.value) / 100);
      vol.onchange = () => sound.play('click');
    }
    $('#helpBtn').onclick = () => dialog({
      title: '玩法 / 快捷键',
      content: '<p><strong>单人挑战</strong>：与电脑对战。<strong>同屏轮流</strong>：一台设备交接操作。<strong>联机对战</strong>：房主创建房间，好友输入房间码加入；同一浏览器开两个标签页也能联机。</p>' +
        '<p><strong>防沉迷</strong>：默认开启，连续玩 3 分钟强制休息 1 分钟；顶栏开关或 <kbd>G</kbd> 可随时关闭 / 打开。</p>' +
        '<p><strong>音效</strong>：顶栏可开关，悬停音量和滑杆可调节；设置保存在本机。键盘 <kbd>M</kbd> 静音。</p>' +
        '<p>键盘：<kbd>1</kbd>–<kbd>5</kbd> 选游戏 · <kbd>Enter</kbd> 开始 · <kbd>Esc</kbd> 返回大厅 · <kbd>G</kbd> 防沉迷。</p>' +
        '<p class="small-note">规则为适合快速上手的精简版，全部动画仅使用 transform / opacity。</p>',
      buttons: [{ label: '明白了', value: true, cls: 'primary' }]
    });

    window.addEventListener('keydown', (e) => {
      if (!$('#overlay').hidden) {
        if (e.key === 'Escape') { const b = $('#dialogActions button'); if (b) b.click(); }
        return;
      }
      const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName);
      if (typing) return;
      if (e.key === 'Escape' && !$('#gameView').hidden) { App.backToLobby(); return; }
      if (e.key.toLowerCase() === 'm') { $('#soundBtn').click(); return; }
      if (e.key.toLowerCase() === 'g') { $('#guardSwitch').click(); return; }
      if (!$('#lobby').hidden) {
        if (/^[1-5]$/.test(e.key)) {
          const g = Object.values(App.games)[Number(e.key) - 1];
          if (g) { App.selectedGame = g.id; sound.play('click'); renderGames(); updateSelection(); }
        } else if (e.key === 'Enter') $('#startBtn').click();
      }
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    guard.init();
    renderGames();
    updateSelection();
    bindLobby();
    const params = new URLSearchParams(location.search);
    const game = params.get('game');
    if (game && App.games[game]) {
      App.selectedGame = game;
      const mode = ['ai', 'hotseat', 'net'].includes(params.get('mode')) ? params.get('mode') : 'ai';
      App.selectedMode = mode === 'net' ? 'ai' : mode;
      renderGames();
      updateSelection();
      App.selectedInstantView = true;
      startLocal(App.selectedMode);
      App.selectedInstantView = false;
      App.toast('直达牌桌：' + App.games[game].name);
    }
  });
})();
