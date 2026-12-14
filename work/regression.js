const fs = require('node:fs');
const assert = require('node:assert/strict');
const source = fs.readFileSync('minigame-template/js/main.js', 'utf8');

function createGame(options = {}) {
  const storage = new Map(Object.entries(options.storage || {}));
  const handlers = {};
  const texts = [];
  const noop = () => {};
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key === 'fillText') return (text, x, y) => texts.push({ text, x, y });
      return target[key] || noop;
    },
    set(target, key, value) { target[key] = value; return true; }
  });
  const audio = {
    state: 'running', sampleRate: 44100, currentTime: 0, destination: {},
    createGain: () => ({ connect: noop, gain: { setValueAtTime: noop, exponentialRampToValueAtTime: noop } }),
    createOscillator: () => ({ frequency: { setValueAtTime: noop, exponentialRampToValueAtTime: noop }, connect: noop, start: noop, stop: noop })
  };
  const wx = {
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3, safeArea: { top: options.safeTop ?? 47 } }),
    getMenuButtonBoundingClientRect: () => options.capsule || null,
    createCanvas: () => ({ getContext: () => ctx }),
    onTouchStart: handler => handlers.down = handler,
    onTouchMove: handler => handlers.move = handler,
    onTouchEnd: handler => handlers.up = handler,
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value)
  };
  if (options.audio) wx.createWebAudioContext = () => audio;
  const factory = new Function('wx', 'requestAnimationFrame', 'setTimeout', 'handlers', 'Math', 'texts', 'storage', 'timers', source + `
    return {
      startGame, update, draw, gainExp, applySkill, spawnBoss, fire, endGame, loop,
      get state() { return state; }, set state(value) { state = value; },
      get score() { return score; }, set score(value) { score = value; },
      get gameTime() { return gameTime; }, set gameTime(value) { gameTime = value; },
      get lastSpawn() { return lastSpawn; }, set lastSpawn(value) { lastSpawn = value; },
      get screenShake() { return screenShake; }, set screenShake(value) { screenShake = value; },
      get lastTime() { return lastTime; }, set lastTime(value) { lastTime = value; },
      get bestScore() { return bestScore; },
      get HUD_TOP() { return HUD_TOP; },
      get SAFE_TOP() { return SAFE_TOP; },
      get TOP_RIGHT_Y() { return TOP_RIGHT_Y; },
      get pendingLevelUps() { return pendingLevelUps; },
      getSpawnInterval, CONFIG, player,
      get enemies() { return enemies; }, set enemies(value) { enemies = value; },
      get bullets() { return bullets; }, set bullets(value) { bullets = value; },
      get expGems() { return expGems; }, set expGems(value) { expGems = value; },
      get items() { return items; }, set items(value) { items = value; },
      get levelOptions() { return levelOptions; }, set levelOptions(value) { levelOptions = value; },
      handleLevelUpChoice, beginLevelUp,
      Sound, handlers, texts, storage, timers, drawOnce: draw, updateOnce: update
    };
  `);
  let now = 0;
  const raf = () => {};
  const timers = [];
  const math = Object.create(Math);
  let seed = options.seed || 1;
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const originalNow = Date.now;
  Date.now = () => now;
  const game = factory(wx, raf, (fn) => timers.push(fn), handlers, math, texts, storage, timers);
  game.tick = (dt) => { now += dt; game.loop(); };
  game.restore = () => { Date.now = originalNow; };
  return game;
}

function tap(game, x = 195, y = 540) {
  const touch = { identifier: 1, clientX: x, clientY: y };
  game.handlers.down({ touches: [touch] });
  game.handlers.up({ changedTouches: [touch] });
}

const results = [];
function test(name, fn) {
  try { fn(); results.push(['PASS', name]); }
  catch (error) { results.push(['FAIL', name, error.message]); }
}

test('HUD uses safe-area top', () => {
  const game = createGame({ safeTop: 47 });
  assert.equal(game.SAFE_TOP, 47);
  assert.equal(game.HUD_TOP, 55);
  game.restore();
});

test('restart resets spawn interval', () => {
  const game = createGame();
  game.startGame();
  game.gameTime = 25000;
  assert.equal(game.getSpawnInterval(), 770);
  game.gameTime = 45000;
  assert.equal(game.getSpawnInterval(), 690);
  game.endGame();
  game.startGame();
  assert.equal(game.gameTime, 0);
  assert.equal(game.getSpawnInterval(), 850);
  game.restore();
});

test('best score never downgrades', () => {
  const game = createGame();
  game.startGame();
  game.score = 500;
  game.endGame();
  assert.equal(game.bestScore, 500);
  assert.equal(game.storage.get('bullet_survivor_best'), 500);
  game.startGame();
  game.score = 100;
  game.endGame();
  assert.equal(game.bestScore, 500);
  assert.equal(game.storage.get('bullet_survivor_best'), 500);
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text.includes('最高: 500')));
  game.restore();
});

test('magnet pulls distant gems closer', () => {
  const game = createGame();
  game.startGame();
  game.expGems.push({ x: game.player.x, y: game.player.y + 300, value: 5 });
  game.items.push({ x: game.player.x, y: game.player.y, type: 'magnet' });
  const before = Math.hypot(game.player.x - game.expGems[0].x, game.player.y - game.expGems[0].y);
  game.updateOnce(16);
  game.updateOnce(16);
  const after = Math.hypot(game.player.x - game.expGems[0].x, game.player.y - game.expGems[0].y);
  assert.ok(after < before, `expected closer, before=${before}, after=${after}`);
  game.restore();
});

test('missed bullets are recycled', () => {
  const game = createGame();
  game.startGame();
  game.enemies.push({ x: game.player.x, y: game.player.y - 320, hp: 999, maxHp: 999, speed: 0, damage: 1, radius: 12, kind: 'normal' });
  game.fire();
  assert.ok(game.bullets.length > 0);
  game.enemies = [];
  for (let i = 0; i < 180; i++) { game.lastSpawn = game.gameTime; game.updateOnce(16); }
  assert.equal(game.bullets.length, 0);
  game.restore();
});

test('death cannot be overridden by level-up', () => {
  const game = createGame();
  game.startGame();
  game.player.hp = 1;
  game.player.exp = game.player.expNeed - 5;
  game.expGems.push({ x: game.player.x, y: game.player.y, value: 5 });
  game.enemies.push({ x: game.player.x, y: game.player.y, hp: 999, maxHp: 999, speed: 0, damage: 10, radius: 12, kind: 'normal' });
  game.updateOnce(16);
  assert.equal(game.state, 'gameover');
  assert.equal(game.player.hp, 0);
  game.restore();
});

test('boss shake decays in about a quarter second', () => {
  const game = createGame();
  game.startGame();
  game.spawnBoss();
  assert.equal(game.state, 'boss');
  assert.equal(game.screenShake, 8);
  for (let i = 0; i < 20; i++) game.tick(16);
  assert.equal(game.screenShake, 0);
  game.restore();
});

test('maxed skills are removed from level-up pool', () => {
  const game = createGame();
  game.startGame();
  for (const skill of game.CONFIG.skills) {
    if (skill.max) game.player.skillLevels[skill.id] = skill.max;
  }
  game.player.hp = 1;
  game.gainExp(1000);
  assert.equal(game.state, 'levelup');
  assert.ok(game.levelOptions.length > 0);
  assert.ok(game.levelOptions.every(option => !option.max || (game.player.skillLevels[option.id] || 0) < option.max));
  game.restore();
});

test('crit sound follows crit flag, not damage size', () => {
  const game = createGame();
  game.startGame();
  const sounds = [];
  game.Sound.play = name => sounds.push(name);
  const enemy = { x: game.player.x, y: game.player.y - 20, hp: 999, maxHp: 999, speed: 0, damage: 1, radius: 12, kind: 'normal' };
  game.enemies.push(enemy);
  game.player.invincible = 1000;
  game.player.critChance = 1;
  game.player.damage = 20;
  game.fire();
  game.updateOnce(16);
  assert.equal(sounds.at(-1), 'crit');
  sounds.length = 0;
  game.enemies.push({ ...enemy, hp: 999 });
  game.player.invincible = 1000;
  game.player.critChance = 0;
  game.player.damage = 40;
  game.fire();
  game.updateOnce(16);
  assert.equal(sounds.at(-1), 'hit');
  game.restore();
});

test('HUD text is drawn below safe area', () => {
  const game = createGame({ safeTop: 47 });
  game.startGame();
  game.drawOnce();
  const scoreText = game.texts.find(item => item.text.startsWith('分数:'));
  assert.ok(scoreText);
  assert.ok(scoreText.y >= game.HUD_TOP, `score y=${scoreText.y}, HUD_TOP=${game.HUD_TOP}`);
  game.restore();
});

test('best score survives a new game instance', () => {
  const game = createGame({ storage: { bullet_survivor_best: 500 } });
  assert.equal(game.bestScore, 500);
  game.startGame();
  game.score = 100;
  game.endGame();
  assert.equal(game.storage.get('bullet_survivor_best'), 500);
  game.restore();
});

test('nuke clears normal enemies', () => {
  const game = createGame();
  game.startGame();
  for (let i = 0; i < 3; i++) {
    game.enemies.push({ x: game.player.x + 40 + i * 30, y: game.player.y, hp: 100, maxHp: 100, speed: 0, damage: 1, radius: 12, kind: 'normal' });
  }
  game.items.push({ x: game.player.x, y: game.player.y, type: 'nuke' });
  game.updateOnce(16);
  assert.equal(game.enemies.length, 0);
  game.restore();
});

test('120 second stress run stays bounded', () => {
  const game = createGame();
  game.startGame();
  game.player.maxHp = 1e9;
  game.player.hp = 1e9;
  game.player.damage = 1000;
  game.player.bulletCount = 9;
  game.player.fireInterval = 180;
  let frame = 0;
  let maxBullets = 0;
  let maxEnemies = 0;
  while (game.gameTime < 120000) {
    game.player.hp = 1e9;
    if (game.state === 'boss') { const timer = game.timers.shift(); if (timer) timer(); }
    if (game.state === 'levelup') {
      tap(game, 195, 414);
      if (game.state !== 'playing') throw new Error('level card did not apply');
    }
    if (!game.handlers) throw new Error('missing handlers');
    game.updateOnce([17, 16, 17][frame++ % 3]);
    maxBullets = Math.max(maxBullets, game.bullets.length);
    maxEnemies = Math.max(maxEnemies, game.enemies.length);
    if (frame > 9000) throw new Error('stress run stalled');
  }
  assert.ok(maxBullets < 600, 'max bullets ' + maxBullets);
  assert.ok(maxEnemies < 600, 'max enemies ' + maxEnemies);
  assert.equal(game.bullets.filter(bullet => bullet.life < 0).length, 0);
  game.restore();
});

test('HUD top-right text clears the WeChat capsule', () => {
  const capsule = { left: 296, top: 51, right: 383, bottom: 83 };
  const game = createGame({ safeTop: 47, capsule });
  game.startGame();
  game.drawOnce();
  const timeText = game.texts.find(item => item.text.startsWith('时间:'));
  const bossText = game.texts.find(item => item.text.startsWith('BOSS '));
  assert.ok(timeText && timeText.y >= capsule.bottom + 6, 'time text overlaps capsule');
  assert.ok(bossText && bossText.y >= capsule.bottom + 6, 'boss text overlaps capsule');
  game.restore();
});

test('magnet is monotonic at 50ms frames', () => {
  const game = createGame();
  game.startGame();
  game.player.skillLevels.magnet = 5;
  game.player.magnet = 310;
  game.expGems.push({ x: game.player.x + 21, y: game.player.y, value: 5 });
  let previous = 21;
  for (let frame = 0; frame < 10 && game.expGems.length; frame++) {
    game.updateOnce(50);
    if (game.expGems.length) {
      const current = Math.hypot(game.expGems[0].x - game.player.x, game.expGems[0].y - game.player.y);
      assert.ok(current <= previous + 1e-9, `distance grew: ${previous} -> ${current}`);
      previous = current;
    }
  }
  assert.equal(game.expGems.length, 0);
  game.restore();
});

test('full HP excludes heal from level-up options', () => {
  const game = createGame();
  game.startGame();
  game.player.hp = game.player.maxHp;
  game.gainExp(game.player.expNeed);
  assert.equal(game.state, 'levelup');
  assert.ok(game.levelOptions.every(option => option.id !== 'heal'));
  game.restore();
});

test('one large XP gem queues consecutive level-ups', () => {
  const game = createGame();
  game.startGame();
  Object.assign(game.player, { level: 6, exp: 43, expNeed: 67 });
  game.expGems.push({ x: game.player.x, y: game.player.y, value: 120 });
  game.updateOnce(16);
  assert.equal(game.state, 'levelup');
  assert.equal(game.pendingLevelUps, 2);
  game.handleLevelUpChoice(195, 417);
  assert.equal(game.state, 'levelup');
  game.handleLevelUpChoice(195, 417);
  assert.equal(game.state, 'playing');
  assert.equal(game.player.level, 8);
  assert.equal(game.player.exp, 6);
  game.restore();
});

test('second finger can pick a card while joystick is held', () => {
  const game = createGame();
  game.startGame();
  const stick = { identifier: 1, clientX: 80, clientY: 700 };
  game.handlers.down({ touches: [stick], changedTouches: [stick] });
  game.gainExp(game.player.expNeed);
  const card = { identifier: 2, clientX: 195, clientY: 417 };
  game.handlers.down({ touches: [stick, card], changedTouches: [card] });
  game.handlers.up({ changedTouches: [card] });
  assert.equal(game.state, 'playing');
  game.restore();
});

test('quick restart clears delayed game-over tones', () => {
  const game = createGame({ audio: true });
  game.startGame();
  game.endGame();
  assert.ok(game.Sound.timers.length >= 2, 'game-over tones were not scheduled');
  assert.ok(game.Sound.active.length > 0, 'game-over tone was not started');
  const oldActive = [...game.Sound.active];
  game.startGame();
  assert.equal(game.Sound.timers.length, 0);
  assert.equal(game.Sound.active.some(osc => oldActive.includes(osc)), false);
  game.restore();
});

for (const row of results) console.log(row.join(' | '));
const failures = results.filter(row => row[0] === 'FAIL');
console.log(`\n${results.length - failures.length}/${results.length} passed`);
process.exitCode = failures.length ? 1 : 0;
