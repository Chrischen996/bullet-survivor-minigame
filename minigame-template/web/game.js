const SYS_INFO = { windowWidth: window.innerWidth, windowHeight: window.innerHeight, pixelRatio: window.devicePixelRatio, safeArea: { top: 20 } };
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

// ===== 音效系统（Web Audio 动态合成，无需音频文件） =====
const Sound = {
  ctx: null,
  enabled: true,
  volume: 0.3,
  lastPlay: {},
  timers: [],
  active: [],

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

  tone(freq, duration, type = 'sine', vol = 1, slideTo = 0) {
    if (!this.enabled || !this.ctx) return;
    try {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
      gain.gain.setValueAtTime(this.volume * vol, ctx.currentTime);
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

  noise(duration, vol = 1) {
    if (!this.enabled || !this.ctx) return;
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
      filter.frequency.setValueAtTime(1000, ctx.currentTime);
      gain.gain.setValueAtTime(this.volume * vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      source.buffer = buffer;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();
    } catch (e) {}
  },

  play(name) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    const now = Date.now();
    const throttle = { shoot: 60, hit: 40, enemyDie: 50, exp: 60, crit: 60 };
    if (throttle[name] && now - (this.lastPlay[name] || 0) < throttle[name]) return;
    this.lastPlay[name] = now;

    switch (name) {
      case 'shoot':    this.tone(880, 0.08, 'square', 0.25, 440); break;
      case 'hit':      this.tone(220, 0.06, 'sawtooth', 0.3, 110); break;
      case 'crit':     this.tone(1200, 0.12, 'square', 0.4, 300); this.noise(0.08, 0.3); break;
      case 'enemyDie': this.tone(160, 0.18, 'sawtooth', 0.35, 60); this.noise(0.1, 0.2); break;
      case 'exp':      this.tone(600, 0.1, 'sine', 0.3, 900); break;
      case 'levelup':
        this.tone(523, 0.12, 'sine', 0.5);
        this.tone(659, 0.12, 'sine', 0.5, 0);
        this.later(() => this.tone(784, 0.2, 'sine', 0.5), 100);
        break;
      case 'hurt':     this.tone(180, 0.25, 'sawtooth', 0.6, 80); this.noise(0.15, 0.3); break;
      case 'boss':
        this.tone(100, 0.6, 'sawtooth', 0.6, 50);
        this.later(() => this.tone(150, 0.5, 'sawtooth', 0.5, 70), 200);
        break;
      case 'explode':  this.noise(0.35, 0.7); this.tone(80, 0.3, 'sawtooth', 0.5, 30); break;
      case 'item':     this.tone(700, 0.1, 'sine', 0.4, 1200); break;
      case 'gameover':
        this.tone(400, 0.3, 'sine', 0.5, 200);
        this.later(() => this.tone(300, 0.4, 'sine', 0.5, 100), 250);
        this.later(() => this.tone(200, 0.6, 'sine', 0.5, 50), 500);
        break;
      case 'start':    this.tone(440, 0.1, 'sine', 0.5, 660); break;
    }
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

// ===== 游戏配置 =====
const CONFIG = {
  player: { speed: 200, radius: 14, hp: 120, color: '#4fc3f7' },
  bullet: { speed: 380, radius: 5, damage: 20, color: '#fff176' },
  enemy: { speed: 55, radius: 12, hp: 40, color: '#ef5350', spawnInterval: 850 },
  weapon: { baseInterval: 700, baseCount: 1 },
  levelUp: { baseExp: 15, expGrowth: 1.35 },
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

const FIRST_BOSS_AT = 60000;
const BOSS_INTERVAL = 45000;

const ENEMY_TYPES = {
  normal:  { color: '#ef5350', radius: 12, hpMul: 1,   speedMul: 1,   damage: 10, exp: 5,  weight: 60 },
  fast:    { color: '#ffca28', radius: 9,  hpMul: 0.6, speedMul: 2,   damage: 8,  exp: 6,  weight: 18 },
  tank:    { color: '#8d6e63', radius: 20, hpMul: 3.5, speedMul: 0.6, damage: 18, exp: 15, weight: 12 },
  split:   { color: '#ab47bc', radius: 15, hpMul: 1.6, speedMul: 0.9, damage: 12, exp: 10, weight: 8 },
  shooter: { color: '#26c6da', radius: 13, hpMul: 1.2, speedMul: 0.7, damage: 10, exp: 12, weight: 7 }
};

const ITEM_TYPES = {
  heal:     { color: '#ef5350', icon: '❤️', label: '生命+25' },
  magnet:   { color: '#42a5f5', icon: '🧲', label: '全屏吸附' },
  nuke:     { color: '#ff7043', icon: '💣', label: '清屏爆炸' },
  freezetime: { color: '#66bb6a', icon: '⏰', label: '敌人减速' }
};

// ===== 游戏状态 =====
let state = 'start'; // start | playing | levelup | gameover
let score = 0;
let kills = 0;
let gameTime = 0;
let lastTime = 0;
let lastSpawn = 0;
let lastFire = 0;
let combo = 0;
let comboTimer = 0;
let bossLevel = 0;
let nextBossAt = FIRST_BOSS_AT;
let screenShake = 0;
let pendingLevelUps = 0;
let bestScore = Number(localStorage.getItem("bullet_survivor_best") || 0);

const player = {
  x: W / 2, y: H / 2,
  hp: CONFIG.player.hp, maxHp: CONFIG.player.hp,
  speed: CONFIG.player.speed,
  exp: 0, expNeed: CONFIG.levelUp.baseExp, level: 1,
  damage: CONFIG.bullet.damage,
  fireInterval: CONFIG.weapon.baseInterval,
  bulletCount: CONFIG.weapon.baseCount,
  magnet: 60,
  magnetBoost: 0,
  invincible: 0,
  pierce: 0,
  critChance: 0.05,
  critDamage: 1.5,
  orbitCount: 0,
  explode: false,
  aura: 0,
  auraTimer: 0,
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
const joystick = { active: false, id: null, cx: 0, cy: 0, x: 0, y: 0, maxR: 48 };

// ===== 工具函数 =====
function rand(min, max) { return Math.random() * (max - min) + min; }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

function addParticle(x, y, color, count, speed) {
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

function weightedPick(list) {
  const total = list.reduce((sum, item) => sum + (item.weight || 1), 0);
  let roll = Math.random() * total;
  for (const item of list) {
    roll -= (item.weight || 1);
    if (roll <= 0) return item;
  }
  return list[list.length - 1];
}

// ===== 输入处理 =====
document.addEventListener("touchstart", (e) => {
  unlockAudio();
  const t = (e.changedTouches && e.changedTouches[0]) || e.touches[0];
  if (!t) return;
  if (state === 'start') {
    startGame();
    return;
  }
  if (state === 'gameover') {
    startGame();
    return;
  }
  if (state === 'levelup') {
    handleLevelUpChoice(t.clientX, t.clientY);
    return;
  }
  if (state === 'playing' && !joystick.active && t.clientX < W * 0.5) {
    joystick.active = true;
    joystick.id = t.identifier;
    joystick.cx = t.clientX;
    joystick.cy = t.clientY;
    joystick.x = 0;
    joystick.y = 0;
  }
});

document.addEventListener("touchmove", (e) => {
  if (!joystick.active) return;
  const t = e.touches.find(t => t.identifier === joystick.id);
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
  const ended = e.changedTouches.find(t => t.identifier === joystick.id);
  if (ended) {
    joystick.active = false;
    joystick.id = null;
    joystick.x = 0;
    joystick.y = 0;
  }
});

// ===== 游戏逻辑 =====
function startGame() {
  Sound.stop();
  state = 'playing';
  Sound.play('start');
  score = 0;
  kills = 0;
  gameTime = 0;
  lastSpawn = 0;
  lastFire = 0;
  combo = 0;
  comboTimer = 0;
  bossLevel = 0;
  nextBossAt = FIRST_BOSS_AT;
  screenShake = 0;
  pendingLevelUps = 0;
  Object.assign(player, {
    x: W / 2, y: H / 2,
    hp: CONFIG.player.hp, maxHp: CONFIG.player.hp,
    speed: CONFIG.player.speed,
    exp: 0, expNeed: CONFIG.levelUp.baseExp, level: 1,
    damage: CONFIG.bullet.damage,
    fireInterval: CONFIG.weapon.baseInterval,
    bulletCount: CONFIG.weapon.baseCount,
    magnet: 60,
    magnetBoost: 0,
    invincible: 0,
    pierce: 0,
    critChance: 0.05,
    critDamage: 1.5,
    orbitCount: 0,
    explode: false,
    aura: 0,
    auraTimer: 0,
    skillLevels: {}
  });
  joystick.active = false;
  joystick.id = null;
  joystick.x = 0;
  joystick.y = 0;
  bullets = [];
  enemies = [];
  expGems = [];
  particles = [];
  floatingTexts = [];
  enemyBullets = [];
  items = [];
  rings = [];
  levelOptions = [];
}

function getSpawnInterval() {
  return Math.max(250, CONFIG.enemy.spawnInterval - Math.floor(gameTime / 20000) * 80);
}

function saveBestScore() {
  if (score <= bestScore) return;
  bestScore = score;
  try {
    localStorage.setItem("bullet_survivor_best", score);
  } catch (e) {}
}

function endGame() {
  if (state === 'gameover') return;
  player.hp = Math.max(0, player.hp);
  state = 'gameover';
  saveBestScore();
  Sound.play('gameover');
  joystick.active = false;
  joystick.id = null;
  joystick.x = 0;
  joystick.y = 0;
}

function spawnEnemy() {
  const angle = rand(0, Math.PI * 2);
  const r = Math.max(W, H) * 0.6;
  const typeList = Object.values(ENEMY_TYPES);
  const type = weightedPick(typeList);
  const hp = (CONFIG.enemy.hp + Math.floor(gameTime / 30000) * 10) * type.hpMul;
  enemies.push({
    x: player.x + Math.cos(angle) * r,
    y: player.y + Math.sin(angle) * r,
    hp, maxHp: hp,
    speed: (CONFIG.enemy.speed + Math.random() * 30) * type.speedMul,
    radius: type.radius,
    color: type.color,
    damage: type.damage,
    exp: type.exp,
    kind: type === ENEMY_TYPES.split ? 'split' : type === ENEMY_TYPES.shooter ? 'shooter' : 'normal',
    shootTimer: 1500,
    hitFlash: 0
  });
}

function spawnBoss() {
  bossLevel++;
  Sound.play('boss');
  const angle = rand(0, Math.PI * 2);
  const r = Math.max(W, H) * 0.7;
  const hp = 500 + bossLevel * 350;
  enemies.push({
    x: player.x + Math.cos(angle) * r,
    y: player.y + Math.sin(angle) * r,
    hp, maxHp: hp,
    speed: 30 + bossLevel * 3,
    radius: 38,
    color: '#c62828',
    damage: 25 + bossLevel * 5,
    exp: 120,
    kind: 'boss',
    shootTimer: 900,
    hitFlash: 0
  });
  state = 'boss';
  setTimeout(() => { if (state === 'boss') state = 'playing'; }, 1600);
  addFloatingText(player.x, player.y - 60, `BOSS 第${bossLevel}波!`, '#ff5252');
  addRing(player.x, player.y, 180, '#ff5252', 0.8);
  screenShake = 8;
  nextBossAt = gameTime + BOSS_INTERVAL;
}

function findNearestEnemy() {
  let nearest = null;
  let minD = Infinity;
  for (const e of enemies) {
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
    const crit = Math.random() < player.critChance;
    bullets.push({
      x: player.x, y: player.y,
      vx: Math.cos(a) * CONFIG.bullet.speed,
      vy: Math.sin(a) * CONFIG.bullet.speed,
      damage: player.damage * (crit ? player.critDamage : 1),
      life: 1.5,
      pierce: player.pierce,
      explode: player.explode,
      crit,
      hitIds: new Set()
    });
  }
}

let levelOptions = [];

function beginLevelUp() {
  const pool = CONFIG.skills.filter(skill => {
    if (skill.id === 'heal' && player.hp >= player.maxHp) return false;
    return (player.skillLevels[skill.id] || 0) < (skill.max || Infinity);
  });
  if (!pool.length) {
    player.hp = player.maxHp;
    score += 100;
    pendingLevelUps = 0;
    state = 'playing';
    addFloatingText(player.x, player.y - 30, '技能已满 +100', '#ffd54f');
    return;
  }
  levelOptions = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    const picked = weightedPick(pool);
    levelOptions.push(picked);
    pool.splice(pool.indexOf(picked), 1);
  }
  state = 'levelup';
  Sound.play('levelup');
}

function gainExp(amount) {
  if (state === 'gameover') return;
  player.exp += amount;
  let leveled = false;
  while (player.exp >= player.expNeed) {
    player.exp -= player.expNeed;
    player.level++;
    pendingLevelUps++;
    player.expNeed = Math.floor(CONFIG.levelUp.baseExp * Math.pow(CONFIG.levelUp.expGrowth, player.level - 1));
    leveled = true;
  }
  if (leveled && state !== 'levelup') beginLevelUp();
}

function handleLevelUpChoice(x, y) {
  const cardW = W - 60;
  const cardH = 72;
  const startY = H / 2 - 40;
  for (let i = 0; i < levelOptions.length; i++) {
    const cy = startY + i * (cardH + 12);
    if (y >= cy && y <= cy + cardH && x >= 30 && x <= 30 + cardW) {
      applySkill(levelOptions[i].id);
      pendingLevelUps = Math.max(0, pendingLevelUps - 1);
      if (pendingLevelUps > 0) beginLevelUp();
      else state = 'playing';
      return;
    }
  }
}

function applySkill(id) {
  player.skillLevels[id] = (player.skillLevels[id] || 0) + 1;
  switch (id) {
    case 'damage': player.damage += 10; break;
    case 'speed': player.fireInterval = Math.max(180, Math.floor(player.fireInterval * 0.88)); break;
    case 'multishot': player.bulletCount = Math.min(9, player.bulletCount + 1); break;
    case 'move': player.speed += 18; break;
    case 'heal': player.hp = Math.min(player.maxHp, player.hp + 40); break;
    case 'magnet': player.magnet += 50; break;
    case 'pierce': player.pierce = Math.min(4, player.pierce + 1); break;
    case 'crit': player.critChance = Math.min(0.6, player.critChance + 0.08); player.critDamage += 0.2; break;
    case 'orbit': player.orbitCount = Math.min(5, player.orbitCount + 1); break;
    case 'explode': player.explode = true; break;
    case 'maxhp': player.maxHp += 25; player.hp = player.maxHp; break;
    case 'aura': player.aura += 12; break;
  }
  addFloatingText(player.x, player.y - 30, '升级!', '#ffd54f');
}

function damageEnemy(e, amount, x, y, isCrit, silent) {
  e.hp -= amount;
  e.hitFlash = 100;
  if (!silent) Sound.play(isCrit ? 'crit' : 'hit');
  addParticle(x, y, '#fff176', 4, 70);
  if (e.hp <= 0) killEnemy(e);
}

function killEnemy(e) {
  const idx = enemies.indexOf(e);
  if (idx < 0) return;
  enemies.splice(idx, 1);
  Sound.play('enemyDie');
  kills++;
  combo++;
  comboTimer = 2500;
  const mult = 1 + Math.floor(combo / 10) * 0.5;
  score += Math.floor(10 * mult * (e.kind === 'boss' ? 10 : 1));
  addParticle(e.x, e.y, e.color, e.kind === 'boss' ? 40 : 12, e.kind === 'boss' ? 220 : 140);
  addRing(e.x, e.y, e.radius * 3, e.color, 0.4);
  if (e.kind === 'boss') {
    screenShake = 10;
    addFloatingText(e.x, e.y - 30, 'BOSS击杀!', '#ffd54f');
    for (let i = 0; i < 5; i++) {
      items.push({ x: e.x + rand(-30, 30), y: e.y + rand(-30, 30), type: 'nuke' });
    }
  }
  if (Math.random() < 0.04 || e.kind === 'boss') {
    const types = Object.keys(ITEM_TYPES);
    items.push({ x: e.x, y: e.y, type: types[Math.floor(Math.random() * types.length)] });
  }
  expGems.push({ x: e.x, y: e.y, value: e.exp || 5 });
  if (e.kind === 'split' && e.radius > 8) {
    for (let i = 0; i < 2; i++) {
      const hp = 20 + Math.floor(gameTime / 30000) * 5;
      enemies.push({
        x: e.x + rand(-15, 15), y: e.y + rand(-15, 15),
        hp, maxHp: hp, speed: e.speed * 1.4, radius: 8,
        color: '#ce93d8', damage: 6, exp: 3, kind: 'normal', shootTimer: 0, hitFlash: 0
      });
    }
  }
}

function explodeAt(x, y, radius, damage) {
  addRing(x, y, radius, '#ff7043', 0.35);
  addParticle(x, y, '#ff7043', 10, 120);
  Sound.play('explode');
  for (const e of [...enemies]) {
    if (dist(x, y, e.x, e.y) < radius + e.radius) damageEnemy(e, damage, e.x, e.y, false, true);
  }
}

function update(dt) {
  if (state !== 'playing') return;
  gameTime += dt;
  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) combo = 0;
  }

  // 移动
  player.x += joystick.x * player.speed * dt / 1000;
  player.y += joystick.y * player.speed * dt / 1000;
  const pad = CONFIG.player.radius + 4;
  player.x = Math.max(pad, Math.min(W - pad, player.x));
  player.y = Math.max(pad, Math.min(H - pad, player.y));
  if (player.invincible > 0) player.invincible -= dt;

  // Boss 生成
  if (gameTime > nextBossAt) spawnBoss();

  // 生成敌人
  if (gameTime - lastSpawn > getSpawnInterval()) {
    spawnEnemy();
    lastSpawn = gameTime;
  }

  // 开火
  if (gameTime - lastFire > player.fireInterval) {
    fire();
    lastFire = gameTime;
  }

  // 卫星
  if (player.orbitCount > 0) {
    const orbitAngle = gameTime / 1000 * 2.2;
    for (let i = 0; i < player.orbitCount; i++) {
      const a = orbitAngle + i * Math.PI * 2 / player.orbitCount;
      const ox = player.x + Math.cos(a) * 65;
      const oy = player.y + Math.sin(a) * 65;
      for (const e of [...enemies]) {
        if (!e.orbitHit || gameTime - e.orbitHit > 400) {
          if (dist(ox, oy, e.x, e.y) < e.radius + 8) {
            damageEnemy(e, player.damage * 0.6, e.x, e.y, false, true);
            e.orbitHit = gameTime;
          }
        }
      }
    }
  }

  // 灼烧光环
  if (player.aura > 0) {
    player.auraTimer += dt;
    if (player.auraTimer > 250) {
      player.auraTimer = 0;
      for (const e of [...enemies]) {
        if (dist(player.x, player.y, e.x, e.y) < 90 + e.radius) {
          damageEnemy(e, player.aura, e.x, e.y, false, true);
        }
      }
      addRing(player.x, player.y, 90, '#ffb74d', 0.25);
    }
  }

  // 子弹更新
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx * dt / 1000;
    b.y += b.vy * dt / 1000;
    b.life -= dt / 1000;
    let removed = false;
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      if (b.hitIds.has(e)) continue;
      if (dist(b.x, b.y, e.x, e.y) < e.radius + CONFIG.bullet.radius) {
        damageEnemy(e, b.damage, b.x, b.y, b.crit, false);
        b.hitIds.add(e);
        if (b.explode) explodeAt(b.x, b.y, 55, b.damage * 0.5);
        if (b.pierce > 0) {
          b.pierce--;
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

  // 敌人更新
  for (const e of enemies) {
    const a = Math.atan2(player.y - e.y, player.x - e.x);
    e.x += Math.cos(a) * e.speed * dt / 1000;
    e.y += Math.sin(a) * e.speed * dt / 1000;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.kind === 'shooter' || e.kind === 'boss') {
      e.shootTimer -= dt;
      if (e.shootTimer <= 0) {
        const ea = Math.atan2(player.y - e.y, player.x - e.x);
        const count = e.kind === 'boss' ? 5 : 1;
        for (let k = 0; k < count; k++) {
          const spreadA = ea + (k - (count - 1) / 2) * 0.3;
          enemyBullets.push({
            x: e.x, y: e.y,
            vx: Math.cos(spreadA) * 170, vy: Math.sin(spreadA) * 170,
            radius: 5, damage: e.damage, life: 4
          });
        }
        e.shootTimer = e.kind === 'boss' ? 1100 : 2000;
      }
    }
    if (dist(e.x, e.y, player.x, player.y) < e.radius + CONFIG.player.radius && player.invincible <= 0) {
      player.hp -= e.damage;
      Sound.play('hurt');
      player.invincible = 750;
      addParticle(player.x, player.y, '#4fc3f7', 8, 100);
      combo = 0;
      if (player.hp <= 0) {
        endGame();
        addFloatingText(player.x, player.y - 40, '游戏结束', '#fff');
        return;
      }
    }
  }

  // 敌方子弹
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const b = enemyBullets[i];
    b.x += b.vx * dt / 1000;
    b.y += b.vy * dt / 1000;
    b.life -= dt / 1000;
    if (dist(b.x, b.y, player.x, player.y) < b.radius + CONFIG.player.radius && player.invincible <= 0) {
      player.hp -= b.damage;
      Sound.play('hurt');
      player.invincible = 750;
      addParticle(player.x, player.y, '#4fc3f7', 8, 100);
      combo = 0;
      enemyBullets.splice(i, 1);
      if (player.hp <= 0) {
        endGame();
        return;
      }
      continue;
    }
    if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) enemyBullets.splice(i, 1);
  }

  // 经验宝石
  for (let i = expGems.length - 1; i >= 0; i--) {
    const g = expGems[i];
    const d = dist(g.x, g.y, player.x, player.y);
    if (g.attracted || d < player.magnet) {
      const a = Math.atan2(player.y - g.y, player.x - g.x);
      const speed = 300 + Math.max(0, player.magnet - d) * 2;
      const step = Math.min(d, speed * dt / 1000);
      g.x += Math.cos(a) * step;
      g.y += Math.sin(a) * step;
    }
    if (dist(g.x, g.y, player.x, player.y) < CONFIG.player.radius + 6) {
      Sound.play('exp');
      gainExp(g.value);
      expGems.splice(i, 1);
      if (state !== 'playing') break;
    }
  }

  // 道具
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (dist(item.x, item.y, player.x, player.y) < CONFIG.player.radius + 14) {
      Sound.play('item');
      const label = ITEM_TYPES[item.type].label;
      addFloatingText(player.x, player.y - 40, label, ITEM_TYPES[item.type].color);
      if (item.type === 'heal') player.hp = Math.min(player.maxHp, player.hp + 25);
      if (item.type === 'magnet') {
        for (const g of expGems) g.attracted = true;
        player.magnetBoost = 3000;
      }
      if (item.type === 'nuke') explodeAt(player.x, player.y, Math.max(W, H), 500 + player.damage * 5);
      if (item.type === 'freezetime') {
        for (const e of enemies) e.speed *= 0.35;
      }
      items.splice(i, 1);
    }
  }
  if (player.magnetBoost > 0) {
    player.magnetBoost -= dt;
    for (const g of expGems) g.attracted = true;
  }

  // 冲击波
  for (let i = rings.length - 1; i >= 0; i--) {
    rings[i].life -= dt / 1000;
    rings[i].r += (rings[i].maxR - rings[i].r) * Math.min(1, dt / 120);
    if (rings[i].life <= 0) rings.splice(i, 1);
  }

  // 粒子
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt / 1000;
    p.y += p.vy * dt / 1000;
    p.vx *= 0.95;
    p.vy *= 0.95;
    p.life -= p.decay * dt / 1000;
    if (p.life <= 0) particles.splice(i, 1);
  }

  // 浮动文字
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    floatingTexts[i].y -= 30 * dt / 1000;
    floatingTexts[i].life -= dt / 800;
    if (floatingTexts[i].life <= 0) floatingTexts.splice(i, 1);
  }
}

// ===== 渲染 =====
function draw() {
  // 背景
  ctx.save();
  if (screenShake > 0) {
    ctx.translate(rand(-screenShake, screenShake), rand(-screenShake, screenShake));
  }
  ctx.fillStyle = '#1a1a2e';
  ctx.fillRect(0, 0, W, H);

  // 网格背景
  ctx.strokeStyle = '#16213e';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // 经验宝石
  for (const g of expGems) {
    const attracted = g.attracted || player.magnetBoost > 0;
    ctx.fillStyle = attracted ? '#42a5f5' : '#66bb6a';
    ctx.beginPath();
    ctx.moveTo(g.x, g.y - 7);
    ctx.lineTo(g.x + 5, g.y);
    ctx.lineTo(g.x, g.y + 7);
    ctx.lineTo(g.x - 5, g.y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a5d6a7';
    ctx.beginPath(); ctx.arc(g.x - 1, g.y - 2, 2, 0, Math.PI * 2); ctx.fill();
  }

  // 敌人
  for (const e of enemies) {
    ctx.fillStyle = e.hitFlash > 0 ? '#fff' : e.color;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2); ctx.fill();
    if (e.kind === 'boss') {
      ctx.fillStyle = '#ffeb3b';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BOSS', e.x, e.y + 4);
    } else {
      ctx.fillStyle = '#b71c1c';
      ctx.beginPath(); ctx.arc(e.x - 4, e.y - 3, 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(e.x + 4, e.y - 3, 2, 0, Math.PI * 2); ctx.fill();
    }
    // 血条
    const bw = e.kind === 'boss' ? 70 : 24;
    ctx.fillStyle = '#333';
    ctx.fillRect(e.x - bw / 2, e.y - e.radius - 10, bw, e.kind === 'boss' ? 5 : 3);
    ctx.fillStyle = e.kind === 'boss' ? '#ffeb3b' : '#ef5350';
    ctx.fillRect(e.x - bw / 2, e.y - e.radius - 10, bw * Math.max(0, e.hp / e.maxHp), e.kind === 'boss' ? 5 : 3);
  }

  // 子弹
  for (const b of bullets) {
    ctx.fillStyle = b.crit ? '#ff5252' : CONFIG.bullet.color;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.crit ? 7 : CONFIG.bullet.radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = b.crit ? 'rgba(255,82,82,0.3)' : 'rgba(255,241,118,0.3)';
    ctx.beginPath(); ctx.arc(b.x, b.y, (b.crit ? 7 : CONFIG.bullet.radius) * 2, 0, Math.PI * 2); ctx.fill();
  }

  // 敌方子弹
  for (const b of enemyBullets) {
    ctx.fillStyle = '#ff4081';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,64,129,0.3)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius * 2, 0, Math.PI * 2); ctx.fill();
  }

  // 道具
  for (const item of items) {
    ctx.fillStyle = ITEM_TYPES[item.type].color;
    ctx.globalAlpha = 0.3 + Math.sin(gameTime / 150) * 0.2;
    ctx.beginPath(); ctx.arc(item.x, item.y, 16, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = '20px sans-serif';
    ctx.fillText(ITEM_TYPES[item.type].icon, item.x, item.y + 7);
  }

  // 卫星
  if (player.orbitCount > 0) {
    const orbitAngle = gameTime / 1000 * 2.2;
    for (let i = 0; i < player.orbitCount; i++) {
      const a = orbitAngle + i * Math.PI * 2 / player.orbitCount;
      const ox = player.x + Math.cos(a) * 65;
      const oy = player.y + Math.sin(a) * 65;
      ctx.fillStyle = '#b39ddb';
      ctx.beginPath(); ctx.arc(ox, oy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(179,157,219,0.3)';
      ctx.beginPath(); ctx.arc(ox, oy, 14, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 光环范围
  if (player.aura > 0) {
    ctx.strokeStyle = 'rgba(255,183,77,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(player.x, player.y, 90, 0, Math.PI * 2); ctx.stroke();
  }

  // 冲击波
  for (const ring of rings) {
    ctx.globalAlpha = Math.min(1, ring.life / ring.decay);
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 玩家
  if (player.invincible <= 0 || Math.floor(gameTime / 100) % 2 === 0) {
    ctx.fillStyle = CONFIG.player.color;
    ctx.beginPath(); ctx.arc(player.x, player.y, CONFIG.player.radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0277bd';
    ctx.beginPath(); ctx.arc(player.x - 4, player.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(player.x + 4, player.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0277bd'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(player.x, player.y + 1, 6, 0.2, Math.PI - 0.2); ctx.stroke();
  }

  // 粒子
  for (const p of particles) {
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 浮动文字
  for (const t of floatingTexts) {
    ctx.globalAlpha = t.life;
    ctx.fillStyle = t.color;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  // 摇杆
  if (state === 'playing' && joystick.active) {
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(joystick.cx, joystick.cy, joystick.maxR, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(joystick.cx + joystick.x * joystick.maxR, joystick.cy + joystick.y * joystick.maxR, 18, 0, Math.PI * 2);
    ctx.fill();
  }

  // HUD
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`分数: ${score}  击杀: ${kills}`, 16, HUD_TOP);
  ctx.fillText(`等级: ${player.level}`, 16, HUD_TOP + 22);
  // 血条
  ctx.fillStyle = '#333'; ctx.fillRect(16, HUD_TOP + 32, 120, 8);
  ctx.fillStyle = '#4caf50'; ctx.fillRect(16, HUD_TOP + 32, 120 * Math.max(0, player.hp) / player.maxHp, 8);
  // 经验条
  ctx.fillStyle = '#333'; ctx.fillRect(16, HUD_TOP + 46, 120, 6);
  ctx.fillStyle = '#2196f3'; ctx.fillRect(16, HUD_TOP + 46, 120 * Math.min(1, player.exp / player.expNeed), 6);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#aaa';
  ctx.font = '14px sans-serif';
  ctx.fillText(`时间: ${Math.floor(gameTime / 1000)}s`, W - 16, TOP_RIGHT_Y);
  if (combo > 1) {
    ctx.textAlign = 'center';
    ctx.fillStyle = combo >= 30 ? '#ff5252' : '#ffd54f';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`${combo} 连击  x${(1 + Math.floor(combo / 10) * 0.5).toFixed(1)}`, W / 2, HUD_TOP + 20);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ff5252';
  ctx.font = '14px sans-serif';
  const bossIn = Math.max(0, Math.ceil((nextBossAt - gameTime) / 1000));
  ctx.fillText(bossLevel > 0 ? `BOSS ${bossLevel} · ${bossIn}s` : `BOSS ${bossIn}s`, W - 16, TOP_RIGHT_Y + 20);
  ctx.textBaseline = 'alphabetic';

  // Boss 警告
  if (state === 'boss') {
    ctx.fillStyle = 'rgba(255,0,0,0.15)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff5252';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('⚠ BOSS 来袭！', W / 2, H * 0.25);
  }

  // 开始界面
  if (state === 'start') {
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#4fc3f7';
    ctx.font = 'bold 38px sans-serif';
    ctx.fillText('弹幕生存', W / 2, H / 3);
    ctx.fillStyle = '#fff';
    ctx.font = '18px sans-serif';
    ctx.fillText('左手摇杆移动 · 自动攻击', W / 2, H / 3 + 40);
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('点击屏幕开始', W / 2, H * 0.65);
  }

  // 升级界面
  if (state === 'levelup') {
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`升级！等级 ${player.level}`, W / 2, H / 2 - 110);
    ctx.fillStyle = '#ccc';
    ctx.font = '14px sans-serif';
    ctx.fillText('选择一个技能', W / 2, H / 2 - 80);

    const cardW = W - 60;
    const cardH = 72;
    const startY = H / 2 - 40;
    for (let i = 0; i < levelOptions.length; i++) {
      const opt = levelOptions[i];
      const cy = startY + i * (cardH + 12);
      ctx.fillStyle = '#16213e';
      ctx.fillRect(30, cy, cardW, cardH);
      ctx.strokeStyle = '#4fc3f7';
      ctx.lineWidth = 2;
      ctx.strokeRect(30, cy, cardW, cardH);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(`${opt.icon} ${opt.name}`, 50, cy + 32);
      ctx.fillStyle = '#aaa';
      ctx.font = '14px sans-serif';
      ctx.fillText(opt.desc, 50, cy + 55);
      const level = player.skillLevels[opt.id] || 0;
      const levelText = opt.max ? `Lv.${level} → ${level + 1}/${opt.max}` : `Lv.${level + 1}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#4fc3f7';
      ctx.fillText(levelText, 30 + cardW - 20, cy + 32);
      ctx.textAlign = 'left';
    }
  }

  // 游戏结束
  if (state === 'gameover') {
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ef5350';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText('游戏结束', W / 2, H / 3);
    ctx.fillStyle = '#fff';
    ctx.font = '18px sans-serif';
    ctx.fillText(`最终分数: ${score}  (最高: ${bestScore})`, W / 2, H / 3 + 50);
    ctx.fillText(`击杀数: ${kills}  等级: ${player.level}  存活: ${Math.floor(gameTime / 1000)}s`, W / 2, H / 3 + 80);
    ctx.fillStyle = '#4caf50';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('点击屏幕重新开始', W / 2, H * 0.65);
  }

  ctx.restore();
}

// ===== 主循环 =====
function loop() {
  const now = Date.now();
  const dt = Math.min(50, now - lastTime || 16);
  lastTime = now;
  if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 0.04);
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
