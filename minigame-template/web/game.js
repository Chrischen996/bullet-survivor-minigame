const SYS_INFO = { windowWidth: window.innerWidth, windowHeight: window.innerHeight, pixelRatio: window.devicePixelRatio, platform: 'web', safeArea: { top: 20 } };
const { windowWidth: W, windowHeight: H, pixelRatio: DPR } = SYS_INFO;
const SAFE_TOP = Math.max(0, (SYS_INFO.safeArea && SYS_INFO.safeArea.top) || 0);
const HUD_TOP = Math.max(30, SAFE_TOP + 8);
const MENU_BUTTON = (() => {
  try {
    return (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function')
      ? wx.getMenuButtonBoundingClientRect()
      : null;
  } catch (e) {
    return null;
  }
})();
const CAPSULE_BOTTOM = MENU_BUTTON && MENU_BUTTON.bottom ? MENU_BUTTON.bottom : 0;
const TOP_RIGHT_Y = Math.max(HUD_TOP, CAPSULE_BOTTOM + 6);

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
canvas.width = W * DPR;
canvas.height = H * DPR;
const ctx = canvas.getContext('2d');
ctx.scale(DPR, DPR);

// ===== 音效与背景音乐（Web Audio 动态合成，无需音频文件） =====
const Sound = {
  ctx: null,
  enabled: true,
  muted: false,
  volume: 0.36,
  volumeLevel: 1,
  musicVolume: 0.72,
  lastPlay: {},
  timers: [],
  active: [],
  running: false,
  loop: null,
  step: 0,
  bgmMode: 'normal',
  intensity: 0,

  init() {
    if (this.ctx) return;
    try {
      if (typeof wx !== 'undefined' && wx.createWebAudioContext) {
        this.ctx = wx.createWebAudioContext();
      } else if (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
      } else {
        this.enabled = false;
      }
    } catch (e) {
      try {
        const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        this.ctx = AudioCtx ? new AudioCtx() : null;
      } catch (e2) {
        this.enabled = false;
      }
    }
  },

  tone(freq, duration, type = 'sine', vol = 1, slideTo = 0, channel = 'sfx') {
    if (!this.enabled || this.muted || !this.ctx) return;
    try {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const level = this.volume * (channel === 'music' ? this.musicVolume : 1) * vol;
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
      gain.gain.setValueAtTime(Math.max(0.0001, level), ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
      this.active.push(osc);
      osc.onended = () => {
        const index = this.active.indexOf(osc);
        if (index >= 0) this.active.splice(index, 1);
      };
    } catch (e) {}
  },

  chord(freqs, duration, type = 'sine', vol = 0.1, channel = 'music') {
    for (let i = 0; i < freqs.length; i++) {
      this.tone(freqs[i], duration, type, vol, 0, channel);
    }
  },

  later(callback, delay) {
    const id = setTimeout(() => {
      const index = this.timers.indexOf(id);
      if (index >= 0) this.timers.splice(index, 1);
      callback();
    }, delay);
    this.timers.push(id);
  },

  stop() {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    for (const osc of this.active) {
      try { osc.stop(); } catch (e) {}
    }
    this.active = [];
  },

  noise(duration, vol = 1, channel = 'sfx', cutoff = 1000) {
    if (!this.enabled || this.muted || !this.ctx) return;
    try {
      const ctx = this.ctx;
      const bufferSize = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
      const level = this.volume * (channel === 'music' ? this.musicVolume : 1) * vol;
      gain.gain.setValueAtTime(Math.max(0.0001, level), ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      source.buffer = buffer;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();
    } catch (e) {}
  },

  percussion(kind, vol = 1, channel = 'music') {
    if (kind === 'kick') this.tone(128, 0.16, 'sine', 0.55 * vol, 44, channel);
    else if (kind === 'snare') this.noise(0.09, 0.28 * vol, channel, 2400);
    else if (kind === 'hat') this.noise(0.035, 0.11 * vol, channel, 8000);
    else if (kind === 'crash') this.noise(0.34, 0.2 * vol, channel, 6200);
  },

  cycleVolume() {
    this.volumeLevel = (this.volumeLevel + 1) % 3;
    this.volume = [0.24, 0.36, 0.48][this.volumeLevel];
    this.play('select');
    return this.volumeLevel;
  },

  volumeLabel() {
    return ['音量:低', '音量:中', '音量:高'][this.volumeLevel];
  },

  play(name, detail) {
    if (!this.enabled || this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = Date.now();
    const throttle = { shoot: 60, hit: 40, enemyDie: 50, exp: 60, crit: 60, lightstrike: 180 };
    if (throttle[name] && now - (this.lastPlay[name] || 0) < throttle[name]) return;
    this.lastPlay[name] = now;

    switch (name) {
      case 'shoot':    this.tone(920, 0.07, 'square', 0.18, 460); break;
      case 'hit':      this.tone(230, 0.055, 'sawtooth', 0.28, 115); break;
      case 'crit':     this.tone(1320, 0.11, 'square', 0.34, 360); this.noise(0.07, 0.24); break;
      case 'enemyDie': this.tone(170, 0.16, 'sawtooth', 0.3, 62); this.noise(0.09, 0.18, 'sfx', 1400); break;
      case 'exp':      this.tone(640, 0.09, 'sine', 0.24, 980); break;
      case 'levelup':
        this.tone(523.25, 0.12, 'sine', 0.42);
        this.tone(659.25, 0.12, 'sine', 0.38);
        this.later(() => this.tone(783.99, 0.18, 'triangle', 0.44), 95);
        this.later(() => this.tone(1046.5, 0.24, 'sine', 0.32), 190);
        break;
      case 'combo': {
        const tier = Math.max(1, Math.min(4, Math.floor(Number(detail) || 1)));
        const notes = tier === 1
          ? [659.25, 783.99, 987.77]
          : tier === 2
            ? [659.25, 783.99, 987.77, 1174.66]
            : tier === 3
              ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
              : [392, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1568];
        for (let i = 0; i < notes.length; i++) {
          this.later(() => this.tone(notes[i], 0.13 + i * 0.015, i % 2 ? 'triangle' : 'square', 0.24 + tier * 0.02), i * 44);
        }
        if (tier >= 3) this.later(() => this.percussion('kick', 0.7, 'sfx'), 20);
        break;
      }
      case 'reward':
        this.tone(783.99, 0.1, 'sine', 0.38, 1046.5);
        this.later(() => this.tone(1046.5, 0.13, 'triangle', 0.34), 90);
        this.later(() => this.tone(1318.51, 0.2, 'sine', 0.28), 180);
        break;
      case 'stage':
        this.tone(392, 0.1, 'triangle', 0.3);
        this.tone(523.25, 0.12, 'triangle', 0.3);
        this.later(() => this.tone(659.25, 0.16, 'triangle', 0.26), 80);
        break;
      case 'lowhp':
        this.tone(112, 0.14, 'sine', 0.54, 68);
        this.later(() => this.tone(88, 0.2, 'sine', 0.44, 52), 155);
        break;
      case 'hurt':     this.tone(185, 0.24, 'sawtooth', 0.54, 78); this.noise(0.14, 0.28, 'sfx', 1200); break;
      case 'boss':
        this.tone(98, 0.55, 'sawtooth', 0.52, 49);
        this.later(() => this.tone(146.83, 0.5, 'sawtooth', 0.44, 68), 190);
        this.later(() => this.noise(0.38, 0.36, 'sfx', 700), 240);
        break;
      case 'warn':
        this.tone(349.23, 0.09, 'square', 0.28);
        this.later(() => this.tone(349.23, 0.09, 'square', 0.26), 135);
        this.later(() => this.tone(329.63, 0.11, 'square', 0.24), 270);
        break;
      case 'enrage':
        this.tone(130.81, 0.34, 'sawtooth', 0.46, 65.41);
        this.later(() => this.tone(196, 0.26, 'square', 0.34, 146.83), 150);
        this.later(() => this.noise(0.3, 0.3, 'sfx', 1800), 210);
        break;
      case 'evolve':
        this.tone(523.25, 0.1, 'triangle', 0.46);
        this.tone(659.25, 0.1, 'triangle', 0.42);
        this.later(() => this.tone(783.99, 0.11, 'triangle', 0.46), 85);
        this.later(() => this.tone(1046.5, 0.14, 'triangle', 0.5), 170);
        this.later(() => this.tone(1318.51, 0.22, 'triangle', 0.5), 255);
        this.later(() => this.tone(1567.98, 0.38, 'sine', 0.44), 350);
        this.later(() => this.noise(0.28, 0.2, 'sfx', 6200), 260);
        break;
      case 'lightstrike':
        this.tone(880, 0.08, 'triangle', 0.28, 1318.51);
        this.later(() => this.tone(1318.51, 0.14, 'sine', 0.24, 1760), 48);
        this.later(() => this.noise(0.12, 0.12, 'sfx', 5200), 55);
        break;
      case 'offer':    this.tone(659.25, 0.1, 'sine', 0.36, 880); this.later(() => this.tone(987.77, 0.14, 'triangle', 0.3), 95); break;
      case 'explode':  this.noise(0.34, 0.62, 'sfx', 900); this.tone(86, 0.3, 'sawtooth', 0.46, 32); break;
      case 'item':     this.tone(740, 0.09, 'sine', 0.34, 1180); break;
      case 'select':   this.tone(620, 0.06, 'triangle', 0.26, 780); break;
      case 'gameover':
        this.tone(440, 0.2, 'triangle', 0.42, 349.23);
        this.later(() => this.tone(329.63, 0.24, 'triangle', 0.4, 261.63), 170);
        this.later(() => this.tone(246.94, 0.34, 'sawtooth', 0.36, 164.81), 350);
        this.later(() => this.tone(110, 0.55, 'sine', 0.4, 55), 500);
        break;
      case 'start':    this.tone(440, 0.09, 'sine', 0.42, 660); this.tone(660, 0.12, 'triangle', 0.24, 880); break;
      case 'win':
        this.tone(523.25, 0.12, 'triangle', 0.44);
        this.tone(659.25, 0.12, 'triangle', 0.4);
        this.later(() => this.tone(783.99, 0.14, 'triangle', 0.44), 110);
        this.later(() => this.tone(1046.5, 0.18, 'triangle', 0.48), 220);
        this.later(() => this.tone(1318.51, 0.24, 'triangle', 0.52), 340);
        this.later(() => this.tone(1567.98, 0.34, 'sine', 0.5), 470);
        this.later(() => this.chord([523.25, 659.25, 783.99, 1046.5], 0.65, 'triangle', 0.16, 'sfx'), 560);
        this.later(() => this.percussion('crash', 0.85, 'sfx'), 560);
        break;
    }
  },

  setBgmMode(mode, intensity) {
    this.bgmMode = mode === 'expert' || mode === 'boss' ? mode : 'normal';
    if (intensity !== undefined) this.intensity = Math.max(0, Math.min(3, Math.floor(intensity)));
  },

  setIntensity(intensity) {
    this.intensity = Math.max(0, Math.min(3, Math.floor(intensity)));
  },

  startBgm() {
    this.init();
    if (!this.ctx || this.running || this.muted) return;
    this.running = true;
    this.step = 0;
    const tracks = {
      normal: {
        interval: 300,
        chords: [[146.83, 185, 220], [123.47, 146.83, 185], [98, 123.47, 146.83], [110, 138.59, 164.81]],
        bass: [73.42, 0, 73.42, 0, 61.74, 0, 61.74, 0, 49, 0, 49, 0, 55, 0, 61.74, 0],
        lead: [440, 0, 493.88, 0, 523.25, 0, 493.88, 440, 392, 0, 440, 0, 493.88, 0, 523.25, 0, 587.33, 0, 523.25, 0, 493.88, 0, 440, 0, 392, 0, 440, 0, 493.88, 0, 440, 0],
        arp: [293.66, 369.99, 440, 369.99, 246.94, 311.13, 369.99, 311.13, 196, 246.94, 293.66, 246.94, 220, 277.18, 329.63, 277.18]
      },
      expert: {
        interval: 220,
        chords: [[110, 130.81, 164.81], [87.31, 110, 130.81], [130.81, 164.81, 196], [98, 123.47, 146.83]],
        bass: [55, 55, 0, 55, 43.65, 43.65, 0, 43.65, 65.41, 65.41, 0, 65.41, 49, 49, 0, 49],
        lead: [440, 523.25, 659.25, 523.25, 440, 523.25, 659.25, 783.99, 349.23, 440, 523.25, 440, 349.23, 440, 523.25, 659.25, 523.25, 659.25, 783.99, 659.25, 523.25, 659.25, 783.99, 880, 392, 493.88, 587.33, 493.88, 440, 523.25, 659.25, 0],
        arp: [220, 261.63, 329.63, 261.63, 174.61, 220, 261.63, 220, 261.63, 329.63, 392, 329.63, 196, 246.94, 293.66, 246.94]
      },
      boss: {
        interval: 185,
        chords: [[65.41, 77.78, 98], [51.91, 65.41, 77.78], [77.78, 98, 116.54], [49, 61.74, 73.42]],
        bass: [65.41, 0, 65.41, 65.41, 51.91, 0, 51.91, 51.91, 77.78, 0, 77.78, 77.78, 49, 0, 49, 61.74],
        lead: [523.25, 0, 622.25, 0, 783.99, 0, 622.25, 523.25, 415.3, 0, 523.25, 0, 622.25, 0, 523.25, 0, 622.25, 0, 783.99, 0, 932.33, 0, 783.99, 622.25, 523.25, 0, 415.3, 0, 392, 0, 415.3, 523.25],
        arp: [261.63, 311.13, 392, 311.13, 207.65, 261.63, 311.13, 261.63, 311.13, 392, 466.16, 392, 196, 246.94, 293.66, 246.94]
      }
    };
    const tick = () => {
      if (!this.running) return;
      const p = tracks[this.bgmMode] || tracks.normal;
      const step = this.step;
      const beat = p.interval / 1000;
      const chordIndex = Math.floor(step / 8) % p.chords.length;
      if (step % 8 === 0) {
        this.chord(p.chords[chordIndex], beat * 7.4, 'sine', 0.075, 'music');
        if (this.bgmMode === 'boss' && step % 32 === 0) this.percussion('crash', 0.55, 'music');
      }
      const bass = p.bass[step % p.bass.length];
      if (bass) this.tone(bass, beat * 1.55, 'triangle', 0.24, 0, 'music');
      const lead = p.lead[step % p.lead.length];
      if (lead && (step % 2 === 0 || this.intensity >= 1)) {
        this.tone(lead, beat * 0.86, this.bgmMode === 'boss' ? 'sawtooth' : 'square', this.bgmMode === 'boss' ? 0.085 : 0.105, 0, 'music');
      }
      const arp = p.arp[step % p.arp.length];
      if (arp && (this.intensity >= 1 || step % 4 === 0)) {
        this.tone(arp, beat * 0.52, 'triangle', this.intensity >= 2 ? 0.105 : 0.075, 0, 'music');
      }
      if (step % 8 === 0) this.percussion('kick', this.bgmMode === 'boss' ? 0.8 : 0.55, 'music');
      if (step % 8 === 4 && this.bgmMode !== 'normal') this.percussion('snare', 0.7, 'music');
      if (this.intensity >= 1 && step % 2 === 1) this.percussion('hat', 0.75, 'music');
      if (this.bgmMode === 'boss' && step % 4 === 2) this.percussion('kick', 0.55, 'music');
      if (this.intensity >= 3 && step % 8 === 6) this.percussion('snare', 0.55, 'music');
      this.step++;
      this.loop = setTimeout(tick, p.interval);
    };
    tick();
  },

  stopBgm() {
    this.running = false;
    if (this.loop) clearTimeout(this.loop);
    this.loop = null;
  }
};

function unlockAudio() {
  Sound.init();
  if (Sound.ctx && Sound.ctx.state === 'suspended') Sound.ctx.resume();
  if (!audioUnlocked && Sound.ctx) {
    audioUnlocked = true;
    console.log('[音效] 已启动，采样率:', Sound.ctx.sampleRate);
  }
}

let audioUnlocked = false;

// ===== 游戏配置与关卡表 =====
const CONFIG = {
  version: '2.3-120s',
  player: { speed: 200, radius: 14, hp: 120, color: '#4fc3f7' },
  bullet: { speed: 380, radius: 5, damage: 20, color: '#fff176' },
  enemy: { speed: 55, radius: 12, hp: 40, color: '#ef5350', spawnInterval: 850 },
  weapon: { baseInterval: 700, baseCount: 1 },
  levelUp: { baseExp: 15, expGrowth: 1.35, firstExp: 10 },
  ads: { unitId: '' },
  payments: {
    enabled: false,
    productId: 'supporter_pack',
    priceLabel: '¥6',
    title: '星辉赞助包',
    midas: { offerId: '', buyQuantity: 1, zoneId: '1', mode: 'game', env: 0 }
  },
  skills: [
    { id: 'damage', name: '火力提升', desc: '子弹伤害 +10', icon: '⚔️', weight: 10, max: 15 },
    { id: 'speed', name: '射速提升', desc: '攻击间隔 -12%', icon: '⚡', weight: 9, max: 10 },
    { id: 'multishot', name: '多重射击', desc: '额外发射 1 发子弹', icon: '🎯', weight: 7, max: 8 },
    { id: 'move', name: '移速提升', desc: '移动速度 +18', icon: '👟', weight: 7, max: 10 },
    { id: 'heal', name: '生命恢复', desc: '恢复 40 点生命', icon: '💚', weight: 6 },
    { id: 'magnet', name: '拾取范围', desc: '经验吸附范围 +50', icon: '🧲', weight: 5, max: 10 },
    { id: 'pierce', name: '穿透弹头', desc: '子弹可多穿透 1 个敌人', icon: '🗡️', weight: 5, max: 4 },
    { id: 'crit', name: '暴击强化', desc: '暴击率 +8%，暴击伤害 +20%', icon: '💥', weight: 5, max: 7 },
    { id: 'orbit', name: '守护卫星', desc: '增加 1 个环绕球体', icon: '🛰️', weight: 6, max: 5 },
    { id: 'explode', name: '爆炸弹', desc: '子弹命中时小范围爆炸', icon: '🔥', weight: 4, max: 1 },
    { id: 'maxhp', name: '体质强化', desc: '最大生命 +25 并回满', icon: '❤️', weight: 5, max: 20 },
    { id: 'aura', name: '灼烧光环', desc: '靠近的敌人持续受伤', icon: '☀️', weight: 4, max: 10 }
  ]
};

const WORLD_SCALE = Math.max(W, H) / 844;
const PLAYER_RADIUS = CONFIG.player.radius * WORLD_SCALE;
const BULLET_RADIUS = CONFIG.bullet.radius * WORLD_SCALE;
const PLAYFIELD_HALF_WIDTH = Math.min(W / 2, 195 * WORLD_SCALE);
const STEP_MS = 1000 / 60;
const TOTAL_TIME_MS = 120000;
const BEST_KEY = 'bullet_survivor_best_120';
const SUPPORTER_KEY = 'bullet_survivor_supporter_v1';

const ALL_ENEMY_TYPES = ['normal', 'fast', 'tank', 'split', 'shooter'];
const STAGES = [
  { id: 1, name: '初阵', tagline: '先学会走位与拾取', startMs: 0, endMs: 10000, pool: ['normal'], intervalMs: 1100, limit: 6, eliteCount: 0, eliteHp: 0, goal: 'survive', offerId: null, expert: false },
  { id: 2, name: '提速', tagline: '快速敌人加入，保持移动', startMs: 10000, endMs: 20000, pool: ['normal', 'fast'], intervalMs: 950, limit: 8, eliteCount: 0, eliteHp: 0, goal: 'survive', offerId: null, expert: false },
  { id: 3, name: '重装', tagline: '重型敌人登场 · 关末可领补给', startMs: 20000, endMs: 30000, pool: ['normal', 'fast', 'tank'], intervalMs: 900, limit: 10, eliteCount: 0, eliteHp: 0, goal: 'survive', offerId: 'supply3', expert: false },
  { id: 4, name: '裂变', tagline: '分裂体出现，别被包围', startMs: 30000, endMs: 43000, pool: ['normal', 'fast', 'tank', 'split'], intervalMs: 850, limit: 12, eliteCount: 0, eliteHp: 0, goal: 'survive', offerId: null, expert: false },
  { id: 5, name: '弹幕', tagline: '远程敌人开始射击', startMs: 43000, endMs: 56000, pool: ['normal', 'fast', 'tank', 'split', 'shooter'], intervalMs: 800, limit: 14, eliteCount: 0, eliteHp: 0, goal: 'survive', offerId: null, expert: false },
  { id: 6, name: '精英', tagline: '精英登场 · 关末可领高手补给', startMs: 56000, endMs: 70000, pool: ALL_ENEMY_TYPES.slice(), intervalMs: 750, limit: 16, eliteCount: 1, eliteHp: 160, goal: 'survive', offerId: 'supply6', expert: false },
  { id: 7, name: '疾风', tagline: '高手关 1/3 · 速度与节奏', startMs: 70000, endMs: 85000, pool: ALL_ENEMY_TYPES.slice(), intervalMs: 700, limit: 16, eliteCount: 1, eliteHp: 200, goal: 'survive', offerId: null, expert: true },
  { id: 8, name: '双煞', tagline: '高手关 2/3 · 双精英错峰来袭', startMs: 85000, endMs: 100000, pool: ALL_ENEMY_TYPES.slice(), intervalMs: 650, limit: 18, eliteCount: 2, eliteHp: 220, goal: 'survive', offerId: null, expert: true },
  { id: 9, name: '终局首领', tagline: '高手关 3/3 · 120 秒内击败首领', startMs: 100000, endMs: 120000, pool: [], intervalMs: 0, limit: 0, eliteCount: 0, eliteHp: 0, goal: 'boss', offerId: null, expert: true, bossHp: 1600 }
];

(function validateStages() {
  let cursor = 0;
  for (let i = 0; i < STAGES.length; i++) {
    const stage = STAGES[i];
    if (stage.id !== i + 1 || stage.startMs !== cursor || !(stage.endMs > stage.startMs)) {
      throw new Error('关卡表不连续');
    }
    if (stage.offerId && stage.id !== 3 && stage.id !== 6) throw new Error('补给只允许出现在第3/6关末');
    if (stage.id === 9 && (stage.pool.length !== 0 || stage.intervalMs !== 0 || stage.limit !== 0 || stage.goal !== 'boss')) {
      throw new Error('终局首领关配置错误');
    }
    cursor = stage.endMs;
  }
  if (cursor !== TOTAL_TIME_MS) throw new Error('关卡总时长必须为120秒');
})();

const EVOLUTIONS = [
  { id: 'starRing', name: '星环', desc: '每第5次光环结算半径扩至135', skills: [['orbit', 1], ['aura', 1]] },
  { id: 'echo', name: '回响', desc: '首次穿透后下一次命中追加35%范围伤害', skills: [['pierce', 1], ['explode', 1]] },
  { id: 'lightstrike', name: '追光', desc: '常驻攻移速+15%，每4宝石脉冲再+10%', skills: [['move', 1], ['magnet', 1]] }
];
const LIGHTSTRIKE = {
  gemInterval: 4,
  radius: 140,
  baseDamage: 70,
  damageMultiplier: 2.25,
  boostMs: 3000,
  permanentAttackInterval: 0.85,
  permanentMoveSpeed: 1.15,
  pulseAttackInterval: 0.9,
  pulseMoveSpeed: 1.1
};
const COMBO_MILESTONES = [
  { at: 5, tier: 1, text: '手感火热 · 冲！' },
  { at: 10, tier: 2, text: '势不可挡 · 继续压！' },
  { at: 15, tier: 3, text: '弹幕无双 · 首领慌了' },
  { at: 25, tier: 4, text: '连击如潮 · 要出片！' }
];
const COMBO_WINDOW_MS = 3000;
const SKILL_VALUE = {
  aura: 5, maxhp: 4.6, damage: 4.4, orbit: 4.1, explode: 3.8, speed: 3.4,
  pierce: 3.1, crit: 2.8, multishot: 2.6, magnet: 2.2, move: 2, heal: 1.5
};

const ENEMY_TYPES = {
  normal:  { color: '#ef5350', radius: 12, hpMul: 1,   speedMul: 1,   damage: 10, exp: 5,  weight: 60 },
  fast:    { color: '#ffca28', radius: 9,  hpMul: 0.6, speedMul: 2,   damage: 8,  exp: 6,  weight: 18 },
  tank:    { color: '#8d6e63', radius: 20, hpMul: 3.5, speedMul: 0.6, damage: 18, exp: 15, weight: 12 },
  split:   { color: '#ab47bc', radius: 15, hpMul: 1.6, speedMul: 0.9, damage: 12, exp: 10, weight: 8 },
  shooter: { color: '#26c6da', radius: 13, hpMul: 1.2, speedMul: 0.7, damage: 10, exp: 12, weight: 7 }
};

const ITEM_TYPES = {
  heal:       { color: '#ef5350', icon: '❤️', label: '生命+25' },
  magnet:     { color: '#42a5f5', icon: '🧲', label: '全屏吸附' },
  nuke:       { color: '#ff7043', icon: '💣', label: '清屏爆炸' },
  freezetime: { color: '#66bb6a', icon: '⏰', label: '敌人减速' }
};

// ===== 游戏状态 =====
let state = 'start'; // start | playing | levelup | offer | adPending | paused | win | gameover
let score = 0;
let kills = 0;
let gameTime = 0;
let lastTime = 0;
let lastSpawn = 0;
let lastFire = 0;
let combo = 0;
let comboTimer = 0;
let maxCombo = 0;
let screenShake = 0;
let pendingLevelUps = 0;
let stepAccumulator = 0;
let pausedFrom = null;
let backgrounded = false;

let runId = 0;
let runSeed = 1;
let rngState = 1;
let runStartedAt = 0;
let eventSeq = 0;
let events = [];
let firstMoveEmitted = false;

let recommendedEvolutionId = '';
let stageIndex = 0;
let stageId = 1;
let pendingStageAdvance = false;
let pendingOfferId = null;
let activeOffer = null;
let offersShown = {};
let offersGranted = {};
let pendingBuffs = { invincibleMs: 0, magnetMs: 0 };
let adRequest = null;
let adRequestSeq = 0;
let adLoadTimer = null;
let adShowTimer = null;
let adReconcileTimer = null;

let finalBoss = null;
let bossSpawned = false;
let bossWarnings = [];
let eliteWarnings = [];
let pendingEliteSpawns = [];
let lastAuraRadius = 90 * WORLD_SCALE;
let lastEchoDamage = 0;
let runResult = null;
let runReport = null;
let weakMotion = false;
let banner = null;
let highestComboTier = 0;
let hitsTaken = 0;
let lowHpWarned = false;
let playerTrail = [];

function readBest() {
  try {
    const raw = localStorage.getItem("bullet_survivor_best_120");
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) return Math.floor(value);
    return 0;
  } catch (e) {
    return 0;
  }
}

function readSupporter() {
  try {
    const raw = localStorage.getItem(SUPPORTER_KEY);
    return raw === true || raw === 1 || raw === '1' || raw === 'true';
  } catch (e) {
    return false;
  }
}

let bestScore = readBest();
let supporterUnlocked = readSupporter();
let paymentState = 'idle';
let paymentMessage = '';
let paymentRequestSeq = 0;
let paymentTimer = null;
let shopReturnState = 'start';

const player = {
  x: W / 2, y: H / 2,
  hp: CONFIG.player.hp, maxHp: CONFIG.player.hp,
  speed: CONFIG.player.speed,
  exp: 0, expNeed: CONFIG.levelUp.firstExp, level: 1,
  damage: CONFIG.bullet.damage,
  fireInterval: CONFIG.weapon.baseInterval,
  bulletCount: CONFIG.weapon.baseCount,
  magnet: 60 * WORLD_SCALE,
  magnetBoost: 0,
  invincible: 0,
  pierce: 0,
  critChance: 0.05,
  critDamage: 1.5,
  orbitCount: 0,
  explode: false,
  aura: 0,
  auraTimer: 0,
  auraTicks: 0,
  auraRadius: 90 * WORLD_SCALE,
  speedBuffTimer: 0,
  gemsPicked: 0,
  evolutions: { starRing: false, echo: false, lightstrike: false },
  skillLevels: {}
};

let bullets = [];
let enemies = [];
let expGems = [];
let particles = [];
let floatingTexts = [];
let enemyBullets = [];
let items = [];
let rings = [];
let levelOptions = [];
const joystick = { active: false, id: null, cx: 0, cy: 0, x: 0, y: 0, maxR: 48 };

// ===== 工具函数 =====
function rand(min, max) { return Math.random() * (max - min) + min; }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

function setRunSeed(seed) {
  const n = Number(seed);
  runSeed = (Number.isFinite(n) && Math.floor(n) > 0 ? Math.floor(n) : 1) >>> 0;
  rngState = runSeed >>> 0;
  if (rngState === 0) rngState = 1;
}
function nextGameplayRandom() {
  rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
  return rngState / 4294967296;
}
function gRand(min, max) { return nextGameplayRandom() * (max - min) + min; }

function pickWeighted(list) {
  let total = 0;
  for (const item of list) total += item.weight || 1;
  let roll = nextGameplayRandom() * total;
  for (const item of list) {
    roll -= item.weight || 1;
    if (roll <= 0) return item;
  }
  return list[list.length - 1];
}

function pickEnemyType(pool) {
  const list = pool.map(name => ({ name, weight: ENEMY_TYPES[name].weight }));
  return pickWeighted(list).name;
}

function emit(type, data) {
  if (events.length >= 5000) return null;
  const entry = Object.assign({
    type,
    seq: ++eventSeq,
    runId,
    stageId,
    elapsedMs: Math.round(gameTime),
    realMs: Math.max(0, Date.now() - runStartedAt),
    seed: runSeed
  }, data || {});
  events.push(entry);
  return entry;
}

function addParticle(x, y, color, count, speed) {
  if (weakMotion) count = Math.ceil(count * 0.3);
  for (let i = 0; i < count; i++) {
    const a = rand(0, Math.PI * 2);
    particles.push({
      x, y,
      vx: Math.cos(a) * rand(speed * 0.3, speed),
      vy: Math.sin(a) * rand(speed * 0.3, speed),
      life: 1, decay: rand(1.5, 3),
      color, size: rand(2, 5)
    });
  }
}

function addFloatingText(x, y, text, color) {
  floatingTexts.push({ x, y, text, color, life: 1 });
}

function addRing(x, y, maxR, color, life) {
  rings.push({ x, y, r: 4, maxR, color, life, decay: life });
}

function showBanner(title, subtitle, color, life, placement) {
  const duration = life || 2;
  banner = {
    title,
    subtitle: subtitle || '',
    color: color || '#ffd54f',
    life: duration,
    decay: duration,
    placement: placement || 'top'
  };
}

function rewardNoticeFor(offerId) {
  return offerId === 'supply3' ? '应急补给生效 · 下关保护 2 秒' : '高手补给生效 · 吸附 3 秒 / 保护 2 秒';
}

function buildHighlights(result) {
  const list = [];
  const evolvedCount = Object.keys(player.evolutions).filter(id => player.evolutions[id]).length;
  if (result === 'win') {
    if (player.hp <= 20) list.push(player.hp === 1 ? '绝境 1 血通关' : '残血翻盘');
    if (hitsTaken === 0) list.push('无伤通关');
    if (evolvedCount >= 3) list.push('三系进化');
    if (maxCombo >= 30) list.push('连击大师');
    if (gameTime <= 110000) list.push('极速通关');
    if (!list.length) list.push('终局征服者');
  } else {
    if (stageId >= 7) list.push('高手关幸存者');
    if (evolvedCount > 0) list.push('进化探索者');
    if (maxCombo >= 30) list.push('连击大师');
    if (!list.length) list.push(`止步第${stageId}关`);
  }
  return list.slice(0, 4);
}

function findTouch(list, id) {
  if (!list) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i].identifier === id) return list[i];
  }
  return null;
}

function pointIn(rect, x, y) {
  return rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function clearJoystick() {
  joystick.active = false;
  joystick.id = null;
  joystick.x = 0;
  joystick.y = 0;
}

// ===== 布局 =====
function levelCardRect(i) {
  const h = 78;
  const gap = 8;
  const startY = Math.max(HUD_TOP + 96, Math.round(H / 2 - 92));
  return { x: 16, y: startY + i * (h + gap), w: W - 32, h };
}

function offerRects() {
  const cardH = 348;
  const cardX = 16;
  const cardW = W - 32;
  const cardY = Math.max(HUD_TOP + 24, Math.round(H * 0.5 - cardH / 2 - 4));
  const btnX = cardX + 20;
  const btnW = cardW - 40;
  const btnH = 48;
  const claim = { x: btnX, y: cardY + cardH - 124, w: btnW, h: btnH };
  const skip = { x: btnX, y: claim.y + btnH + 8, w: btnW, h: btnH };
  return { card: { x: cardX, y: cardY, w: cardW, h: cardH }, claim, skip };
}

function resultRects() {
  const bw = Math.min(240, W - 64);
  const bx = (W - bw) / 2;
  const restart = { x: bx, y: Math.min(H - 140, Math.round(H * 0.66)), w: bw, h: 52 };
  const shareW = Math.min(180, W - 64);
  const share = { x: (W - shareW) / 2, y: restart.y + 60, w: shareW, h: 44 };
  const supportW = Math.min(156, W - 64);
  const support = { x: (W - supportW) / 2, y: share.y + share.h + 10, w: supportW, h: 44 };
  return { restart, share, support };
}

function muteRect() {
  return { x: W - 86, y: TOP_RIGHT_Y + 44, w: 70, h: 30 };
}

function weakMotionRect() {
  return { x: W - 86, y: TOP_RIGHT_Y + 82, w: 70, h: 30 };
}

function volumeRect() {
  return { x: W - 86, y: TOP_RIGHT_Y + 120, w: 70, h: 30 };
}

function startTitleY() {
  return Math.max(HUD_TOP + 92, H * 0.20);
}

function startButtonY() {
  return Math.min(H - 190, Math.max(startTitleY() + 230, H * 0.57));
}

function supportRect() {
  const w = Math.min(232, W - 48);
  const y = Math.min(H - 70, startButtonY() + 92);
  return { x: (W - w) / 2, y, w, h: 44 };
}

function shopRects() {
  const cardW = Math.min(W - 32, 340);
  const cardH = 430;
  const cardX = (W - cardW) / 2;
  const cardY = Math.max(HUD_TOP + 8, Math.round(H / 2 - cardH / 2));
  const btnX = cardX + 20;
  const btnW = cardW - 40;
  const buy = { x: btnX, y: cardY + cardH - 118, w: btnW, h: 46 };
  const back = { x: btnX, y: buy.y + buy.h + 8, w: btnW, h: 44 };
  return { card: { x: cardX, y: cardY, w: cardW, h: cardH }, buy, back };
}

// ===== 输入处理 =====
document.addEventListener("touchstart", (e) => {
  unlockAudio();
  const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
  if (!t) return;
  if (state === 'start') {
    if (pointIn(supportRect(), t.clientX, t.clientY)) {
      openShop();
      return;
    }
    startGame();
    return;
  }
  if (state === 'shop') {
    handleShopTouch(t.clientX, t.clientY);
    return;
  }
  if (state === 'gameover' || state === 'win') {
    const rects = resultRects();
    if (pointIn(rects.support, t.clientX, t.clientY)) {
      openShop();
      return;
    }
    if (pointIn(rects.share, t.clientX, t.clientY)) {
      shareReport();
      return;
    }
    startGame();
    return;
  }
  if (state === 'levelup') {
    handleLevelUpChoice(t.clientX, t.clientY);
    return;
  }
  if (state === 'offer') {
    handleOfferTouch(t.clientX, t.clientY);
    return;
  }
  if (state === 'adPending') {
    return;
  }
  if (state === 'paused') {
    resumeFromPause();
    return;
  }
  if (state === 'playing') {
    if (pointIn(volumeRect(), t.clientX, t.clientY)) {
      Sound.cycleVolume();
      return;
    }
    if (pointIn(muteRect(), t.clientX, t.clientY)) {
      toggleMute();
      return;
    }
    if (pointIn(weakMotionRect(), t.clientX, t.clientY)) {
      toggleWeakMotion();
      return;
    }
    if (!joystick.active && t.clientX < W * 0.5) {
      joystick.active = true;
      joystick.id = t.identifier;
      joystick.cx = t.clientX;
      joystick.cy = t.clientY;
      joystick.x = 0;
      joystick.y = 0;
    }
  }
});

document.addEventListener("touchmove", (e) => {
  if (!joystick.active) return;
  const t = findTouch(e.touches, joystick.id);
  if (!t) return;
  let dx = t.clientX - joystick.cx;
  let dy = t.clientY - joystick.cy;
  const d = Math.hypot(dx, dy);
  if (d > joystick.maxR) {
    dx = dx / d * joystick.maxR;
    dy = dy / d * joystick.maxR;
  }
  joystick.x = dx / joystick.maxR;
  joystick.y = dy / joystick.maxR;
});

document.addEventListener("touchend", (e) => {
  const ended = findTouch(e.changedTouches, joystick.id);
  if (ended) clearJoystick();
});

document.addEventListener("touchcancel", (e) => {
  if (findTouch(e.changedTouches, joystick.id) || !e.changedTouches) clearJoystick();
});

document.addEventListener("visibilitychange", () => { if (document.hidden) pauseFromHide(); else onAppShow(); });


// ===== 状态与暂停 =====
function toggleMute() {
  Sound.muted = !Sound.muted;
  if (Sound.muted) Sound.stopBgm();
  else if (state === 'playing') Sound.startBgm();
  return Sound.muted;
}

function toggleWeakMotion() {
  weakMotion = !weakMotion;
  if (weakMotion) screenShake = 0;
  return weakMotion;
}

function paymentMode() {
  const cfg = CONFIG.payments || {};
  const midas = cfg.midas || {};
  const platform = (SYS_INFO && SYS_INFO.platform) || '';
  return (cfg.enabled && midas.offerId && platform !== 'ios' && typeof wx !== 'undefined' && typeof wx.requestMidasPayment === 'function')
    ? 'midas'
    : 'demo';
}

function clearPaymentTimer() {
  if (paymentTimer) {
    clearTimeout(paymentTimer);
    paymentTimer = null;
  }
}

function openShop() {
  if (state !== 'start' && state !== 'win' && state !== 'gameover') return false;
  shopReturnState = state;
  paymentState = supporterUnlocked ? 'owned' : 'idle';
  paymentMessage = supporterUnlocked ? '感谢支持，星辉拖尾已生效' : '';
  state = 'shop';
  Sound.play('select');
  emit('shop_show', { mode: paymentMode(), supporterUnlocked });
  return true;
}

function closeShop() {
  if (state !== 'shop' || paymentState === 'paying') return false;
  clearPaymentTimer();
  paymentRequestSeq++;
  paymentState = 'idle';
  paymentMessage = '';
  state = shopReturnState === 'win' || shopReturnState === 'gameover' ? shopReturnState : 'start';
  Sound.play('select');
  emit('shop_close', { returnState: state });
  return true;
}

function handleShopTouch(x, y) {
  const rects = shopRects();
  if (pointIn(rects.back, x, y)) {
    closeShop();
    return;
  }
  if (pointIn(rects.buy, x, y) && !supporterUnlocked) {
    buySupporter();
  }
}

function completePayment(reqId, mode) {
  if (reqId !== paymentRequestSeq) return;
  paymentState = 'success';
  supporterUnlocked = true;
  try {
    localStorage.setItem(SUPPORTER_KEY, 'true');
  } catch (e) {}
  paymentMessage = '感谢支持！星辉拖尾已永久解锁';
  Sound.play('reward');
  emit('payment_result', {
    requestId: 'pay-' + reqId,
    productId: CONFIG.payments.productId,
    mode,
    result: 'granted'
  });
}

function failPayment(reqId, reason) {
  if (reqId !== paymentRequestSeq) return;
  paymentState = 'failed';
  paymentMessage = reason === 'cancel' ? '已取消支付，未扣款、未解锁' : '支付未完成，未扣款、未解锁，可重试';
  Sound.play('warn');
  emit('payment_result', {
    requestId: 'pay-' + reqId,
    productId: CONFIG.payments.productId,
    mode: 'midas',
    result: 'failed',
    reason
  });
}

function buySupporter() {
  if (supporterUnlocked || paymentState === 'paying') return false;
  paymentRequestSeq++;
  const reqId = paymentRequestSeq;
  const mode = paymentMode();
  paymentState = 'paying';
  paymentMessage = '';
  emit('payment_start', {
    requestId: 'pay-' + reqId,
    productId: CONFIG.payments.productId,
    mode
  });
  if (mode === 'demo') {
    completePayment(reqId, 'demo');
    return true;
  }
  let settled = false;
  const finish = (ok, reason) => {
    if (settled || reqId !== paymentRequestSeq) return;
    settled = true;
    clearPaymentTimer();
    if (ok) completePayment(reqId, 'midas');
    else failPayment(reqId, reason);
  };
  clearPaymentTimer();
  paymentTimer = setTimeout(() => finish(false, 'timeout'), 120000);
  try {
    const m = CONFIG.payments.midas;
    const result = wx.requestMidasPayment({
      mode: m.mode || 'game',
      env: m.env || 0,
      offerId: m.offerId,
      currencyType: 'CNY',
      platform: 'android',
      buyQuantity: m.buyQuantity || 1,
      zoneId: m.zoneId || '1',
      success: () => finish(true),
      fail: err => {
        const text = err && err.errMsg ? String(err.errMsg) : '';
        finish(false, /cancel|取消/i.test(text) ? 'cancel' : 'failed');
      }
    });
    if (result && typeof result.then === 'function') {
      result.then(() => finish(true), err => {
        const text = err && err.errMsg ? String(err.errMsg) : String(err || '');
        finish(false, /cancel|取消/i.test(text) ? 'cancel' : 'failed');
      });
    }
  } catch (e) {
    finish(false, 'failed');
  }
  return true;
}

function pauseFromHide() {
  backgrounded = true;
  if (state === 'playing') {
    pausedFrom = 'playing';
    state = 'paused';
    clearJoystick();
    stepAccumulator = 0;
    Sound.stopBgm();
  } else if (state === 'levelup' || state === 'offer' || state === 'adPending') {
    pausedFrom = state;
    Sound.stopBgm();
  }
}

function resumeFromPause() {
  if (state !== 'paused') return;
  const resumeTarget = pausedFrom;
  pausedFrom = null;
  lastTime = Date.now();
  stepAccumulator = 0;
  if (resumeTarget === 'advance') {
    resolvePendingStage();
    return;
  }
  state = 'playing';
  if (!Sound.muted) Sound.startBgm();
}

function onAppShow() {
  backgrounded = false;
  lastTime = Date.now();
  if (state === 'paused') {
    resumeFromPause();
    return;
  }
  const awaitingAdClose = state === 'adPending' && adRequest && adRequest.status === 'showing' && pausedFrom === 'adPending';
  pausedFrom = null;
  stepAccumulator = 0;
  if (awaitingAdClose && !adReconcileTimer) {
    const req = adRequest;
    adReconcileTimer = setTimeout(() => {
      adReconcileTimer = null;
      if (adRequest === req && req.status === 'showing') failAd(req, 'incomplete');
    }, 1500);
  }
  if (state === 'playing' && !Sound.muted) Sound.startBgm();
}

// ===== 游戏逻辑 =====
function resetPlayer() {
  Object.assign(player, {
    x: W / 2, y: H / 2,
    hp: CONFIG.player.hp, maxHp: CONFIG.player.hp,
    speed: CONFIG.player.speed,
    exp: 0, expNeed: CONFIG.levelUp.firstExp, level: 1,
    damage: CONFIG.bullet.damage,
    fireInterval: CONFIG.weapon.baseInterval,
    bulletCount: CONFIG.weapon.baseCount,
    magnet: 60 * WORLD_SCALE,
    magnetBoost: 0,
    invincible: 0,
    pierce: 0,
    critChance: 0.05,
    critDamage: 1.5,
    orbitCount: 0,
    explode: false,
    aura: 0,
    auraTimer: 0,
    auraTicks: 0,
    auraRadius: 90 * WORLD_SCALE,
    speedBuffTimer: 0,
    gemsPicked: 0,
    evolutions: { starRing: false, echo: false, lightstrike: false },
    skillLevels: {}
  });
}

function cancelAdRequest() {
  clearAdTimer();
  adRequest = null;
  Ad.detach();
}

function startGame(seedInput) {
  Sound.stop();
  runId++;
  let seed = seedInput;
  if (seedInput && typeof seedInput === 'object' && seedInput.seed !== undefined) seed = seedInput.seed;
  if (seed === undefined || seed === null || seed === '') seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  setRunSeed(seed);
  recommendedEvolutionId = EVOLUTIONS[runSeed % EVOLUTIONS.length].id;
  runStartedAt = Date.now();
  eventSeq = 0;
  events = [];
  firstMoveEmitted = false;
  banner = null;
  highestComboTier = 0;
  hitsTaken = 0;
  lowHpWarned = false;
  playerTrail = [];
  score = 0;
  kills = 0;
  gameTime = 0;
  stepAccumulator = 0;
  combo = 0;
  comboTimer = 0;
  maxCombo = 0;
  screenShake = 0;
  pendingLevelUps = 0;
  lastSpawn = 0;
  lastFire = 0;
  stageIndex = 0;
  stageId = 1;
  pendingStageAdvance = false;
  pendingOfferId = null;
  activeOffer = null;
  offersShown = {};
  offersGranted = {};
  pendingBuffs = { invincibleMs: 0, magnetMs: 0 };
  cancelAdRequest();
  adRequestSeq = 0;
  adLoadTimer = null;
  finalBoss = null;
  bossSpawned = false;
  bossWarnings = [];
  eliteWarnings = [];
  pendingEliteSpawns = [];
  lastAuraRadius = 90 * WORLD_SCALE;
  lastEchoDamage = 0;
  runResult = null;
  runReport = null;
  pausedFrom = null;
  backgrounded = false;
  resetPlayer();
  clearJoystick();
  bullets = [];
  enemies = [];
  expGems = [];
  particles = [];
  floatingTexts = [];
  enemyBullets = [];
  items = [];
  rings = [];
  levelOptions = [];
  state = 'playing';
  enterStage(1);
  Sound.setBgmMode('normal');
  Sound.startBgm();
  Sound.play('start');
  emit('run_start', { mode: Sound.muted ? 'muted' : 'normal', configVersion: CONFIG.version });
}

function jumpToStage(id) {
  const idx = Math.max(0, Math.min(STAGES.length - 1, Math.floor(id) - 1));
  stageIndex = idx;
  gameTime = STAGES[idx].startMs;
  lastSpawn = gameTime;
  lastFire = gameTime;
  bullets = [];
  enemies = [];
  enemyBullets = [];
  expGems = [];
  items = [];
  pendingEliteSpawns = [];
  finalBoss = null;
  bossSpawned = false;
  pendingLevelUps = 0;
  pendingStageAdvance = false;
  pendingOfferId = null;
  activeOffer = null;
  levelOptions = [];
  playerTrail = [];
  stepAccumulator = 0;
  state = 'playing';
  enterStage(STAGES[idx].id);
}

function getSpawnInterval() {
  return STAGES[stageIndex].intervalMs;
}

function saveBestScore() {
  if (!Number.isFinite(score) || score <= bestScore) return false;
  bestScore = score;
  try {
    localStorage.setItem("bullet_survivor_best_120", bestScore);
    return true;
  } catch (e) {
    return false;
  }
}

function enterStage(id) {
  stageIndex = id - 1;
  const stage = STAGES[stageIndex];
  stageId = stage.id;
  lastSpawn = stage.intervalMs > 0 ? gameTime - stage.intervalMs + Math.min(400, stage.intervalMs) : gameTime;
  lastFire = gameTime;
  pendingEliteSpawns = [];
  if (stage.eliteCount > 0) {
    for (let i = 0; i < stage.eliteCount; i++) {
      const warnAt = gameTime + 100 + i * 1000;
      const atMs = warnAt + 600;
      const angle = gRand(0, Math.PI * 2);
      const r = 422 * WORLD_SCALE;
      const eliteMinX = W / 2 - PLAYFIELD_HALF_WIDTH + 30 * WORLD_SCALE;
      const eliteMaxX = W / 2 + PLAYFIELD_HALF_WIDTH - 30 * WORLD_SCALE;
      const eliteMinY = Math.max(HUD_TOP + 12 * WORLD_SCALE, 115 * WORLD_SCALE);
      pendingEliteSpawns.push({
        index: i,
        atMs,
        warnAt,
        warned: false,
        spawned: false,
        hp: stage.eliteHp,
        x: Math.max(eliteMinX, Math.min(eliteMaxX, player.x + Math.cos(angle) * r)),
        y: Math.max(eliteMinY, Math.min(H - 30 * WORLD_SCALE, player.y + Math.sin(angle) * r))
      });
    }
  }
  if (pendingBuffs.invincibleMs > 0) {
    player.invincible = Math.max(player.invincible, pendingBuffs.invincibleMs);
    pendingBuffs.invincibleMs = 0;
  }
  if (pendingBuffs.magnetMs > 0) {
    player.magnetBoost = Math.max(player.magnetBoost, pendingBuffs.magnetMs);
    pendingBuffs.magnetMs = 0;
  }
  if (stage.goal === 'boss') spawnFinalBoss();
  const stageIntensity = stage.goal === 'boss' ? 3 : stage.expert ? 2 : stage.offerId ? 1 : 0;
  Sound.setBgmMode(stage.goal === 'boss' ? 'boss' : stage.expert ? 'expert' : 'normal', stageIntensity);
  const stageTitle = stage.expert ? `高手关 ${stage.id - 6}/3 · ${stage.name}` : `第${stage.id}关 · ${stage.name}`;
  showBanner(stageTitle, stage.tagline, stage.expert ? '#ffd54f' : '#7dd3fc', 2.1);
  if (stage.id > 1) Sound.play('stage');
  addRing(player.x, player.y, 130, stage.expert ? '#ffd54f' : '#4fc3f7', 0.6);
  emit('stage_enter', { stage: stage.id, expert: !!stage.expert, offerId: stage.offerId });
}

function spawnFinalBoss() {
  const stage = STAGES[stageIndex];
  const hp = stage.bossHp || 420;
  const offset = 132.6 * WORLD_SCALE;
  const edge = 64 * WORLD_SCALE;
  const bossMinX = W / 2 - PLAYFIELD_HALF_WIDTH + edge;
  const bossMaxX = W / 2 + PLAYFIELD_HALF_WIDTH - edge;
  const oppositeX = player.x < W / 2 ? Math.min(bossMaxX, player.x + offset) : Math.max(bossMinX, player.x - offset);
  finalBoss = {
    id: 'boss-' + runId,
    kind: 'boss',
    isFinalBoss: true,
    x: oppositeX,
    y: Math.max(HUD_TOP + 20 * WORLD_SCALE, 133 * WORLD_SCALE),
    hp,
    maxHp: hp,
    speed: 38 * WORLD_SCALE,
    radius: 34 * WORLD_SCALE,
    color: '#c62828',
    damage: 18,
    exp: 0,
    shootTimer: 0,
    attackTimer: 800,
    warningRemaining: 0,
    warningStartedAt: -1,
    warningPattern: 'fan',
    warningAngle: 0,
    attackSequence: 0,
    phaseTwo: false,
    hitFlash: 0
  };
  enemies.push(finalBoss);
  bossSpawned = true;
  Sound.play('boss');
  addFloatingText(finalBoss.x, finalBoss.y - 52, '终局首领出现!', '#ff5252');
  addRing(finalBoss.x, finalBoss.y, 150, '#ff5252', 0.8);
  screenShake = 8;
}

function spawnElite(plan) {
  const hp = plan.hp || 160;
  enemies.push({
    x: plan.x,
    y: plan.y,
    hp,
    maxHp: hp,
    speed: (62 + STAGES[stageIndex].id * 2) * WORLD_SCALE,
    radius: 17 * WORLD_SCALE,
    color: '#ffb300',
    damage: 14,
    exp: 25,
    kind: 'elite',
    shootTimer: 1300 + plan.index * 400,
    hitFlash: 0
  });
  addRing(plan.x, plan.y, 80, '#ffb300', 0.5);
}

function countNormalEnemies() {
  let n = 0;
  for (const e of enemies) {
    if (e.kind !== 'elite' && e.kind !== 'boss') n++;
  }
  return n;
}

function spawnEnemy() {
  const stage = STAGES[stageIndex];
  if (!stage.pool.length) return null;
  const typeName = pickEnemyType(stage.pool);
  const type = ENEMY_TYPES[typeName];
  const angle = gRand(0, Math.PI * 2);
  const r = 380 * WORLD_SCALE;
  const hp = (CONFIG.enemy.hp + (stageId - 1) * 5) * type.hpMul;
  const enemy = {
    x: player.x + Math.cos(angle) * r,
    y: player.y + Math.sin(angle) * r,
    hp,
    maxHp: hp,
    speed: (CONFIG.enemy.speed + gRand(0, 30)) * type.speedMul * WORLD_SCALE,
    radius: type.radius * WORLD_SCALE,
    color: type.color,
    damage: type.damage,
    exp: type.exp,
    typeName,
    kind: typeName === 'split' ? 'split' : typeName === 'shooter' ? 'shooter' : 'normal',
    shootTimer: 1500,
    hitFlash: 0
  };
  enemies.push(enemy);
  return enemy;
}

function findNearestEnemy() {
  let nearest = null;
  let minD = Infinity;
  for (const e of enemies) {
    if (e.hp <= 0) continue;
    const d = dist(player.x, player.y, e.x, e.y);
    if (d < minD) { minD = d; nearest = e; }
  }
  return nearest;
}

function fire() {
  const target = findNearestEnemy();
  if (!target) return;
  Sound.play('shoot');
  const baseAngle = Math.atan2(target.y - player.y, target.x - player.x);
  const spread = 0.18;
  for (let i = 0; i < player.bulletCount; i++) {
    const offset = (i - (player.bulletCount - 1) / 2) * spread;
    const a = baseAngle + offset;
    const crit = nextGameplayRandom() < player.critChance;
    bullets.push({
      x: player.x, y: player.y,
      vx: Math.cos(a) * CONFIG.bullet.speed * WORLD_SCALE,
      vy: Math.sin(a) * CONFIG.bullet.speed * WORLD_SCALE,
      damage: player.damage * (crit ? player.critDamage : 1),
      life: 1.5,
      pierceLeft: player.pierce,
      echoPending: false,
      echoUsed: false,
      explode: player.explode,
      crit,
      hitIds: new Set()
    });
  }
}

function skillName(id) {
  const skill = CONFIG.skills.find(item => item.id === id);
  return skill ? skill.name : id;
}

function evolutionHintFor(skillId) {
  let best = null;
  for (const ev of EVOLUTIONS) {
    if (player.evolutions[ev.id]) continue;
    if (!ev.skills.some(pair => pair[0] === skillId)) continue;
    const total = ev.skills.reduce((sum, pair) => sum + pair[1], 0);
    const before = ev.skills.reduce((sum, pair) => sum + Math.min(pair[1], player.skillLevels[pair[0]] || 0), 0);
    const preview = Object.assign({}, player.skillLevels);
    preview[skillId] = (preview[skillId] || 0) + 1;
    const after = ev.skills.reduce((sum, pair) => sum + Math.min(pair[1], preview[pair[0]] || 0), 0);
    const missing = ev.skills.filter(pair => (preview[pair[0]] || 0) < pair[1]);
    if (!missing.length) {
      return {
        id: ev.id, name: ev.name, ready: true, active: true, missingCount: 0,
        progressBefore: before, progressAfter: total, total, text: `可进化：${ev.name}`
      };
    }
    const candidate = {
      id: ev.id,
      name: ev.name,
      ready: false,
      active: before > 0,
      missingCount: missing.length,
      progressBefore: before,
      progressAfter: after,
      total,
      text: `${ev.name}：还需${missing.map(pair => `${skillName(pair[0])}Lv${pair[1]}`).join('、')}`
    };
    if (!best || candidate.progressAfter > best.progressAfter || (candidate.progressAfter === best.progressAfter && candidate.missingCount < best.missingCount)) {
      best = candidate;
    }
  }
  return best;
}

function evolutionRecommendationBonus(hint) {
  if (!hint) return 0;
  if (hint.ready) return 100;
  return hint.id === recommendedEvolutionId ? 4.2 : 0.25;
}

function evolutionFocusSkills() {
  const focus = EVOLUTIONS.find(ev => ev.id === recommendedEvolutionId);
  if (!focus || player.evolutions[focus.id]) return [];
  const active = focus.skills.some(pair => (player.skillLevels[pair[0]] || 0) > 0);
  const relevant = active
    ? focus.skills.filter(pair => (player.skillLevels[pair[0]] || 0) < pair[1])
    : focus.skills;
  return relevant.map(pair => pair[0]);
}

function skillOfferWeight(skill) {
  const base = skill.weight || 1;
  return evolutionFocusSkills().includes(skill.id) ? base * 3.5 : base;
}

function checkEvolutions() {
  for (const ev of EVOLUTIONS) {
    if (player.evolutions[ev.id]) continue;
    if (ev.skills.every(pair => (player.skillLevels[pair[0]] || 0) >= pair[1])) {
      player.evolutions[ev.id] = true;
      showBanner(`进化 · ${ev.name}`, ev.desc, '#ffd54f', 2.4);
      addFloatingText(player.x, player.y - 52, `进化：${ev.name}!`, '#ffd54f');
      addRing(player.x, player.y, 160, '#ffd54f', 0.8);
      Sound.play('evolve');
      emit('evolution', { id: ev.id, name: ev.name });
    }
  }
}

function levelRecommendationText() {
  const recommended = levelOptions.find(option => option.recommended) || levelOptions[0];
  if (!recommended) return '选择技能 · 自由构筑';
  return `选择技能 · 推荐：${recommended.hint ? recommended.hint.name : recommended.name}`;
}

function beginLevelUp() {
  if (state === 'win' || state === 'gameover') return;
  const pool = CONFIG.skills.filter(skill => {
    if (skill.id === 'heal' && player.hp >= player.maxHp) return false;
    return (player.skillLevels[skill.id] || 0) < (skill.max || Infinity);
  });
  if (!pool.length) {
    player.hp = player.maxHp;
    score += 100;
    pendingLevelUps = 0;
    addFloatingText(player.x, player.y - 30, '技能已满 +100', '#ffd54f');
    if (pendingStageAdvance || pendingOfferId) resolvePendingStage();
    else { state = 'playing'; stepAccumulator = 0; }
    return;
  }
  const options = [];
  const focusSkillIds = evolutionFocusSkills();
  for (let i = 0; i < 3 && pool.length; i++) {
    const focusPool = i === 0 ? pool.filter(skill => focusSkillIds.includes(skill.id)) : [];
    const picked = focusPool.length
      ? pickWeighted(focusPool)
      : pickWeighted(pool.map(skill => ({
        skill,
        weight: skillOfferWeight(skill)
      }))).skill;
    const option = Object.assign({}, picked, { hint: evolutionHintFor(picked.id), recommended: false });
    options.push(option);
    pool.splice(pool.indexOf(picked), 1);
  }
  if (options.length >= 2) {
    let best = 0;
    let bestValue = -1;
    options.forEach((opt, index) => {
      const currentLevel = player.skillLevels[opt.id] || 0;
      let value = SKILL_VALUE[opt.id] || 0;
      if (opt.id === 'heal' && player.hp <= player.maxHp * 0.4) value += 50;
      value += Math.min(currentLevel, 5) * 0.15;
      value += evolutionRecommendationBonus(opt.hint);
      if (value > bestValue) { bestValue = value; best = index; }
    });
    options[best].recommended = true;
  }
  levelOptions = options;
  stepAccumulator = 0;
  state = 'levelup';
  Sound.play('levelup');
  emit('skill_offer', { options: options.map(o => o.id), pending: pendingLevelUps });
}

function gainExp(amount, defer) {
  if (state === 'win' || state === 'gameover') return;
  if (!(amount > 0)) return;
  player.exp += amount;
  let leveled = false;
  while (player.exp >= player.expNeed) {
    player.exp -= player.expNeed;
    player.level++;
    pendingLevelUps++;
    player.expNeed = Math.floor(CONFIG.levelUp.baseExp * Math.pow(CONFIG.levelUp.expGrowth, player.level - 1));
    leveled = true;
  }
  if (leveled && !defer && state === 'playing') beginLevelUp();
}

function handleLevelUpChoice(x, y) {
  if (state !== 'levelup') return false;
  for (let i = 0; i < levelOptions.length; i++) {
    const rect = levelCardRect(i);
    if (pointIn(rect, x, y)) {
      const option = levelOptions[i];
      Sound.play('select');
      applySkill(option.id);
      emit('skill_pick', { skill: option.id, level: player.skillLevels[option.id] || 0 });
      pendingLevelUps = Math.max(0, pendingLevelUps - 1);
      if (pendingLevelUps > 0) beginLevelUp();
      else resolvePendingStage();
      return true;
    }
  }
  return false;
}

function applySkill(id) {
  player.skillLevels[id] = (player.skillLevels[id] || 0) + 1;
  switch (id) {
    case 'damage': player.damage += 10; break;
    case 'speed': player.fireInterval = Math.max(180, Math.floor(player.fireInterval * 0.88)); break;
    case 'multishot': player.bulletCount = Math.min(9, player.bulletCount + 1); break;
    case 'move': player.speed += 18; break;
    case 'heal': player.hp = Math.min(player.maxHp, player.hp + 40); break;
    case 'magnet': player.magnet += 50 * WORLD_SCALE; break;
    case 'pierce': player.pierce = Math.min(4, player.pierce + 1); break;
    case 'crit': player.critChance = Math.min(0.6, player.critChance + 0.08); player.critDamage += 0.2; break;
    case 'orbit': player.orbitCount = Math.min(5, player.orbitCount + 1); break;
    case 'explode': player.explode = true; break;
    case 'maxhp': player.maxHp += 25; player.hp = player.maxHp; break;
    case 'aura': player.aura += 12; break;
  }
  checkEvolutions();
  addFloatingText(player.x, player.y - 30, '升级!', '#ffd54f');
}

function damageEnemy(e, amount, x, y, isCrit, silent) {
  if (!e || e.hp <= 0) return;
  e.hp -= amount;
  e.hitFlash = 100;
  if (!silent) Sound.play(isCrit ? 'crit' : 'hit');
  addParticle(x, y, '#fff176', 4, 70);
  if (e.hp <= 0) {
    e.hp = 0;
    killEnemy(e);
  }
}

function killEnemy(e) {
  const idx = enemies.indexOf(e);
  if (idx < 0) return;
  enemies.splice(idx, 1);
  Sound.play('enemyDie');
  kills++;
  combo++;
  if (combo > maxCombo) maxCombo = combo;
  comboTimer = COMBO_WINDOW_MS;
  while (highestComboTier < COMBO_MILESTONES.length && combo >= COMBO_MILESTONES[highestComboTier].at) {
    const milestone = COMBO_MILESTONES[highestComboTier];
    highestComboTier++;
    showBanner(`${milestone.at} 连击`, milestone.text, milestone.tier >= 3 ? '#ff8a65' : '#ffd54f', 1.5);
    Sound.play('combo', milestone.tier);
    Sound.setIntensity(Math.max(Sound.intensity, Math.min(3, milestone.tier)));
    emit('combo_milestone', { combo, milestone: milestone.at, tier: milestone.tier });
  }
  if (kills === 1) emit('first_kill', { stage: stageId, kind: e.kind });
  const mult = 1 + Math.floor(combo / 10) * 0.5;
  const base = e.kind === 'boss' ? 100 : 10;
  score += Math.floor(base * mult);
  addParticle(e.x, e.y, e.color, e.kind === 'boss' ? 40 : 12, e.kind === 'boss' ? 220 : 140);
  addRing(e.x, e.y, e.radius * 3, e.color, 0.4);
  if (e.kind === 'boss') {
    e.hp = 0;
    screenShake = 10;
    addFloatingText(e.x, e.y - 30, '首领击败!', '#ffd54f');
    emit('boss_down', {
      bossId: e.id,
      remainingMs: Math.max(0, Math.round(TOTAL_TIME_MS - gameTime)),
      hp: Math.max(0, Math.round(player.hp))
    });
  }
  if (e.kind !== 'boss' && nextGameplayRandom() < 0.04) {
    const types = Object.keys(ITEM_TYPES);
    items.push({ x: e.x, y: e.y, type: types[Math.floor(nextGameplayRandom() * types.length)] });
  }
  if (e.exp > 0) expGems.push({ x: e.x, y: e.y, value: e.exp });
  if (e.kind === 'split' && e.radius > 8) {
    const stage = STAGES[stageIndex];
    for (let i = 0; i < 2; i++) {
      if (countNormalEnemies() >= stage.limit) break;
      const hp = 20 + stageIndex * 2;
      enemies.push({
        x: e.x + gRand(-15, 15), y: e.y + gRand(-15, 15),
        hp, maxHp: hp, speed: e.speed * 1.4, radius: 8 * WORLD_SCALE,
        color: '#ce93d8', damage: 6, exp: 3, kind: 'normal', shootTimer: 0, hitFlash: 0
      });
    }
  }
}

function explodeAt(x, y, radius, damage, capBoss) {
  addRing(x, y, radius, '#ff7043', 0.35);
  addParticle(x, y, '#ff7043', 10, 120);
  Sound.play('explode');
  for (const e of [...enemies]) {
    if (dist(x, y, e.x, e.y) < radius + e.radius) {
      const applied = capBoss && e.kind === 'boss' && e.maxHp > 0 ? Math.min(damage, e.maxHp * 0.10) : damage;
      damageEnemy(e, applied, e.x, e.y, false, true);
    }
  }
}

function damagePlayer(amount) {
  if (player.invincible > 0 || state !== 'playing') return;
  player.hp = Math.max(0, player.hp - amount);
  hitsTaken++;
  Sound.play('hurt');
  player.invincible = 750;
  addParticle(player.x, player.y, '#4fc3f7', 8, 100);
  combo = 0;
  if (!lowHpWarned && player.hp > 0 && player.hp <= player.maxHp * 0.25) {
    lowHpWarned = true;
    showBanner('背水一战', '只剩一口气，反杀就成名场面', '#ff5252', 1.8);
    Sound.play('lowhp');
    Sound.setIntensity(3);
    emit('low_hp', { hp: player.hp });
  }
}

function completeStage() {
  if (state === 'win' || state === 'gameover') return;
  const stage = STAGES[stageIndex];
  emit('stage_exit', { stage: stage.id, reason: 'clear' });
  enemies = [];
  enemyBullets = [];
  pendingEliteSpawns = [];
  pendingStageAdvance = true;
  pendingOfferId = (stage.offerId && !offersShown[stage.offerId]) ? stage.offerId : null;
  activeOffer = null;
  if (pendingLevelUps > 0) beginLevelUp();
  else resolvePendingStage();
}

function resolvePendingStage() {
  if (state === 'win' || state === 'gameover') return;
  if (pendingLevelUps > 0) {
    beginLevelUp();
    return;
  }
  if (pendingOfferId) {
    openOffer(pendingOfferId);
    return;
  }
  if (pendingStageAdvance) {
    advanceStage();
    return;
  }
  state = 'playing';
  stepAccumulator = 0;
  if (!Sound.muted) Sound.startBgm();
}

function advanceStage() {
  const nextId = STAGES[stageIndex].id + 1;
  pendingStageAdvance = false;
  pendingOfferId = null;
  activeOffer = null;
  enterStage(nextId);
  state = 'playing';
  stepAccumulator = 0;
  if (!Sound.muted) Sound.startBgm();
}

// ===== 补给 / 激励视频 =====
function adMode() {
  return (CONFIG.ads && CONFIG.ads.unitId && typeof wx !== 'undefined' && typeof wx.createRewardedVideoAd === 'function')
    ? 'video'
    : 'experience';
}

function openOffer(offerId) {
  const mode = adMode();
  const full = player.hp >= player.maxHp;
  let title;
  let desc;
  let icon;
  let badge;
  if (offerId === 'supply3') {
    title = '应急补给';
    desc = full ? '当前已满血\n下一关开始后无敌 2 秒' : '恢复 40 点生命\n下一关开始后无敌 2 秒';
    icon = '💊';
    badge = '第 3 关末 · 补给卡 → 下一关：裂变';
  } else {
    title = '高手关补给';
    desc = '接下来 3 秒自动吸附经验宝石\n并获得 2 秒保护';
    icon = '🧲';
    badge = '第 6 关末 · 补给卡 → 下一关：疾风';
  }
  offersShown[offerId] = true;
  pendingOfferId = null;
  activeOffer = {
    id: offerId,
    mode,
    title,
    desc,
    icon,
    badge,
    footer: '可直接跳过 · 不领取则无补给增益',
    message: '',
    busy: false,
    claimLabel: mode === 'video' ? '看视频领取' : '免费领取',
    skipLabel: '直接继续'
  };
  state = 'offer';
  stepAccumulator = 0;
  Sound.play('offer');
  emit('offer_show', { offerId, mode });
}

function grantOffer(offerId) {
  if (offersGranted[offerId]) return false;
  offersGranted[offerId] = true;
  if (offerId === 'supply3') {
    player.hp = Math.min(player.maxHp, player.hp + 40);
    pendingBuffs.invincibleMs = Math.max(pendingBuffs.invincibleMs, 2000);
  } else if (offerId === 'supply6') {
    pendingBuffs.magnetMs = Math.max(pendingBuffs.magnetMs, 3000);
    pendingBuffs.invincibleMs = Math.max(pendingBuffs.invincibleMs, 2000);
  }
  addFloatingText(player.x, player.y - 82, rewardNoticeFor(offerId), '#80deea');
  Sound.play('reward');
  emit('offer_result', {
    offerId,
    mode: activeOffer ? activeOffer.mode : adMode(),
    result: 'granted'
  });
  return true;
}

function closeOffer() {
  activeOffer = null;
  resolvePendingStage();
}

function skipOffer() {
  if (!activeOffer) return;
  emit('offer_result', { offerId: activeOffer.id, mode: activeOffer.mode, result: 'skipped' });
  closeOffer();
}

function claimOffer() {
  if (!activeOffer || activeOffer.busy) return;
  if (activeOffer.mode === 'experience') {
    grantOffer(activeOffer.id);
    closeOffer();
    return;
  }
  activeOffer.busy = true;
  activeOffer.message = '';
  startAdRequest(activeOffer.id);
}

function handleOfferTouch(x, y) {
  if (!activeOffer) return;
  const rects = offerRects();
  if (pointIn(rects.claim, x, y)) {
    claimOffer();
    return;
  }
  if (pointIn(rects.skip, x, y)) {
    skipOffer();
  }
}

const Ad = {
  instance: null,
  closeHandler: null,
  errorHandler: null,
  ensure() {
    if (this.instance) return this.instance;
    this.instance = wx.createRewardedVideoAd({ adUnitId: CONFIG.ads.unitId });
    return this.instance;
  },
  attach(req) {
    const inst = this.ensure();
    if (!inst) return inst;
    this.detach();
    const onClose = res => {
      if (adRequest === req) handleAdClose(res);
    };
    const onError = () => {
      if (adRequest === req) failAd(req, 'unavailable');
    };
    if (typeof inst.onClose === 'function') inst.onClose(onClose);
    if (typeof inst.onError === 'function') inst.onError(onError);
    this.closeHandler = onClose;
    this.errorHandler = onError;
    return inst;
  },
  detach() {
    const inst = this.instance;
    if (!inst) return;
    if (this.closeHandler && typeof inst.offClose === 'function') {
      try { inst.offClose(this.closeHandler); } catch (e) {}
    }
    if (this.errorHandler && typeof inst.offError === 'function') {
      try { inst.offError(this.errorHandler); } catch (e) {}
    }
    this.closeHandler = null;
    this.errorHandler = null;
  }
};

function startAdRequest(offerId) {
  adRequestSeq++;
  const req = {
    requestId: 'ad-' + runId + '-' + offerId + '-' + adRequestSeq,
    runId,
    offerId,
    status: 'loading'
  };
  clearAdTimer();
  adRequest = req;
  state = 'adPending';
  stepAccumulator = 0;
  let inst;
  try {
    inst = Ad.attach(req);
  } catch (e) {
    failAd(req, 'unavailable');
    return;
  }
  adLoadTimer = setTimeout(() => {
    if (adRequest === req && req.status === 'loading') failAd(req, 'timeout');
  }, 5000);
  Promise.resolve()
    .then(() => (inst && typeof inst.load === 'function' ? inst.load() : null))
    .then(() => {
      if (adRequest !== req || req.status !== 'loading') return null;
      clearAdTimer();
      if (!inst || typeof inst.show !== 'function') {
        failAd(req, 'unavailable');
        return null;
      }
      req.status = 'showing';
      adShowTimer = setTimeout(() => {
        if (adRequest === req && req.status === 'showing') failAd(req, 'incomplete');
      }, 120000);
      return inst.show();
    })
    .catch(() => {
      if (adRequest === req) failAd(req, 'unavailable');
    });
}

function clearAdTimer() {
  if (adLoadTimer) {
    clearTimeout(adLoadTimer);
    adLoadTimer = null;
  }
  if (adShowTimer) {
    clearTimeout(adShowTimer);
    adShowTimer = null;
  }
  if (adReconcileTimer) {
    clearTimeout(adReconcileTimer);
    adReconcileTimer = null;
  }
}

function failAd(req, reason) {
  if (adRequest !== req) return;
  clearAdTimer();
  adRequest = null;
  Ad.detach();
  if (activeOffer) {
    activeOffer.busy = false;
    activeOffer.message = reason === 'incomplete' ? '未收到观看结果，未发放补给，可重试或继续' : '补给暂不可用，可直接继续';
  }
  if (state === 'adPending') state = 'offer';
  emit('offer_result', {
    offerId: req.offerId,
    mode: 'video',
    result: reason === 'timeout' ? 'timeout' : reason === 'incomplete' ? 'incomplete' : 'unavailable',
    requestId: req.requestId
  });
}

function handleAdClose(res) {
  const req = adRequest;
  if (!req || req.status !== 'showing') return;
  if (req.runId !== runId) {
    clearAdTimer();
    adRequest = null;
    Ad.detach();
    return;
  }
  clearAdTimer();
  adRequest = null;
  Ad.detach();
  if (activeOffer && activeOffer.id === req.offerId) activeOffer.busy = false;
  const completed = !!(res && res.isEnded);
  if (completed) {
    grantOffer(req.offerId);
    if (state === 'adPending') {
      if (backgrounded) {
        activeOffer = null;
        state = 'paused';
        pausedFrom = 'advance';
        stepAccumulator = 0;
        clearJoystick();
      } else {
        closeOffer();
      }
    }
  } else {
    if (state === 'adPending') state = 'offer';
    if (activeOffer) activeOffer.message = '未看完视频，未发放补给';
    emit('offer_result', {
      offerId: req.offerId,
      mode: 'video',
      result: 'closed',
      requestId: req.requestId
    });
  }
}

function shareReport() {
  if (!runReport) return false;
  const badge = runReport.highlights && runReport.highlights[0];
  const highlight = badge ? `「${badge}」` : '';
  const title = runReport.result === 'win'
    ? `我在《弹幕生存》${highlight}通关，得分${runReport.score}，来挑战我！`
    : `我在《弹幕生存》到达第${runReport.stageId}关${highlight}，得分${runReport.score}，来挑战我！`;
  if (typeof wx !== 'undefined' && typeof wx.shareAppMessage === 'function') {
    try {
      wx.shareAppMessage({ title, query: 'from=share' });
      emit('share', { result: runReport.result, score: runReport.score, highlight: badge || null });
      return true;
    } catch (e) {
      return false;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      navigator.clipboard.writeText(title);
      emit('share', { result: runReport.result, score: runReport.score, highlight: badge || null });
      return true;
    } catch (e) {}
  }
  return false;
}

function finishRun(result, reason) {
  if (state === 'win' || state === 'gameover') return;
  if (result !== 'win' && result !== 'gameover') return;
  emit('stage_exit', { stage: stageId, reason });
  if (result === 'win') score += 500;
  state = result;
  runResult = reason;
  player.hp = Math.max(0, Math.min(player.hp, player.maxHp));
  pendingLevelUps = 0;
  levelOptions = [];
  pendingStageAdvance = false;
  pendingOfferId = null;
  activeOffer = null;
  pendingBuffs = { invincibleMs: 0, magnetMs: 0 };
  cancelAdRequest();
  clearJoystick();
  stepAccumulator = 0;
  const beatBest = Number.isFinite(score) && score > bestScore;
  saveBestScore();
  Sound.stopBgm();
  Sound.play(result === 'win' ? 'win' : 'gameover');
  if (result === 'win') {
    addRing(player.x, player.y, 300, '#ffd54f', 1.2);
    screenShake = 6;
  }
  runReport = {
    result,
    reason,
    stageId,
    stage: stageId,
    timeMs: Math.round(Math.min(TOTAL_TIME_MS, gameTime)),
    kills,
    maxCombo,
    hitsTaken,
    newRecord: beatBest,
    evolutions: Object.keys(player.evolutions).filter(id => player.evolutions[id]),
    highlights: buildHighlights(result),
    score,
    bestScore,
    hp: Math.max(0, Math.round(player.hp)),
    bossHp: finalBoss ? Math.max(0, Math.ceil(finalBoss.hp)) : 0
  };
  emit('run_end', {
    result,
    reason,
    score,
    stage: stageId,
    kills,
    maxCombo,
    hitsTaken,
    newRecord: runReport.newRecord,
    evolutions: runReport.evolutions.slice(),
    highlights: runReport.highlights.slice(),
    timeMs: runReport.timeMs,
    hp: runReport.hp
  });
}

function winGame() { finishRun('win', 'boss'); }
function endGame() { finishRun('gameover', 'hp'); }

function fireEnemySpread(e) {
  const ea = Math.atan2(player.y - e.y, player.x - e.x);
  const count = e.kind === 'elite' ? 3 : 1;
  for (let k = 0; k < count; k++) {
    const spreadA = ea + (k - (count - 1) / 2) * 0.3;
    enemyBullets.push({
      x: e.x, y: e.y,
      vx: Math.cos(spreadA) * 170 * WORLD_SCALE, vy: Math.sin(spreadA) * 170 * WORLD_SCALE,
      radius: 5 * WORLD_SCALE, damage: e.damage, life: 4
    });
  }
}

function fireBossVolley(e) {
  const ea = Math.atan2(player.y - e.y, player.x - e.x);
  const count = 7;
  for (let k = 0; k < count; k++) {
    const spreadA = ea + (k - (count - 1) / 2) * 0.22;
    enemyBullets.push({
      x: e.x, y: e.y,
      vx: Math.cos(spreadA) * 200 * WORLD_SCALE, vy: Math.sin(spreadA) * 200 * WORLD_SCALE,
      radius: 5 * WORLD_SCALE, damage: e.damage, life: 4, kind: 'fan'
    });
  }
  addRing(e.x, e.y, 90 * WORLD_SCALE, '#ff5252', 0.35);
}

function isBossRingGap(index) {
  return index <= 3 || (index >= 8 && index <= 11);
}

function fireBossRing(e, baseAngle) {
  const count = 16;
  for (let k = 0; k < count; k++) {
    if (isBossRingGap(k)) continue;
    const angle = baseAngle + k * Math.PI * 2 / count;
    enemyBullets.push({
      x: e.x, y: e.y,
      vx: Math.cos(angle) * 140 * WORLD_SCALE, vy: Math.sin(angle) * 140 * WORLD_SCALE,
      radius: 5 * WORLD_SCALE, damage: 6, life: 4, kind: 'ring'
    });
  }
  addRing(e.x, e.y, 165 * WORLD_SCALE, '#ffab40', 0.45);
}

function enterBossPhaseTwo(e) {
  if (e.phaseTwo) return;
  e.phaseTwo = true;
  e.color = '#ff7043';
  e.attackSequence = 1;
  e.attackTimer = 650;
  e.warningRemaining = 0;
  e.warningStartedAt = -1;
  showBanner('首领 · 二阶段', '盯准缺口，绕开环形弹幕', '#ff8a65', 2.2, 'bottom');
  Sound.play('enrage');
  Sound.setIntensity(3);
  addRing(e.x, e.y, 190 * WORLD_SCALE, '#ffab40', 0.8);
  screenShake = 8;
  emit('boss_phase', { bossId: e.id, phase: 2, hp: Math.max(0, Math.round(e.hp)) });
}

function armBossAttack(e) {
  const useRing = e.phaseTwo && e.attackSequence % 3 === 1;
  e.warningPattern = useRing ? 'ring' : 'fan';
  e.warningAngle = useRing
    ? (Math.floor(e.attackSequence / 2) % 8) * Math.PI / 8
    : Math.atan2(player.y - e.y, player.x - e.x);
  e.warningRemaining = 800;
  e.warningStartedAt = gameTime;
  e.attackSequence++;
  Sound.play('warn');
}

function simulateStep() {
  if (state !== 'playing') return;
  const stage = STAGES[stageIndex];
  const cap = stage.endMs;
  let dtSim = STEP_MS;
  if (gameTime + dtSim > cap - 1e-6) {
    dtSim = Math.max(0, cap - gameTime);
    gameTime = cap;
  } else {
    gameTime += dtSim;
  }
  const dt = dtSim;

  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) combo = 0;
  }
  if (player.invincible > 0) player.invincible = Math.max(0, player.invincible - dt);
  if (player.magnetBoost > 0) player.magnetBoost = Math.max(0, player.magnetBoost - dt);
  if (player.speedBuffTimer > 0) player.speedBuffTimer = Math.max(0, player.speedBuffTimer - dt);

  const effSpeed = getMoveSpeed();
  const beforeX = player.x;
  const beforeY = player.y;
  player.x += joystick.x * effSpeed * dt / 1000;
  player.y += joystick.y * effSpeed * dt / 1000;
  const horizontalInset = PLAYER_RADIUS + 4 * WORLD_SCALE;
  const minX = W / 2 - PLAYFIELD_HALF_WIDTH + horizontalInset;
  const maxX = W / 2 + PLAYFIELD_HALF_WIDTH - horizontalInset;
  const minY = horizontalInset;
  const maxY = H - horizontalInset;
  player.x = Math.max(minX, Math.min(maxX, player.x));
  player.y = Math.max(minY, Math.min(maxY, player.y));
  const trailEnd = playerTrail[playerTrail.length - 1];
  if (!trailEnd || Math.abs(trailEnd.x - player.x) + Math.abs(trailEnd.y - player.y) > 0.8) {
    playerTrail.push({ x: player.x, y: player.y });
    if (playerTrail.length > 10) playerTrail.shift();
  }
  if (!firstMoveEmitted && (Math.abs(player.x - beforeX) > 0.01 || Math.abs(player.y - beforeY) > 0.01)) {
    firstMoveEmitted = true;
    emit('first_move', { stage: stageId });
  }

  for (const plan of pendingEliteSpawns) {
    if (!plan.warned && gameTime + 1e-6 >= plan.warnAt) {
      plan.warned = true;
      eliteWarnings.push(Math.round(gameTime));
      addFloatingText(plan.x, plan.y - 30, '精英来袭!', '#ffb300');
      addRing(plan.x, plan.y, 90, '#ffb300', 0.5);
      Sound.play('warn');
    }
    if (!plan.spawned && gameTime + 1e-6 >= plan.atMs) {
      plan.spawned = true;
      spawnElite(plan);
    }
  }

  if (stage.pool.length && stage.intervalMs > 0 && gameTime - lastSpawn >= stage.intervalMs - 1e-6) {
    if (countNormalEnemies() < stage.limit) spawnEnemy();
    lastSpawn = gameTime;
  }

  if (gameTime - lastFire >= getFireInterval() - 1e-6) {
    fire();
    lastFire = gameTime;
  }

  if (player.orbitCount > 0) {
    const orbitAngle = gameTime / 1000 * 2.2;
    for (let i = 0; i < player.orbitCount; i++) {
      const a = orbitAngle + i * Math.PI * 2 / player.orbitCount;
      const ox = player.x + Math.cos(a) * 65 * WORLD_SCALE;
      const oy = player.y + Math.sin(a) * 65 * WORLD_SCALE;
      for (const e of [...enemies]) {
        if (!e.orbitHit || gameTime - e.orbitHit > 400) {
          if (dist(ox, oy, e.x, e.y) < e.radius + 8 * WORLD_SCALE) {
            damageEnemy(e, player.damage * 0.6, e.x, e.y, false, true);
            e.orbitHit = gameTime;
          }
        }
      }
    }
  }

  if (player.aura > 0) {
    player.auraTimer += dt;
    if (player.auraTimer >= 250 - 1e-6) {
      player.auraTimer = Math.max(0, player.auraTimer - 250);
      player.auraTicks++;
      const radius = (player.evolutions.starRing && player.auraTicks % 5 === 0) ? 135 * WORLD_SCALE : 90 * WORLD_SCALE;
      player.auraRadius = radius;
      lastAuraRadius = radius;
      for (const e of [...enemies]) {
        if (dist(player.x, player.y, e.x, e.y) < radius + e.radius) {
          damageEnemy(e, player.aura, e.x, e.y, false, true);
        }
      }
      addRing(player.x, player.y, radius, '#ffb74d', 0.25);
    }
  }

  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx * dt / 1000;
    b.y += b.vy * dt / 1000;
    b.life -= dt / 1000;
    let removed = false;
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      if (b.hitIds.has(e)) continue;
      if (dist(b.x, b.y, e.x, e.y) < e.radius + BULLET_RADIUS) {
        b.hitIds.add(e);
        if (b.echoPending) {
          b.echoPending = false;
          if (player.evolutions.echo) {
            lastEchoDamage = player.damage * 0.35;
            explodeAt(b.x, b.y, 55, lastEchoDamage);
          }
        }
        damageEnemy(e, b.damage, b.x, b.y, b.crit, false);
        if (b.explode) explodeAt(b.x, b.y, 55, b.damage * 0.5);
        if (b.pierceLeft > 0) {
          b.pierceLeft--;
          if (player.evolutions.echo && !b.echoUsed) {
            b.echoUsed = true;
            b.echoPending = true;
          }
        } else {
          bullets.splice(i, 1);
          removed = true;
        }
        break;
      }
    }
    if (!removed && (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20)) {
      bullets.splice(i, 1);
    }
  }

  for (const e of [...enemies]) {
    if (e.hp <= 0) continue;
    const a = Math.atan2(player.y - e.y, player.x - e.x);
    e.x += Math.cos(a) * e.speed * dt / 1000;
    e.y += Math.sin(a) * e.speed * dt / 1000;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.isFinalBoss) {
      if (!e.phaseTwo && e.hp <= e.maxHp * 0.5) enterBossPhaseTwo(e);
      if (e.warningRemaining > 0) {
        e.warningRemaining -= dt;
        if (e.warningRemaining <= 1e-6) {
          e.warningRemaining = 0;
          bossWarnings.push({
            startMs: e.warningStartedAt,
            fireMs: gameTime,
            durationMs: gameTime - e.warningStartedAt,
            pattern: e.warningPattern
          });
          if (e.warningPattern === 'ring') fireBossRing(e, e.warningAngle);
          else fireBossVolley(e);
          e.attackTimer = 1300;
        }
      } else {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          armBossAttack(e);
        }
      }
    } else if (e.kind === 'shooter' || e.kind === 'elite') {
      e.shootTimer -= dt;
      if (e.shootTimer <= 0) {
        fireEnemySpread(e);
        e.shootTimer = e.kind === 'elite' ? 1600 : 2000;
      }
    }
    if (player.invincible <= 0 && dist(e.x, e.y, player.x, player.y) < e.radius + PLAYER_RADIUS) {
      damagePlayer(e.damage);
    }
  }
  if (player.hp <= 0) {
    finishRun('gameover', 'hp');
    return;
  }

  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const b = enemyBullets[i];
    b.x += b.vx * dt / 1000;
    b.y += b.vy * dt / 1000;
    b.life -= dt / 1000;
    if (dist(b.x, b.y, player.x, player.y) < b.radius + PLAYER_RADIUS) {
      if (player.invincible <= 0) {
        damagePlayer(b.damage);
        enemyBullets.splice(i, 1);
        continue;
      }
    }
    if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) enemyBullets.splice(i, 1);
  }
  if (player.hp <= 0) {
    finishRun('gameover', 'hp');
    return;
  }

  for (let i = expGems.length - 1; i >= 0; i--) {
    const g = expGems[i];
    const d = dist(g.x, g.y, player.x, player.y);
    const pulled = player.magnetBoost > 0 || d < player.magnet;
    if (pulled) {
      const a = Math.atan2(player.y - g.y, player.x - g.x);
      const speed = ((player.magnetBoost > 0 ? 500 : 300) + Math.max(0, player.magnet - d) * 2) * WORLD_SCALE;
      const stepLen = Math.min(d, speed * dt / 1000);
      g.x += Math.cos(a) * stepLen;
      g.y += Math.sin(a) * stepLen;
    }
    if (dist(g.x, g.y, player.x, player.y) < PLAYER_RADIUS + 6 * WORLD_SCALE) {
      Sound.play('exp');
      expGems.splice(i, 1);
      player.gemsPicked++;
      if (player.evolutions.lightstrike && player.gemsPicked % LIGHTSTRIKE.gemInterval === 0) triggerLightstrikePulse();
      gainExp(g.value, true);
    }
  }

  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (dist(item.x, item.y, player.x, player.y) < PLAYER_RADIUS + 14 * WORLD_SCALE) {
      Sound.play('item');
      const label = ITEM_TYPES[item.type].label;
      addFloatingText(player.x, player.y - 40, label, ITEM_TYPES[item.type].color);
      if (item.type === 'heal') player.hp = Math.min(player.maxHp, player.hp + 25);
      if (item.type === 'magnet') player.magnetBoost = Math.max(player.magnetBoost, 3000);
      if (item.type === 'nuke') explodeAt(player.x, player.y, Math.max(W, H), 500 + player.damage * 5, true);
      if (item.type === 'freezetime') {
        for (const e of enemies) e.speed *= 0.35;
      }
      items.splice(i, 1);
    }
  }

  for (let i = rings.length - 1; i >= 0; i--) {
    rings[i].life -= dt / 1000;
    rings[i].r += (rings[i].maxR - rings[i].r) * Math.min(1, dt / 120);
    if (rings[i].life <= 0) rings.splice(i, 1);
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt / 1000;
    p.y += p.vy * dt / 1000;
    p.vx *= 0.95;
    p.vy *= 0.95;
    p.life -= p.decay * dt / 1000;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    floatingTexts[i].y -= 30 * dt / 1000;
    floatingTexts[i].life -= dt / 800;
    if (floatingTexts[i].life <= 0) floatingTexts.splice(i, 1);
  }

  if (player.hp <= 0) {
    player.hp = 0;
    finishRun('gameover', 'hp');
    return;
  }
  if (bossSpawned && finalBoss && finalBoss.hp <= 0) {
    finishRun('win', 'boss');
    return;
  }
  if (stage.goal === 'boss') {
    if (gameTime + 1e-6 >= TOTAL_TIME_MS) {
      finishRun('gameover', 'timeout');
      return;
    }
  } else if (gameTime + 1e-6 >= stage.endMs) {
    completeStage();
    return;
  }
  if (pendingLevelUps > 0) beginLevelUp();
}

function update(dt) {
  if (state !== 'playing') return;
  stepAccumulator += dt;
  let guard = 0;
  while (stepAccumulator >= STEP_MS - 1e-9 && state === 'playing' && guard < 16) {
    stepAccumulator -= STEP_MS;
    if (stepAccumulator < 1e-9) stepAccumulator = 0;
    simulateStep();
    guard++;
  }
}

function getFireInterval() {
  return player.fireInterval
    * (player.evolutions.lightstrike ? LIGHTSTRIKE.permanentAttackInterval : 1)
    * (player.speedBuffTimer > 0 ? LIGHTSTRIKE.pulseAttackInterval : 1);
}

function getMoveSpeed() {
  return player.speed * WORLD_SCALE
    * (player.evolutions.lightstrike ? LIGHTSTRIKE.permanentMoveSpeed : 1)
    * (player.speedBuffTimer > 0 ? LIGHTSTRIKE.pulseMoveSpeed : 1);
}

function triggerLightstrikePulse() {
  player.speedBuffTimer = LIGHTSTRIKE.boostMs;
  addFloatingText(player.x, player.y - 46, '追光触发!', '#80deea');
  addRing(player.x, player.y, LIGHTSTRIKE.radius * WORLD_SCALE, '#80deea', 0.35);
  Sound.play('lightstrike');
  const damage = LIGHTSTRIKE.baseDamage + player.damage * LIGHTSTRIKE.damageMultiplier;
  for (const e of [...enemies]) {
    if (dist(player.x, player.y, e.x, e.y) < LIGHTSTRIKE.radius * WORLD_SCALE + e.radius) {
      damageEnemy(e, damage, e.x, e.y, false, true);
    }
  }
}

// ===== 渲染 =====
function roundedRectPath(x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius || 0, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fillRoundRect(x, y, w, h, radius, fill, stroke, lineWidth) {
  if (w <= 0 || h <= 0) return;
  if (fill) {
    ctx.fillStyle = fill;
    roundedRectPath(x, y, w, h, radius);
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth || 1.5;
    roundedRectPath(x, y, w, h, radius);
    ctx.stroke();
  }
}

function linearGradient(x0, y0, x1, y1, stops, fallback) {
  let style = fallback || null;
  try {
    if (typeof ctx.createLinearGradient === 'function') {
      const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
      if (gradient && typeof gradient.addColorStop === 'function') {
        for (const stop of stops) gradient.addColorStop(stop[0], stop[1]);
        style = gradient;
      }
    }
  } catch (e) {}
  return style;
}

function radialGradient(x0, y0, r0, x1, y1, r1, stops, fallback) {
  let style = fallback || null;
  try {
    if (typeof ctx.createRadialGradient === 'function') {
      const gradient = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      if (gradient && typeof gradient.addColorStop === 'function') {
        for (const stop of stops) gradient.addColorStop(stop[0], stop[1]);
        style = gradient;
      }
    }
  } catch (e) {}
  return style;
}

function drawButton(rect, label, fill, stroke, textColor, fontSize) {
  ctx.save();
  const radius = Math.min(14, rect.h / 2);
  fillRoundRect(rect.x, rect.y, rect.w, rect.h, radius, fill);
  try {
    if (typeof ctx.createLinearGradient === 'function') {
      const gloss = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
      gloss.addColorStop(0, 'rgba(255,255,255,0.18)');
      gloss.addColorStop(0.45, 'rgba(255,255,255,0)');
      gloss.addColorStop(1, 'rgba(0,0,0,0.18)');
      ctx.fillStyle = gloss;
      roundedRectPath(rect.x, rect.y, rect.w, rect.h, radius);
      ctx.fill();
    }
  } catch (e) {}
  fillRoundRect(rect.x, rect.y, rect.w, rect.h, radius, null, stroke, 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = textColor;
  ctx.font = `bold ${fontSize || 18}px sans-serif`;
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + (fontSize || 18) / 2 - 2);
  ctx.restore();
}

function drawPills(items, centerX, startY, maxWidth, fill, stroke, textColor) {
  const h = 24;
  const gap = 6;
  const rowGap = 6;
  const rows = [];
  let row = [];
  let used = 0;
  for (const text of items) {
    const width = Math.min(maxWidth, Math.max(52, Math.ceil(String(text).length * 11.5 + 18)));
    if (row.length && used + gap + width > maxWidth) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push({ text, w: width });
    used += (row.length > 1 ? gap : 0) + width;
  }
  if (row.length) rows.push(row);
  let y = startY;
  for (const pills of rows) {
    const total = pills.reduce((sum, pill) => sum + pill.w, 0) + gap * (pills.length - 1);
    let x = centerX - total / 2;
    for (const pill of pills) {
      fillRoundRect(x, y, pill.w, h, 12, fill, stroke, 1.2);
      ctx.fillStyle = textColor;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pill.text, x + pill.w / 2, y + 16);
      x += pill.w + gap;
    }
    y += h + rowGap;
  }
  return y;
}

function drawBanner() {
  if (!banner || state !== 'playing' || banner.life <= 0) return;
  const ratio = banner.decay > 0 ? banner.life / banner.decay : 0;
  const alpha = Math.min(1, ratio * 4);
  const w = Math.min(W - 32, 324);
  const h = banner.subtitle ? 64 : 46;
  const x = (W - w) / 2;
  const y = banner.placement === 'bottom'
    ? H - h - 44 + (1 - ratio) * 8
    : H * 0.26 + (1 - ratio) * 8;
  ctx.save();
  ctx.globalAlpha = alpha;
  fillRoundRect(x, y, w, h, 16, 'rgba(8,16,32,0.92)', banner.color, 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = banner.color;
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(banner.title, W / 2, y + 27);
  if (banner.subtitle) {
    ctx.fillStyle = '#e2edf8';
    ctx.font = '13px sans-serif';
    ctx.fillText(banner.subtitle, W / 2, y + 49);
  }
  ctx.restore();
}

function drawEnemy(e) {
  const r = e.radius;
  const color = e.hitFlash > 0 ? '#ffffff' : e.color;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.globalAlpha = 0.15;
  ctx.fillStyle = e.color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = Math.max(1, r * 0.12);
  if (e.kind === 'boss') {
    const pulse = (e.phaseTwo ? 1.34 : 1.25) + Math.sin(gameTime / (e.phaseTwo ? 110 : 150)) * 0.05;
    ctx.strokeStyle = e.phaseTwo ? 'rgba(255,171,64,0.68)' : 'rgba(255,82,82,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,235,59,0.24)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === 'elite') {
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.18);
    ctx.lineTo(r * 1.05, 0);
    ctx.lineTo(0, r * 1.18);
    ctx.lineTo(-r * 1.05, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.typeName === 'fast') {
    ctx.rotate(Math.atan2(player.y - e.y, player.x - e.x) + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.3);
    ctx.lineTo(r, r * 0.9);
    ctx.lineTo(0, r * 0.45);
    ctx.lineTo(-r, r * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (e.typeName === 'tank') {
    fillRoundRect(-r * 0.9, -r * 0.9, r * 1.8, r * 1.8, r * 0.38, color, 'rgba(255,255,255,0.34)', ctx.lineWidth);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    fillRoundRect(-r * 0.45, -r * 0.45, r * 0.9, r * 0.9, r * 0.18, 'rgba(255,255,255,0.2)');
  } else if (e.typeName === 'split' || e.kind === 'split') {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(20,12,40,0.5)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.arc(-r * 0.52, -r * 0.45, r * 0.17, 0, Math.PI * 2);
    ctx.arc(r * 0.52, -r * 0.45, r * 0.17, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.typeName === 'shooter') {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3 + Math.PI / 6;
      const px = Math.cos(angle) * r * 1.08;
      const py = Math.sin(angle) * r * 1.08;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(10,40,55,0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5c1010';
    ctx.beginPath();
    ctx.arc(-r * 0.34, -r * 0.22, r * 0.17, 0, Math.PI * 2);
    ctx.arc(r * 0.34, -r * 0.22, r * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (e.kind === 'boss') {
    ctx.fillStyle = '#ffeb3b';
    ctx.font = `bold ${Math.max(10, 12 * WORLD_SCALE)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(e.phaseTwo ? '首领 II' : '首领', e.x, e.y + 4);
  } else if (e.kind === 'elite') {
    ctx.fillStyle = '#4e342e';
    ctx.font = `bold ${Math.max(9, 10.5 * WORLD_SCALE)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('精英', e.x, e.y + 4);
  }
  const bw = e.kind === 'boss' ? 80 : 28;
  const bh = e.kind === 'boss' ? 5 : 3;
  const by = e.y - r - 10;
  fillRoundRect(e.x - bw / 2, by, bw, bh, bh / 2, 'rgba(8,14,28,0.75)');
  const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
  if (ratio > 0) fillRoundRect(e.x - bw / 2, by, Math.max(1.5, bw * ratio), bh, bh / 2, e.kind === 'boss' ? '#ffd54f' : '#ff6b6b');
  if (e.isFinalBoss && e.warningRemaining > 0) drawBossTelegraph(e);
}

function drawBossTelegraph(e) {
  const radius = 170 * WORLD_SCALE;
  if (e.warningPattern === 'ring') {
    const count = 16;
    ctx.strokeStyle = 'rgba(255,171,64,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let k = 0; k < count; k++) {
      if (isBossRingGap(k)) continue;
      const angle = e.warningAngle + k * Math.PI * 2 / count;
      ctx.moveTo(e.x + Math.cos(angle) * e.radius, e.y + Math.sin(angle) * e.radius);
      ctx.lineTo(e.x + Math.cos(angle) * radius, e.y + Math.sin(angle) * radius);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(129,199,132,0.8)';
    ctx.lineWidth = 4;
    for (const center of [e.warningAngle + Math.PI * 3 / 16, e.warningAngle + Math.PI * 19 / 16]) {
      ctx.beginPath();
      ctx.arc(e.x, e.y, radius, center - 0.84, center + 0.84);
      ctx.stroke();
    }
    return;
  }
  const angle = Math.atan2(player.y - e.y, player.x - e.x);
  ctx.fillStyle = 'rgba(255,82,82,0.16)';
  ctx.strokeStyle = 'rgba(255,112,67,0.58)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(e.x, e.y);
  ctx.arc(e.x, e.y, radius, angle - 0.68, angle + 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function evolutionText() {
  const list = [];
  for (const ev of EVOLUTIONS) if (player.evolutions[ev.id]) list.push(ev.name);
  return list.length ? list.join('、') : '无';
}

function draw() {
  ctx.save();
  if (screenShake > 0 && !weakMotion) {
    ctx.translate(rand(-screenShake, screenShake), rand(-screenShake, screenShake));
  }
  ctx.fillStyle = linearGradient(0, 0, 0, H, [
    [0, '#0a1124'],
    [0.48, '#14213d'],
    [1, '#0d162c']
  ], '#101a32');
  ctx.fillRect(0, 0, W, H);
  const centerGlow = radialGradient(W / 2, H * 0.48, 20, W / 2, H * 0.48, Math.max(W, H) * 0.7, [
    [0, 'rgba(79,195,247,0.13)'],
    [0.55, 'rgba(63,81,181,0.05)'],
    [1, 'rgba(8,14,30,0)']
  ], null);
  if (centerGlow) {
    ctx.fillStyle = centerGlow;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.strokeStyle = 'rgba(100,150,220,0.09)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  for (const g of expGems) {
    const pulse = 1 + Math.sin(gameTime / 180 + g.x * 0.02) * 0.12;
    ctx.fillStyle = player.magnetBoost > 0 ? 'rgba(66,165,245,0.16)' : 'rgba(102,187,106,0.14)';
    ctx.beginPath();
    ctx.arc(g.x, g.y, 12 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = player.magnetBoost > 0 ? '#42a5f5' : '#66bb6a';
    ctx.beginPath();
    ctx.moveTo(g.x, g.y - 7.5 * pulse);
    ctx.lineTo(g.x + 5.5 * pulse, g.y);
    ctx.lineTo(g.x, g.y + 7.5 * pulse);
    ctx.lineTo(g.x - 5.5 * pulse, g.y);
    ctx.closePath();
    ctx.fill();
  }

  for (const e of enemies) {
    drawEnemy(e);
  }

  for (const b of bullets) {
    const radius = b.crit ? 7 * WORLD_SCALE : BULLET_RADIUS;
    ctx.fillStyle = b.crit ? 'rgba(255,82,82,0.2)' : 'rgba(255,241,118,0.18)';
    ctx.beginPath(); ctx.arc(b.x, b.y, radius * 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = b.crit ? '#ff5252' : CONFIG.bullet.color;
    ctx.beginPath(); ctx.arc(b.x, b.y, radius, 0, Math.PI * 2); ctx.fill();
  }
  for (const b of enemyBullets) {
    ctx.fillStyle = b.kind === 'ring' ? 'rgba(255,171,64,0.3)' : 'rgba(255,64,129,0.3)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius * 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = b.kind === 'ring' ? '#ffab40' : '#ff4081';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill();
  }
  for (const item of items) {
    const pulse = 1 + Math.sin(gameTime / 150) * 0.08;
    ctx.fillStyle = ITEM_TYPES[item.type].color;
    ctx.globalAlpha = 0.2 + Math.sin(gameTime / 150) * 0.1;
    ctx.beginPath(); ctx.arc(item.x, item.y, 22 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    fillRoundRect(item.x - 15 * pulse, item.y - 15 * pulse, 30 * pulse, 30 * pulse, 10 * pulse, 'rgba(16,28,52,0.9)', ITEM_TYPES[item.type].color, 1.5);
    ctx.textAlign = 'center';
    ctx.font = '18px sans-serif';
    ctx.fillText(ITEM_TYPES[item.type].icon, item.x, item.y + 6);
  }

  if (player.orbitCount > 0) {
    const orbitAngle = gameTime / 1000 * 2.2;
    for (let i = 0; i < player.orbitCount; i++) {
      const a = orbitAngle + i * Math.PI * 2 / player.orbitCount;
      const ox = player.x + Math.cos(a) * 65 * WORLD_SCALE;
      const oy = player.y + Math.sin(a) * 65 * WORLD_SCALE;
      ctx.fillStyle = '#b39ddb';
      ctx.beginPath(); ctx.arc(ox, oy, 8 * WORLD_SCALE, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(179,157,219,0.3)';
      ctx.beginPath(); ctx.arc(ox, oy, 14 * WORLD_SCALE, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (player.aura > 0) {
    ctx.strokeStyle = 'rgba(255,183,77,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(player.x, player.y, player.auraRadius || 90 * WORLD_SCALE, 0, Math.PI * 2); ctx.stroke();
    if (player.evolutions.starRing) {
      ctx.strokeStyle = 'rgba(255,213,79,0.22)';
      ctx.beginPath(); ctx.arc(player.x, player.y, 135 * WORLD_SCALE, 0, Math.PI * 2); ctx.stroke();
    }
  }
  for (const ring of rings) {
    ctx.globalAlpha = Math.min(1, ring.life / ring.decay);
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  if (player.invincible <= 0 || Math.floor(gameTime / 100) % 2 === 0) {
    const trailColor = supporterUnlocked ? '#ffd54f' : '#4fc3f7';
    for (let i = 0; i < playerTrail.length; i++) {
      const point = playerTrail[i];
      ctx.globalAlpha = ((i + 1) / playerTrail.length) * (supporterUnlocked ? 0.24 : 0.16);
      ctx.fillStyle = trailColor;
      ctx.beginPath();
      ctx.arc(point.x, point.y, PLAYER_RADIUS * (0.35 + i * 0.055), 0, Math.PI * 2);
      ctx.fill();
      if (supporterUnlocked && !weakMotion && i % 2 === 0) {
        const size = 3 + (i % 3);
        ctx.fillRect(point.x - size / 2, point.y - 0.6, size, 1.2);
        ctx.fillRect(point.x - 0.6, point.y - size / 2, 1.2, size);
      }
    }
    ctx.globalAlpha = supporterUnlocked ? 0.22 : 0.16;
    ctx.fillStyle = trailColor;
    ctx.beginPath(); ctx.arc(player.x, player.y, PLAYER_RADIUS * 1.85, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = radialGradient(player.x - PLAYER_RADIUS * 0.35, player.y - PLAYER_RADIUS * 0.4, 1, player.x, player.y, PLAYER_RADIUS * 1.4, [
      [0, '#b3e5fc'],
      [0.55, CONFIG.player.color],
      [1, '#0277bd']
    ], CONFIG.player.color);
    ctx.beginPath(); ctx.arc(player.x, player.y, PLAYER_RADIUS, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(225,245,254,0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(player.x, player.y, PLAYER_RADIUS, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0277bd';
    ctx.beginPath(); ctx.arc(player.x - 4, player.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(player.x + 4, player.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  if (player.invincible > 0) {
    ctx.strokeStyle = 'rgba(129,212,250,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x, player.y, PLAYER_RADIUS + 5 + Math.sin(gameTime / 60) * 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const p of particles) {
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const t of floatingTexts) {
    ctx.globalAlpha = t.life;
    ctx.fillStyle = t.color;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
  if (state === 'playing' && player.hp > 0 && player.hp <= player.maxHp * 0.25) {
    const pulse = 0.1 + 0.05 * Math.sin(gameTime / 130);
    const edge = linearGradient(0, 0, 0, H, [
      [0, `rgba(239,83,80,${pulse + 0.12})`],
      [0.24, 'rgba(239,83,80,0)'],
      [0.76, 'rgba(239,83,80,0)'],
      [1, `rgba(239,83,80,${pulse + 0.12})`]
    ], null);
    if (edge) {
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = `rgba(239,83,80,${pulse})`;
      ctx.fillRect(0, 0, W, 10);
      ctx.fillRect(0, H - 10, W, 10);
    }
  }

  if (state === 'playing' && joystick.active) {
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(joystick.cx, joystick.cy, joystick.maxR, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(joystick.cx + joystick.x * joystick.maxR, joystick.cy + joystick.y * joystick.maxR, 18, 0, Math.PI * 2);
    ctx.fill();
  }

  // HUD
  if (state !== 'start' && state !== 'shop' && state !== 'win' && state !== 'gameover') {
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`分数: ${score}  击杀: ${kills}`, 16, HUD_TOP);
  ctx.fillText(`等级: ${player.level}`, 16, HUD_TOP + 22);
  fillRoundRect(16, HUD_TOP + 32, 120, 8, 4, 'rgba(8,14,28,0.72)');
  const hpRatio = Math.max(0, Math.min(1, player.hp / player.maxHp));
  if (hpRatio > 0) fillRoundRect(16, HUD_TOP + 32, Math.max(2, 120 * hpRatio), 8, 4, hpRatio <= 0.25 ? '#ff5252' : '#4caf50');
  fillRoundRect(16, HUD_TOP + 46, 120, 6, 3, 'rgba(8,14,28,0.72)');
  const expRatio = Math.max(0, Math.min(1, player.exp / player.expNeed));
  if (expRatio > 0) fillRoundRect(16, HUD_TOP + 46, Math.max(2, 120 * expRatio), 6, 3, '#42a5f5');

  const mr = muteRect();
  fillRoundRect(mr.x, mr.y, mr.w, mr.h, 10, Sound.muted ? 'rgba(255,255,255,0.06)' : 'rgba(79,195,247,0.14)', 'rgba(255,255,255,0.16)', 1);
  ctx.fillStyle = Sound.muted ? '#8c9bb0' : '#d9ecff';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(Sound.muted ? '声音:关' : '声音:开', mr.x + mr.w / 2, mr.y + 9);
  const wr = weakMotionRect();
  fillRoundRect(wr.x, wr.y, wr.w, wr.h, 10, weakMotion ? 'rgba(255,213,79,0.14)' : 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.16)', 1);
  ctx.fillStyle = weakMotion ? '#ffe082' : '#d9ecff';
  ctx.textAlign = 'center';
  ctx.fillText(weakMotion ? '动效:省' : '动效:全', wr.x + wr.w / 2, wr.y + 9);
  const vr = volumeRect();
  fillRoundRect(vr.x, vr.y, vr.w, vr.h, 10, 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.16)', 1);
  ctx.fillStyle = '#d9ecff';
  ctx.fillText(Sound.volumeLabel(), vr.x + vr.w / 2, vr.y + 9);
  ctx.textBaseline = 'alphabetic';

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ddd';
  ctx.font = '14px sans-serif';
  const stage = STAGES[stageIndex];
  const remain = Math.max(0, Math.ceil((stage.endMs - gameTime) / 1000));
  ctx.fillText(`第${stageId}关 · 剩${remain}s`, W - 16, TOP_RIGHT_Y);
  if (stage.expert) {
    ctx.fillStyle = '#ffd54f';
    ctx.fillText(`高手关 ${stageId - 6}/3`, W - 16, TOP_RIGHT_Y + 20);
  } else if (stage.offerId && !offersShown[stage.offerId]) {
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`🎁 关末补给卡 ${remain}s`, W - 16, TOP_RIGHT_Y + 20);
  }
  if (combo > 1) {
    ctx.textAlign = 'center';
    ctx.fillStyle = combo >= 25 ? '#ff5252' : '#ffd54f';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`${combo} 连击  x${(1 + Math.floor(combo / 10) * 0.5).toFixed(1)}`, W / 2, HUD_TOP + 64);
  }
  if (finalBoss && finalBoss.hp > 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb74d';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`${finalBoss.phaseTwo ? '首领Ⅱ' : '首领'} HP ${Math.ceil(finalBoss.hp)}/${finalBoss.maxHp}`, W / 2, HUD_TOP + 92);
    const bossBarW = Math.min(180, W - 190);
    fillRoundRect(W / 2 - bossBarW / 2, HUD_TOP + 110, bossBarW, 8, 4, 'rgba(8,14,28,0.78)');
    const bossRatio = Math.max(0, Math.min(1, finalBoss.hp / finalBoss.maxHp));
    if (bossRatio > 0) fillRoundRect(W / 2 - bossBarW / 2, HUD_TOP + 110, Math.max(2, bossBarW * bossRatio), 8, 4, '#ff5252');
  }
  const pipW = 12;
  const pipGap = 5;
  const pipsWidth = 9 * pipW + 8 * pipGap;
  const pipX = (W - pipsWidth) / 2;
  for (let i = 0; i < 9; i++) {
    const fill = i < stageId - 1 || (state === 'win' && i === 8) ? '#4fc3f7' : i === stageId - 1 ? '#ffd54f' : 'rgba(255,255,255,0.16)';
    fillRoundRect(pipX + i * (pipW + pipGap), H - 24, pipW, 4, 2, fill);
  }
  ctx.textBaseline = 'alphabetic';
  drawBanner();
  }

  // 开始界面
  if (state === 'start') {
    ctx.fillStyle = linearGradient(0, 0, 0, H, [
      [0, 'rgba(6,12,28,0.97)'],
      [0.5, 'rgba(8,16,34,0.94)'],
      [1, 'rgba(4,8,20,0.98)']
    ], 'rgba(6,12,26,0.95)');
    ctx.fillRect(0, 0, W, H);
    const drift = Date.now() / 70;
    for (let i = 0; i < 16; i++) {
      const px = (i * 73 + drift * ((i % 3) + 1)) % (W + 16) - 8;
      const py = (i * 97) % Math.max(120, H * 0.72) + 10;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,213,79,0.16)' : 'rgba(125,211,252,0.13)';
      ctx.beginPath();
      ctx.arc(px, py, i % 4 === 0 ? 2.2 : 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    const titleY = startTitleY();
    ctx.strokeStyle = 'rgba(79,195,247,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(W / 2, titleY - 10, 68, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,213,79,0.1)';
    ctx.beginPath(); ctx.arc(W / 2, titleY - 10, 92, 0, Math.PI * 2); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('弹幕生存', W / 2, titleY);
    ctx.fillStyle = '#e2edf8';
    ctx.font = '15px sans-serif';
    ctx.fillText('120 秒 · 九关 · 三系进化', W / 2, titleY + 34);
    if (bestScore > 0) {
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(`历史最高 ${bestScore}`, W / 2, titleY - 52);
    }
    ctx.fillStyle = '#9fd8ff';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('2 秒懂 · 10 秒会 · 2 分钟一局', W / 2, titleY + 55);

    const previews = [
      { icon: '⚔️', name: '火力', sub: '三选一' },
      { icon: '🛰️', name: '星环', sub: '可进化' },
      { icon: '🔥', name: '回响', sub: '清屏连锁' }
    ];
    const cardsY = titleY + 66;
    const cardsW = Math.min(W - 32, 318);
    const gap = 8;
    const cardW = (cardsW - gap * 2) / 3;
    for (let i = 0; i < previews.length; i++) {
      const cx = (W - cardsW) / 2 + i * (cardW + gap);
      fillRoundRect(cx, cardsY, cardW, 54, 12, i === 1 ? 'rgba(255,213,79,0.10)' : 'rgba(16,30,56,0.88)', i === 1 ? 'rgba(255,213,79,0.48)' : 'rgba(79,195,247,0.34)', 1.2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(`${previews[i].icon} ${previews[i].name}`, cx + cardW / 2, cardsY + 23);
      ctx.fillStyle = i === 1 ? '#ffd54f' : '#8fb5d8';
      ctx.font = '10px sans-serif';
      ctx.fillText(previews[i].sub, cx + cardW / 2, cardsY + 42);
    }
    const roadY = cardsY + 62;
    const roadW = Math.min(W - 32, 330);
    fillRoundRect((W - roadW) / 2, roadY, roadW, 29, 14, 'rgba(13,26,48,0.9)', 'rgba(79,195,247,0.28)', 1);
    ctx.fillStyle = '#d7e7f8';
    ctx.font = '11px sans-serif';
    ctx.fillText('10s 初阵 → 30s 补给卡 → 70s 高手关 → 100s 首领', W / 2, roadY + 19);

    const buttonY = startButtonY();
    const metricW = Math.min(W - 40, 272);
    const metricY = buttonY - 54;
    fillRoundRect((W - metricW) / 2, metricY, metricW, 24, 12, 'rgba(16,30,56,0.72)', 'rgba(255,255,255,0.1)', 1);
    ctx.fillStyle = '#b9cce0';
    ctx.font = '11px sans-serif';
    ctx.fillText('🕹 左侧拖动 · 自动攻击 · 第 3 / 6 关末领补给', W / 2, metricY + 16);
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 380);
    drawButton({ x: W / 2 - 110, y: buttonY, w: 220, h: 56 }, '点击开始', '#1565c0', `rgba(125,211,252,${0.65 + pulse * 0.35})`, '#ffffff', 22);
    ctx.fillStyle = '#ffd54f';
    ctx.font = '13px sans-serif';
    ctx.fillText('点击任意位置开始 · 首次点击自动解锁声音', W / 2, buttonY + 80);
    const sr = supportRect();
    const supportText = supporterUnlocked ? '★ 星辉赞助者 · 拖尾已解锁' : '★ 支持作者 · 解锁星辉拖尾';
    fillRoundRect(sr.x, sr.y, sr.w, sr.h, 17, supporterUnlocked ? 'rgba(255,213,79,0.14)' : 'rgba(255,255,255,0.07)', supporterUnlocked ? 'rgba(255,213,79,0.46)' : 'rgba(125,211,252,0.28)', 1);
    ctx.fillStyle = supporterUnlocked ? '#ffe082' : '#b9d9f7';
    ctx.font = '12px sans-serif';
    ctx.fillText(supportText, W / 2, sr.y + 22);
  }

  // 赞助商店（可选付费节点）
  if (state === 'shop') {
    ctx.fillStyle = linearGradient(0, 0, 0, H, [
      [0, 'rgba(6,12,28,0.995)'],
      [0.55, 'rgba(10,20,42,0.99)'],
      [1, 'rgba(4,8,20,0.995)']
    ], 'rgba(6,12,26,0.96)');
    ctx.fillRect(0, 0, W, H);
    const rects = shopRects();
    const card = rects.card;
    const mode = paymentMode();
    fillRoundRect(card.x, card.y, card.w, card.h, 18, linearGradient(0, card.y, 0, card.y + card.h, [
      [0, '#1b2e50'],
      [0.55, '#12213d'],
      [1, '#0c1629']
    ], '#142440'), '#ffd54f', 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fb9d8';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('可选支持 · 不影响数值平衡', W / 2, card.y + 24);
    ctx.fillStyle = 'rgba(255,213,79,0.14)';
    ctx.beginPath(); ctx.arc(W / 2, card.y + 60, 22, 0, Math.PI * 2); ctx.fill();
    ctx.font = '24px sans-serif';
    ctx.fillText('✨', W / 2, card.y + 69);
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(CONFIG.payments.title || '星辉赞助包', W / 2, card.y + 103);
    ctx.fillStyle = '#d7e7f8';
    ctx.font = '12px sans-serif';
    ctx.fillText(supporterUnlocked ? '已解锁 · 感谢你支持独立开发' : '一次支持，永久解锁外观与徽章', W / 2, card.y + 127);
    const perks = [
      '✦ 星辉拖尾：金色星轨常驻战斗画面',
      '✦ 赞助者徽章：首屏永久展示',
      '✦ 不售卖数值优势，不买也能通关'
    ];
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2edf8';
    ctx.font = '13px sans-serif';
    for (let i = 0; i < perks.length; i++) {
      ctx.fillText(perks[i], card.x + 24, card.y + 158 + i * 24);
    }
    const modeW = Math.min(card.w - 40, 230);
    fillRoundRect(W / 2 - modeW / 2, card.y + 228, modeW, 36, 18, 'rgba(79,195,247,0.1)', 'rgba(79,195,247,0.28)', 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fd8ff';
    ctx.font = '12px sans-serif';
    ctx.fillText(mode === 'midas' ? `微信支付 · ${CONFIG.payments.priceLabel} · Android` : '演示模式 · 不会扣费 · 可体验完整流程', W / 2, card.y + 251);
    const message = paymentMessage || (supporterUnlocked ? '星辉拖尾已在后续对局生效' : '支付失败或取消不会扣款，也不会解锁');
    ctx.fillStyle = paymentState === 'failed' ? '#ff8a80' : supporterUnlocked ? '#ffe082' : '#8fa9c8';
    ctx.font = '12px sans-serif';
    ctx.fillText(message, W / 2, card.y + 291);
    const buyLabel = supporterUnlocked
      ? '已解锁 · 感谢支持'
      : paymentState === 'paying'
        ? '支付处理中…'
        : mode === 'midas'
          ? `${CONFIG.payments.priceLabel} 立即支持`
          : '体验赞助流程（演示不扣费）';
    drawButton(rects.buy, buyLabel, supporterUnlocked ? '#2e7d32' : '#1e88e5', supporterUnlocked ? '#81c784' : '#64b5f6', '#fff', 17);
    drawButton(rects.back, paymentState === 'paying' ? '支付处理中，请稍候' : '返回首页', '#263238', '#80cbc4', '#e0f2f1', 16);
  }

  // 选卡界面
  if (state === 'levelup') {
    ctx.fillStyle = 'rgba(0,0,0,0.82)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    const first = levelCardRect(0);
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`升级！等级 ${player.level}`, W / 2, first.y - 56);
    ctx.fillStyle = '#ccc';
    ctx.font = '14px sans-serif';
    ctx.fillText(levelRecommendationText(), W / 2, first.y - 26);
    for (let i = 0; i < levelOptions.length; i++) {
      const opt = levelOptions[i];
      const rect = levelCardRect(i);
      fillRoundRect(rect.x, rect.y, rect.w, rect.h, 12, opt.recommended ? '#1b2c4d' : '#13213c', opt.recommended ? '#ffd54f' : 'rgba(79,195,247,0.72)', opt.recommended ? 2.5 : 1.5);
      if (opt.recommended) {
        ctx.fillStyle = 'rgba(255,213,79,0.14)';
        ctx.beginPath();
        ctx.arc(rect.x + 26, rect.y + 30, 22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText(`${opt.icon} ${opt.name}`, rect.x + 14, rect.y + 24);
      ctx.fillStyle = '#aaa';
      ctx.font = '13px sans-serif';
      ctx.fillText(opt.desc, rect.x + 14, rect.y + 46);
      if (opt.hint) {
        if (opt.hint.ready) {
          fillRoundRect(rect.x + 10, rect.y + 53, Math.min(rect.w - 20, opt.hint.text.length * 12 + 18), 19, 8, 'rgba(255,213,79,0.16)', 'rgba(255,213,79,0.5)', 1);
        }
        ctx.fillStyle = opt.hint.ready ? '#ffd54f' : '#90caf9';
        ctx.font = '12px sans-serif';
        ctx.fillText(opt.hint.text, rect.x + 16, rect.y + 67);
      }
      const level = player.skillLevels[opt.id] || 0;
      const levelText = opt.max ? `Lv.${level}→${level + 1}/${opt.max}` : `Lv.${level + 1}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = opt.recommended ? '#ffd54f' : '#4fc3f7';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(opt.recommended ? `推荐 ${levelText}` : levelText, rect.x + rect.w - 12, rect.y + 24);
    }
  }

  // 补给界面
  if (state === 'offer' && activeOffer) {
    ctx.fillStyle = 'rgba(4,9,20,0.84)';
    ctx.fillRect(0, 0, W, H);
    const rects = offerRects();
    const accent = activeOffer.id === 'supply6' ? '#ffd54f' : '#4fc3f7';
    fillRoundRect(rects.card.x, rects.card.y, rects.card.w, rects.card.h, 18, linearGradient(0, rects.card.y, 0, rects.card.y + rects.card.h, [
      [0, '#1a2c4c'],
      [0.55, '#12213d'],
      [1, '#0d172c']
    ], '#142440'), accent, 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fb9d8';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(activeOffer.badge || '关卡补给', W / 2, rects.card.y + 27);
    ctx.fillStyle = 'rgba(79,195,247,0.12)';
    ctx.beginPath(); ctx.arc(W / 2, rects.card.y + 62, 26, 0, Math.PI * 2); ctx.fill();
    ctx.font = '26px sans-serif';
    ctx.fillText(activeOffer.icon || '🎁', W / 2, rects.card.y + 71);
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 25px sans-serif';
    ctx.fillText(activeOffer.title, W / 2, rects.card.y + 106);
    ctx.fillStyle = '#fff';
    ctx.font = '15px sans-serif';
    const descLines = String(activeOffer.desc).split('\n');
    for (let i = 0; i < descLines.length; i++) {
      ctx.fillText(descLines[i], W / 2, rects.card.y + 132 + i * 23);
    }
    const modeText = activeOffer.mode === 'video' ? '观看完整视频后领取' : '本局体验模式 · 免费领取';
    fillRoundRect(W / 2 - 96, rects.card.y + 166, 192, 24, 12, 'rgba(79,195,247,0.1)', 'rgba(79,195,247,0.28)', 1);
    ctx.fillStyle = '#9fd8ff';
    ctx.font = '12px sans-serif';
    ctx.fillText(modeText, W / 2, rects.card.y + 182);
    if (activeOffer.message) {
      ctx.fillStyle = '#ff8a80';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(activeOffer.message, W / 2, rects.card.y + 216);
    } else {
      ctx.fillStyle = '#7890b0';
      ctx.font = '11px sans-serif';
      ctx.fillText(activeOffer.footer || '可直接跳过 · 不领取则无补给增益', W / 2, rects.card.y + 216);
    }
    drawButton(rects.claim, activeOffer.busy ? '加载中…' : activeOffer.claimLabel, '#1e88e5', '#64b5f6', '#fff', 18);
    drawButton(rects.skip, activeOffer.skipLabel, '#263238', '#80cbc4', '#e0f2f1', 17);
  }

  // 视频加载/播放界面
  if (state === 'adPending') {
    ctx.fillStyle = 'rgba(4,9,20,0.88)';
    ctx.fillRect(0, 0, W, H);
    const spin = (Date.now() % 1000) / 1000 * Math.PI * 2;
    ctx.strokeStyle = 'rgba(79,195,247,0.25)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(W / 2, H / 2 - 66, 20, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#7dd3fc';
    ctx.beginPath(); ctx.arc(W / 2, H / 2 - 66, 20, spin, spin + Math.PI * 0.7); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(adRequest && adRequest.status === 'showing' ? '视频播放中…' : '视频加载中…', W / 2, H / 2 - 20);
    ctx.fillStyle = '#ccc';
    ctx.font = '14px sans-serif';
    ctx.fillText('看完视频即可领取补给', W / 2, H / 2 + 16);
  }

  // 暂停界面
  if (state === 'paused') {
    ctx.fillStyle = 'rgba(4,9,20,0.78)';
    ctx.fillRect(0, 0, W, H);
    fillRoundRect(W / 2 - 124, H / 2 - 78, 248, 156, 18, 'rgba(18,33,61,0.96)', 'rgba(79,195,247,0.4)', 1.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('已暂停', W / 2, H / 2 - 18);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#ffd54f';
    ctx.fillText('点击屏幕继续', W / 2, H / 2 + 24);
    ctx.fillStyle = '#9fb9d8';
    ctx.font = '12px sans-serif';
    ctx.fillText('切后台不会消耗战斗时间', W / 2, H / 2 + 50);
  }

  // 结算界面
  if ((state === 'gameover' || state === 'win') && runReport) {
    const isWin = state === 'win';
    const top = Math.max(HUD_TOP + 20, H * 0.12);
    ctx.fillStyle = linearGradient(0, 0, 0, H, [
      [0, isWin ? 'rgba(22,25,38,0.992)' : 'rgba(18,15,28,0.992)'],
      [0.5, 'rgba(8,13,26,0.985)'],
      [1, 'rgba(4,8,18,0.992)']
    ], 'rgba(6,10,20,0.96)');
    ctx.fillRect(0, 0, W, H);
    if (isWin) {
      ctx.strokeStyle = 'rgba(255,213,79,0.13)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2, top - 8, 64, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(W / 2, top - 8, 88, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = isWin ? '#ffd54f' : '#ef5350';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(isWin ? (player.hp <= 20 ? '绝境通关!' : '通关!') : '游戏结束', W / 2, top);
    let subtitle = '';
    if (isWin) {
      if (player.hp === 1) subtitle = '只剩 1 点生命';
      else if (player.hp <= 20) subtitle = `仅剩 ${Math.round(player.hp)} 点生命通关`;
      else subtitle = '成功击败终局首领';
    } else if (runReport.reason === 'timeout') {
      subtitle = `时间耗尽 · 首领剩余 ${runReport.bossHp} 点生命`;
    } else {
      subtitle = '生命耗尽';
    }
    ctx.fillStyle = isWin ? '#ffe082' : '#ffab91';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(subtitle, W / 2, top + 30);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(`最终分数: ${score}  (最高: ${bestScore})${runReport.newRecord ? '  ★新纪录' : ''}`, W / 2, top + 68);
    ctx.font = '15px sans-serif';
    ctx.fillText(`关卡: 第${runReport.stageId}关  击杀: ${kills}  连击: ${maxCombo}`, W / 2, top + 94);
    ctx.fillText(`战斗: ${(runReport.timeMs / 1000).toFixed(1)}s  进化: ${evolutionText()}`, W / 2, top + 120);
    const pipW = 14;
    const pipGap = 6;
    const pipStart = (W - (9 * pipW + 8 * pipGap)) / 2;
    for (let i = 0; i < 9; i++) {
      const cleared = isWin || i < runReport.stageId - 1;
      const current = !isWin && i === runReport.stageId - 1;
      fillRoundRect(pipStart + i * (pipW + pipGap), top + 137, pipW, 5, 2.5, cleared ? (isWin ? '#ffd54f' : '#4fc3f7') : current ? '#ff8a65' : 'rgba(255,255,255,0.16)');
    }
    let afterBadges = top + 156;
    if (runReport.highlights && runReport.highlights.length) {
      afterBadges = drawPills(runReport.highlights, W / 2, top + 156, W - 64, 'rgba(255,213,79,0.12)', 'rgba(255,213,79,0.46)', '#ffe082');
    }
    const noteY = Math.max(top + 224, afterBadges + 8);
    if (!isWin) {
      ctx.fillStyle = '#ccc';
      ctx.font = '13px sans-serif';
      ctx.fillText(
        runReport.reason === 'timeout'
          ? `首领只剩 ${runReport.bossHp} 血 · 差一点，再来一局！`
          : runReport.stageId >= 7 ? '高手关也敢冲 · 下一局直接通关！' : '差一点就摸到终局 · 再战一局？',
        W / 2, noteY
      );
    } else {
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 13px sans-serif';
      const lowHpWin = runReport.highlights.includes('绝境 1 血通关') || runReport.highlights.includes('残血翻盘');
      const persona = lowHpWin ? '绝境翻盘 · 这局值得吹一年！' : hitsTaken === 0 ? '无伤通关 · 这操作可以出片！' : '首领倒下 · 弹幕归你指挥！';
      ctx.fillText(persona, W / 2, noteY);
    }
    const rects = resultRects();
    drawButton(rects.share, '分享战报', '#263238', '#4fc3f7', '#e0f2f1', 16);
    drawButton(rects.restart, '再来一局', '#2e7d32', '#81c784', '#fff', 19);
    drawButton(rects.support, supporterUnlocked ? '★ 星辉赞助者' : '★ 支持作者', '#263238', 'rgba(255,213,79,0.5)', supporterUnlocked ? '#ffe082' : '#d9ecff', 14);
    ctx.fillStyle = '#7890b0';
    ctx.font = '12px sans-serif';
    ctx.fillText('点击空白处也可重新开始', W / 2, Math.min(H - 10, rects.support.y + rects.support.h + 17));
  }

  ctx.restore();
}

// ===== 主循环 =====
function loop() {
  const now = Date.now();
  const dt = Math.min(50, now - lastTime || 16);
  lastTime = now;
  if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 0.04);
  if (banner) {
    banner.life = Math.max(0, banner.life - dt / 1000);
    if (banner.life <= 0) banner = null;
  }
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
