const fs = require('node:fs');
const assert = require('node:assert/strict');
const source = fs.readFileSync('minigame-template/js/main.js', 'utf8');
const STEP = 1000 / 60;

function createGame(options = {}) {
  const width = options.width || 390;
  const height = options.height || 844;
  const storage = new Map(Object.entries(options.storage || {}));
  const handlers = {};
  const texts = [];
  const timers = [];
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
    createOscillator: () => ({ frequency: { setValueAtTime: noop, exponentialRampToValueAtTime: noop }, connect: noop, start: noop, stop: noop }),
    createBuffer: (channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({ buffer: null, connect: noop, start: noop }),
    createBiquadFilter: () => ({ type: '', frequency: { setValueAtTime: noop }, connect: noop })
  };
  const wx = {
    getSystemInfoSync: () => ({ windowWidth: width, windowHeight: height, pixelRatio: 3, platform: options.platform || 'android', safeArea: { top: options.safeTop ?? 47 } }),
    getMenuButtonBoundingClientRect: () => options.capsule || null,
    createCanvas: () => ({ getContext: () => ctx }),
    onTouchStart: handler => handlers.down = handler,
    onTouchMove: handler => handlers.move = handler,
    onTouchEnd: handler => handlers.up = handler,
    onTouchCancel: handler => handlers.cancel = handler,
    onHide: handler => handlers.hide = handler,
    onShow: handler => handlers.show = handler,
    getStorageSync: key => {
      if (options.storageReadThrow || options.storageThrow) throw new Error('storage read');
      return storage.get(key);
    },
    setStorageSync: (key, value) => {
      if (options.storageThrow) throw new Error('storage write');
      storage.set(key, value);
    }
  };
  if (options.audio) wx.createWebAudioContext = () => audio;
  if (options.adMock) wx.createRewardedVideoAd = opts => { options.adMock.opts = opts; return options.adMock; };
  if (options.midas) wx.requestMidasPayment = opts => options.midas(opts);
  if (options.share) wx.shareAppMessage = options.share;
  const exports = `
    return {
      startGame, jumpToStage, update, draw, gainExp, applySkill, fire, damageEnemy, damagePlayer, killEnemy, explodeAt,
      handleLevelUpChoice, handleOfferTouch, claimOffer, skipOffer, grantOffer, openOffer, closeOffer,
      resolvePendingStage, completeStage, advanceStage, enterStage, simulateStep, finishRun, winGame, endGame,
      saveBestScore, shareReport, toggleMute, pauseFromHide, resumeFromPause, onAppShow, setRunSeed,
      handleAdClose, spawnFinalBoss, checkEvolutions, enterBossPhaseTwo, fireBossRing, getFireInterval, getMoveSpeed, getSpawnInterval, readBest,
      toggleWeakMotion, levelCardRect, offerRects, resultRects, muteRect, weakMotionRect, volumeRect,
      supportRect, shopRects, startButtonY, paymentMode, openShop, closeShop, handleShopTouch, buySupporter,
      CONFIG, STAGES, EVOLUTIONS, Sound, Ad, player, joystick, handlers, texts, storage, timers, SUPPORTER_KEY,
      drawOnce: draw, updateOnce: update,
      get state() { return state; }, set state(value) { state = value; },
      get score() { return score; }, set score(value) { score = value; },
      get kills() { return kills; },
      get gameTime() { return gameTime; }, set gameTime(value) { gameTime = value; },
      get pendingLevelUps() { return pendingLevelUps; }, set pendingLevelUps(value) { pendingLevelUps = value; },
      get combo() { return combo; }, set combo(value) { combo = value; },
      get maxCombo() { return maxCombo; },
      get lastSpawn() { return lastSpawn; }, set lastSpawn(value) { lastSpawn = value; },
      get bestScore() { return bestScore; },
      get HUD_TOP() { return HUD_TOP; }, get SAFE_TOP() { return SAFE_TOP; }, get TOP_RIGHT_Y() { return TOP_RIGHT_Y; },
      get stageIndex() { return stageIndex; }, get stageId() { return stageId; },
      get activeOffer() { return activeOffer; }, get adRequest() { return adRequest; },
      get offersShown() { return offersShown; }, get offersGranted() { return offersGranted; },
      get pendingBuffs() { return pendingBuffs; }, get runReport() { return runReport; },
      get bossWarnings() { return bossWarnings; }, get eliteWarnings() { return eliteWarnings; },
      get finalBoss() { return finalBoss; }, get events() { return events; },
      get lastEchoDamage() { return lastEchoDamage; }, get lastAuraRadius() { return lastAuraRadius; },
      get weakMotion() { return weakMotion; },
      get recommendedEvolutionId() { return recommendedEvolutionId; },
      get supporterUnlocked() { return supporterUnlocked; },
      get paymentState() { return paymentState; },
      get paymentMessage() { return paymentMessage; },
      get shopReturnState() { return shopReturnState; },
      get banner() { return banner; }, get highestComboTier() { return highestComboTier; },
      get hitsTaken() { return hitsTaken; }, get lowHpWarned() { return lowHpWarned; },
      get levelOptions() { return levelOptions; },
      get enemies() { return enemies; }, set enemies(value) { enemies = value; },
      get bullets() { return bullets; }, set bullets(value) { bullets = value; },
      get enemyBullets() { return enemyBullets; },
      get expGems() { return expGems; }, set expGems(value) { expGems = value; },
      get items() { return items; }, set items(value) { items = value; },
      get windowSize() { return { width: W, height: H }; }
    };
  `;
  const factory = new Function('wx', 'requestAnimationFrame', 'setTimeout', 'handlers', 'Math', 'texts', 'storage', 'timers', source + exports);
  const math = Object.create(Math);
  const game = factory(wx, () => {}, (fn) => { timers.push(fn); return timers.length; }, handlers, math, texts, storage, timers);
  game.wx = wx;
  game.advance = (ms) => {
    let remaining = ms;
    let guard = 0;
    while (remaining > 1e-9 && guard++ < 100000) {
      const step = Math.min(50, remaining);
      game.updateOnce(step);
      remaining -= step;
    }
  };
  return game;
}

function tap(game, x = 195, y = 540) {
  const touch = { identifier: 1, clientX: x, clientY: y };
  game.handlers.down({ touches: [touch], changedTouches: [touch] });
  game.handlers.up({ changedTouches: [touch] });
}

function tapRect(game, rect) {
  tap(game, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

function createAdMock() {
  const ad = {
    opts: null, closeCb: null, errorCb: null, loadCalls: 0, showCalls: 0,
    pendingLoad: null, nextLoad: 'resolve', nextShow: 'resolve'
  };
  ad.load = () => {
    ad.loadCalls++;
    if (ad.nextLoad === 'reject') { ad.nextLoad = 'resolve'; return Promise.reject(new Error('no fill')); }
    if (ad.nextLoad === 'pending') {
      ad.nextLoad = 'resolve';
      return new Promise((resolve, reject) => { ad.pendingLoad = { resolve, reject }; });
    }
    return Promise.resolve();
  };
  ad.show = () => {
    ad.showCalls++;
    if (ad.nextShow === 'reject') { ad.nextShow = 'resolve'; return Promise.reject(new Error('show failed')); }
    return Promise.resolve();
  };
  ad.onClose = fn => { ad.closeCb = fn; };
  ad.onError = fn => { ad.errorCb = fn; };
  return ad;
}

async function flushMicrotasks(n = 8) {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

const queue = [];
const results = [];
function test(name, fn) { queue.push([name, fn]); }

// ===== 关卡表与基础节奏 =====
test('T03a stage table is contiguous, totals 120s and only stages 3/6 offer supply', () => {
  const game = createGame();
  assert.equal(game.STAGES.length, 9);
  assert.equal(game.STAGES[0].startMs, 0);
  assert.equal(game.STAGES[8].endMs, 120000);
  assert.deepEqual(game.STAGES.map(s => s.limit), [6, 8, 10, 12, 14, 16, 16, 18, 0]);
  assert.deepEqual(game.STAGES.map(s => s.intervalMs), [1100, 950, 900, 850, 800, 750, 700, 650, 0]);
  for (let i = 1; i < game.STAGES.length; i++) {
    assert.equal(game.STAGES[i].startMs, game.STAGES[i - 1].endMs);
  }
  assert.equal(game.STAGES[2].offerId, 'supply3');
  assert.equal(game.STAGES[5].offerId, 'supply6');
  assert.equal(game.STAGES[8].pool.length, 0);
  assert.equal(game.STAGES[8].goal, 'boss');
  assert.equal(game.STAGES[8].bossHp, 1600);
  assert.deepEqual(game.STAGES.map(s => s.expert), [false, false, false, false, false, false, true, true, true]);
});

test('HUD uses safe-area top and clears WeChat capsule', () => {
  const capsule = { left: 296, top: 51, right: 383, bottom: 83 };
  const game = createGame({ safeTop: 47, capsule });
  assert.equal(game.SAFE_TOP, 47);
  assert.equal(game.HUD_TOP, 55);
  game.startGame(1);
  game.drawOnce();
  const scoreText = game.texts.find(t => t.text.startsWith('分数:'));
  const stageText = game.texts.find(t => t.text.startsWith('第1关'));
  assert.ok(scoreText && scoreText.y >= game.HUD_TOP);
  assert.ok(stageText && stageText.y >= capsule.bottom + 6);
});

test('T01 tap starts, joystick moves, release/cancel stops, second finger picks card', () => {
  const game = createGame();
  tap(game, 195, 540);
  assert.equal(game.state, 'playing');
  assert.equal(game.stageId, 1);
  assert.equal(game.gameTime, 0);
  const stick = { identifier: 1, clientX: 80, clientY: 700 };
  game.handlers.down({ touches: [stick], changedTouches: [stick] });
  game.handlers.move({ touches: [{ identifier: 1, clientX: 128, clientY: 700 }] });
  game.advance(500);
  assert.ok(game.player.x > 195, 'joystick should move player right');
  assert.ok(game.events.some(e => e.type === 'first_move'));
  game.handlers.cancel({ changedTouches: [{ identifier: 1, clientX: 128, clientY: 700 }] });
  const x = game.player.x;
  game.advance(200);
  assert.equal(game.player.x, x);

  const game2 = createGame();
  game2.startGame(2);
  const left = { identifier: 1, clientX: 80, clientY: 700 };
  game2.handlers.down({ touches: [left], changedTouches: [left] });
  game2.gainExp(game2.player.expNeed);
  assert.equal(game2.state, 'levelup');
  const card = { identifier: 2, clientX: 195, clientY: 0 };
  const rect = game2.levelCardRect(0);
  card.clientY = rect.y + rect.h / 2;
  game2.handlers.down({ touches: [left, card], changedTouches: [card] });
  game2.handlers.up({ changedTouches: [card] });
  assert.equal(game2.state, 'playing');
});

test('spawn cadence respects stage pool, limits and keeps enemy count bounded', () => {
  const game = createGame();
  game.startGame(42);
  game.advance(500);
  assert.ok(game.enemies.length >= 1);
  assert.ok(game.enemies.every(e => e.kind === 'normal' || e.kind === 'split' || e.kind === 'shooter'));
  game.jumpToStage(5);
  game.player.invincible = 1e9;
  game.advance(6000);
  const normalCount = game.enemies.filter(e => e.kind !== 'elite' && e.kind !== 'boss').length;
  assert.ok(normalCount <= game.STAGES[4].limit + 1, 'normal enemies may briefly exceed limit via split children');
  game.jumpToStage(1);
  game.enemies = [];
  for (let i = 0; i < 6; i++) {
    game.enemies.push({ x: 50 + i * 40, y: 300, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', shootTimer: 0, hitFlash: 0 });
  }
  game.player.invincible = 1e9;
  const before = game.enemies.length;
  game.advance(1500);
  assert.equal(game.enemies.length, before, 'limit reached must skip spawn');
});

// ===== 终态与边界 =====
test('T04 win stays terminal even with same-frame XP level-up; bonus and best applied once', () => {
  for (const missing of [5, 100]) {
    const game = createGame();
    game.startGame(7);
    game.jumpToStage(9);
    const boss = game.finalBoss;
    assert.ok(boss && boss.kind === 'boss' && boss.maxHp === 1600);
    boss.hp = 1;
    game.score = 600;
    game.player.level = 13;
    game.player.expNeed = 100;
    game.player.exp = 100 - missing;
    game.killEnemy(boss);
    const afterKill = game.score;
    game.expGems = [{ x: game.player.x, y: game.player.y, value: 25 }];
    game.updateOnce(STEP + 0.2);
    assert.equal(game.state, 'win');
    assert.equal(game.score, afterKill + 500);
    assert.equal(game.storage.get('bullet_survivor_best_120'), game.score);
    assert.equal(game.pendingLevelUps, 0);
    assert.equal(game.levelOptions.length, 0);
    assert.equal(game.events.filter(e => e.type === 'run_end').length, 1);
    const scoreAfter = game.score;
    game.gainExp(1000);
    game.winGame();
    game.updateOnce(1000);
    assert.equal(game.state, 'win');
    assert.equal(game.score, scoreAfter, 'win bonus must apply once');
  }
});

test('T05 same-frame fatal hit + boss killed + enough XP resolves as gameover', () => {
  const game = createGame();
  game.startGame(8);
  game.jumpToStage(9);
  const boss = game.finalBoss;
  boss.hp = 1;
  game.player.hp = 1;
  game.player.invincible = 0;
  game.player.level = 1;
  game.player.expNeed = 10;
  game.player.exp = 9;
  game.killEnemy(boss);
  game.score = 0;
  game.enemies.push({ x: game.player.x, y: game.player.y, hp: 999, maxHp: 999, speed: 0, damage: 10, radius: 12, kind: 'normal', shootTimer: 0, hitFlash: 0 });
  game.expGems = [{ x: game.player.x, y: game.player.y, value: 25 }];
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'gameover');
  assert.equal(game.runReport.reason, 'hp');
  assert.equal(game.pendingLevelUps, 0);
  assert.equal(game.score, 0, 'no win bonus or kill score change after fatal frame');
  assert.equal(game.events.filter(e => e.type === 'run_end' && e.result === 'gameover').length, 1);
});

test('T06 120s boundary: alive timeout, last-step boss kill wins, no stage 10', () => {
  const game = createGame();
  game.startGame(9);
  game.jumpToStage(9);
  const boss = game.finalBoss;
  boss.hp = 100;
  boss.speed = 0;
  boss.attackTimer = 1e9;
  game.player.invincible = 1e9;
  game.gameTime = 120000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'gameover');
  assert.equal(game.runReport.reason, 'timeout');
  assert.equal(game.runReport.bossHp, 100);
  const entersBefore = game.events.filter(e => e.type === 'stage_enter').length;
  assert.equal(entersBefore, 2, 'start + jump to stage 9');
  const enemySnapshot = game.enemies.length;
  game.advance(45000);
  assert.equal(game.state, 'gameover');
  assert.equal(game.enemies.length, enemySnapshot);
  assert.equal(game.events.filter(e => e.type === 'stage_enter').length, entersBefore);

  const game2 = createGame();
  game2.startGame(10);
  game2.jumpToStage(9);
  const b = game2.finalBoss;
  b.speed = 0;
  b.attackTimer = 1e9;
  b.hp = 1;
  b.x = game2.player.x + 20;
  b.y = game2.player.y;
  game2.player.invincible = 1e9;
  game2.player.aura = 24;
  game2.player.auraTimer = 249;
  game2.gameTime = 120000 - STEP;
  game2.updateOnce(STEP + 0.2);
  assert.equal(game2.state, 'win');
  assert.equal(game2.runReport.reason, 'boss');
});

test('T03b crossing each stage boundary enters next stage once; offers only at 3/6; clock freezes', () => {
  for (let sid = 1; sid <= 8; sid++) {
    const game = createGame();
    game.startGame(11);
    if (sid !== 1) game.jumpToStage(sid);
    game.player.invincible = 1e9;
    game.expGems = [{ x: 10, y: 10, value: 5 }];
    game.enemies.push({ x: 50, y: 300, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', shootTimer: 0, hitFlash: 0 });
    const stage = game.STAGES[sid - 1];
    game.gameTime = stage.endMs - 1;
    game.updateOnce(STEP + 0.2);
    assert.equal(game.gameTime, stage.endMs);
    assert.equal(game.events.filter(e => e.type === 'stage_exit' && e.stage === sid).length, 1);
    if (sid === 3 || sid === 6) {
      assert.equal(game.state, 'offer');
      assert.equal(game.activeOffer.id, sid === 3 ? 'supply3' : 'supply6');
      assert.equal(game.expGems.length, 1, 'gems kept after stage clear');
      const frozen = game.gameTime;
      game.advance(500);
      assert.equal(game.gameTime, frozen);
      tapRect(game, game.offerRects().skip);
      assert.equal(game.state, 'playing');
      assert.equal(game.stageId, sid + 1);
    } else {
      assert.equal(game.state, 'playing');
      assert.equal(game.stageId, sid + 1);
      if (sid === 8) {
        assert.ok(game.finalBoss && game.finalBoss.kind === 'boss', 'final boss should spawn on entering stage 9');
        assert.equal(game.enemies.length, 1);
      } else {
        assert.equal(game.enemies.length, 0, 'enemies cleared without drops');
      }
      assert.equal(game.kills, 0);
    }
    const enters = game.events.filter(e => e.type === 'stage_enter').map(e => e.stage);
    assert.equal(enters.filter(v => v === sid + 1).length, 1);
    assert.ok(!enters.some((v, i) => i > 0 && v === enters[i - 1]));
  }

  const game50 = createGame();
  game50.startGame(12);
  game50.jumpToStage(3);
  game50.player.invincible = 1e9;
  game50.gameTime = 30000 - 1;
  game50.updateOnce(50);
  assert.equal(game50.state, 'offer');
  assert.equal(game50.activeOffer.id, 'supply3');
  assert.equal(game50.gameTime, 30000);
});

test('T07 level-ups resolve before offer; clock frozen during overlays; offer shown once', () => {
  const game = createGame();
  game.startGame(21);
  game.jumpToStage(3);
  game.player.invincible = 1e9;
  game.player.level = 1;
  game.player.exp = 0;
  game.player.expNeed = 15;
  game.expGems = [{ x: game.player.x, y: game.player.y, value: 50 }];
  game.gameTime = 30000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'levelup');
  assert.equal(game.pendingLevelUps, 2);
  assert.equal(game.gameTime, 30000);
  const frozen = game.gameTime;
  game.advance(500);
  assert.equal(game.gameTime, frozen);
  assert.equal(game.state, 'levelup');
  tapRect(game, game.levelCardRect(0));
  assert.equal(game.state, 'levelup');
  tapRect(game, game.levelCardRect(0));
  assert.equal(game.state, 'offer');
  assert.equal(game.activeOffer.id, 'supply3');
  assert.equal(game.events.filter(e => e.type === 'offer_show').length, 1);
  assert.equal(game.gameTime, 30000);
  tapRect(game, game.offerRects().skip);
  assert.equal(game.state, 'playing');
  assert.equal(game.stageId, 4);
});

// ===== 进化 =====
test('T08 starRing unlocks once, every 5th aura tick expands radius to 135', () => {
  const game = createGame();
  game.startGame(31);
  game.applySkill('orbit');
  assert.equal(game.player.evolutions.starRing, false);
  game.applySkill('aura');
  assert.equal(game.player.evolutions.starRing, true);
  game.applySkill('aura');
  assert.equal(game.events.filter(e => e.type === 'evolution' && e.id === 'starRing').length, 1);
  game.player.invincible = 1e9;
  game.player.auraTimer = 0;
  game.player.auraTicks = 0;
  game.advance(1000);
  assert.equal(game.lastAuraRadius, 90);
  game.advance(250);
  assert.equal(game.lastAuraRadius, 135);
  assert.equal(game.player.auraRadius, 135);
});

test('T08 echo adds a 35% base-damage area effect once on next hit after first pierce and does not recurse', () => {
  function runEcho(withEcho) {
    const game = createGame();
    game.startGame(33);
    game.applySkill('pierce');
    game.applySkill('explode');
    assert.equal(game.player.evolutions.echo, true);
    if (!withEcho) game.player.evolutions.echo = false;
    game.player.invincible = 1e9;
    game.player.damage = 20;
    game.player.critChance = 0;
    game.player.fireInterval = 1e9;
    game.enemies = [
      { x: 195, y: 480, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, shootTimer: 0, hitFlash: 0 },
      { x: 195, y: 455, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, shootTimer: 0, hitFlash: 0 },
      { x: 258, y: 455, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, shootTimer: 0, hitFlash: 0 }
    ];
    game.player.x = 195;
    game.player.y = 500;
    game.bullets = [{ x: 195, y: 480, vx: 0, vy: -120, damage: 20, life: 2, pierceLeft: 1, echoPending: false, explode: true, crit: false, hitIds: new Set() }];
    for (let i = 0; i < 30; i++) game.updateOnce(STEP);
    return game;
  }
  const withEcho = runEcho(true);
  const withoutEcho = runEcho(false);
  assert.equal(withEcho.lastEchoDamage, 20 * 0.35);
  assert.equal(withEcho.enemies[2].hp, withoutEcho.enemies[2].hp - 7);
  assert.equal(withEcho.player.evolutions.echo, true);
});

test('T08 lightstrike keeps +15% attack/move speed and pulse adds +10% for 3s', () => {
  const game = createGame();
  game.startGame(34);
  game.player.invincible = 1e9;
  game.player.fireInterval = 700;
  game.applySkill('move');
  assert.equal(game.player.evolutions.lightstrike, false);
  assert.ok(Math.abs(game.getMoveSpeed() - 218) < 1e-9);
  assert.equal(game.getFireInterval(), 700);
  game.applySkill('magnet');
  assert.equal(game.player.evolutions.lightstrike, true);
  assert.equal(game.player.speed, 218);
  assert.ok(Math.abs(game.getMoveSpeed() - 218 * 1.15) < 1e-9);
  assert.ok(Math.abs(game.getFireInterval() - 700 * 0.85) < 1e-9);
  game.enemies = [{ x: game.player.x + 60, y: game.player.y, hp: 200, maxHp: 200, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, shootTimer: 0, hitFlash: 0 }];
  for (let i = 0; i < 4; i++) {
    game.expGems = [{ x: game.player.x, y: game.player.y, value: 1 }];
    game.updateOnce(STEP);
  }
  assert.ok(game.player.speedBuffTimer > 2900 && game.player.speedBuffTimer <= 3000);
  assert.ok(Math.abs(game.getMoveSpeed() - 218 * 1.15 * 1.1) < 1e-9);
  assert.ok(Math.abs(game.getFireInterval() - 700 * 0.85 * 0.9) < 1e-9);
  assert.equal(game.enemies[0].hp, 85, 'pulse deals 70 + 2.25x current bullet damage in radius 140');
  assert.ok(game.events.some(event => event.type === 'evolve' || event.type === 'evolution'));
  game.advance(1000);
  assert.ok(game.player.speedBuffTimer > 1900 && game.player.speedBuffTimer <= 2000.01);
  for (let i = 0; i < 4; i++) {
    game.expGems = [{ x: game.player.x, y: game.player.y, value: 1 }];
    game.updateOnce(STEP);
  }
  assert.ok(game.player.speedBuffTimer > 2900 && game.player.speedBuffTimer <= 3000, 'refresh should reset to 3s not stack');
  assert.ok(Math.abs(game.getMoveSpeed() - 218 * 1.15 * 1.1) < 1e-9);
  game.advance(4000);
  assert.equal(game.player.speedBuffTimer, 0);
  assert.ok(Math.abs(game.getMoveSpeed() - 218 * 1.15) < 1e-9, 'permanent bonus stays after pulse expires');
  assert.ok(Math.abs(game.getFireInterval() - 700 * 0.85) < 1e-9, 'permanent attack speed stays after pulse expires');
});

test('opening upgrade needs two gems; later thresholds retain the original curve', () => {
  const game = createGame();
  game.startGame(35);
  assert.equal(game.player.expNeed, 10);
  game.gainExp(5);
  assert.equal(game.player.level, 1);
  assert.equal(game.state, 'playing');
  game.gainExp(5);
  assert.equal(game.player.level, 2);
  assert.equal(game.player.expNeed, 20);
  assert.equal(game.state, 'levelup');
});

// ===== 补给与视频 =====
test('supply3 heals 40 and grants 2s protection next stage; full HP shows protection only; skip gives nothing', () => {
  const game = createGame();
  game.startGame(41);
  game.jumpToStage(3);
  game.enemies = [];
  game.player.invincible = 0;
  game.player.hp = 50;
  game.gameTime = 30000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'offer');
  assert.equal(game.activeOffer.mode, 'experience');
  assert.equal(game.activeOffer.claimLabel, '免费领取');
  assert.ok(game.activeOffer.desc.includes('恢复 40 点生命'));
  tapRect(game, game.offerRects().claim);
  assert.equal(game.state, 'playing');
  assert.equal(game.stageId, 4);
  assert.equal(game.player.hp, 90);
  assert.ok(game.player.invincible >= 1900 && game.player.invincible <= 2000);

  const full = createGame();
  full.startGame(42);
  full.jumpToStage(3);
  full.enemies = [];
  full.player.hp = full.player.maxHp;
  full.gameTime = 30000 - 1;
  full.updateOnce(STEP + 0.2);
  assert.ok(full.activeOffer.desc.includes('已满血'));
  tapRect(full, full.offerRects().claim);
  assert.equal(full.player.hp, full.player.maxHp);
  assert.equal(full.player.invincible, 2000);

  const skip = createGame();
  skip.startGame(43);
  skip.jumpToStage(3);
  skip.enemies = [];
  skip.player.invincible = 0;
  skip.player.hp = 50;
  skip.gameTime = 30000 - 1;
  skip.updateOnce(STEP + 0.2);
  tapRect(skip, skip.offerRects().skip);
  assert.equal(skip.player.hp, 50);
  assert.equal(skip.player.invincible, 0);
  assert.equal(skip.offersGranted.supply3, undefined);
  assert.equal(skip.stageId, 4);
});

test('supply6 grants 3s gem attraction and 2s protection starting stage 7; skip gives nothing', () => {
  const game = createGame();
  game.startGame(44);
  game.jumpToStage(6);
  game.enemies = [];
  game.player.invincible = 0;
  game.player.magnetBoost = 0;
  game.gameTime = 70000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'offer');
  assert.equal(game.activeOffer.id, 'supply6');
  tapRect(game, game.offerRects().claim);
  assert.equal(game.stageId, 7);
  assert.equal(game.player.magnetBoost, 3000);
  assert.equal(game.player.invincible, 2000);
  assert.equal(game.Sound.bgmMode, 'expert');
  game.advance(1000);
  assert.ok(game.player.magnetBoost <= 2000.01 && game.player.magnetBoost >= 1900);
  assert.ok(game.player.invincible <= 1000.01 && game.player.invincible >= 900);

  const skip = createGame();
  skip.startGame(45);
  skip.jumpToStage(6);
  skip.enemies = [];
  skip.player.magnetBoost = 0;
  skip.player.invincible = 0;
  skip.gameTime = 70000 - 1;
  skip.updateOnce(STEP + 0.2);
  tapRect(skip, skip.offerRects().skip);
  assert.equal(skip.stageId, 7);
  assert.equal(skip.player.magnetBoost, 0);
  assert.equal(skip.player.invincible, 0);
});

test('T10 video mode: double click and duplicate close grant once per node; next node separate', async () => {
  const ad = createAdMock();
  const game = createGame({ adMock: ad });
  game.CONFIG.ads.unitId = 'unit-test';
  game.startGame(61);
  game.jumpToStage(3);
  game.enemies = [];
  game.player.invincible = 0;
  game.player.hp = 50;
  game.gameTime = 30000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'offer');
  assert.equal(game.activeOffer.mode, 'video');
  assert.equal(game.activeOffer.claimLabel, '看视频领取');
  tapRect(game, game.offerRects().claim);
  assert.equal(game.state, 'adPending');
  game.claimOffer();
  tapRect(game, game.offerRects().claim);
  assert.equal(game.state, 'adPending');
  await flushMicrotasks();
  assert.equal(ad.loadCalls, 1);
  assert.equal(ad.showCalls, 1);
  ad.closeCb({ isEnded: true });
  ad.closeCb({ isEnded: true });
  assert.equal(game.state, 'playing');
  assert.equal(game.stageId, 4);
  assert.equal(game.player.hp, 90);
  assert.equal(game.events.filter(e => e.type === 'offer_result' && e.result === 'granted').length, 1);
  assert.equal(game.offersGranted.supply3, true);

  game.player.invincible = 0;
  game.player.magnetBoost = 0;
  game.jumpToStage(6);
  game.enemies = [];
  game.gameTime = 70000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'offer');
  assert.equal(game.activeOffer.id, 'supply6');
  tapRect(game, game.offerRects().claim);
  await flushMicrotasks();
  ad.closeCb({ isEnded: true });
  assert.equal(game.stageId, 7);
  assert.equal(game.offersGranted.supply6, true);
  assert.equal(game.player.magnetBoost, 3000);
  assert.equal(game.player.invincible, 2000);
});

test('T11 video early close, load failure, load timeout and stale callbacks never block or duplicate', async () => {
  const ad = createAdMock();
  const game = createGame({ adMock: ad });
  game.CONFIG.ads.unitId = 'unit-test';
  game.startGame(62);
  game.jumpToStage(3);
  game.enemies = [];
  game.player.invincible = 0;
  game.player.hp = 50;
  game.gameTime = 30000 - 1;
  game.updateOnce(STEP + 0.2);
  const claim = game.offerRects().claim;

  // early close -> no reward, can skip
  tapRect(game, claim);
  await flushMicrotasks();
  ad.closeCb({ isEnded: false });
  assert.equal(game.state, 'offer');
  assert.ok(game.activeOffer.message.includes('未看完'));
  assert.equal(game.offersGranted.supply3, undefined);
  assert.equal(game.player.hp, 50);
  tapRect(game, game.offerRects().skip);
  assert.equal(game.stageId, 4);

  // load rejected -> unavailable message, can skip
  game.jumpToStage(6);
  game.enemies = [];
  game.gameTime = 70000 - 1;
  game.updateOnce(STEP + 0.2);
  ad.nextLoad = 'reject';
  tapRect(game, game.offerRects().claim);
  await flushMicrotasks();
  assert.equal(game.state, 'offer');
  assert.ok(game.activeOffer.message.includes('暂不可用'));
  assert.equal(game.offersGranted.supply6, undefined);

  // load timeout -> auto return, late resolve must not show
  ad.nextLoad = 'pending';
  tapRect(game, game.offerRects().claim);
  assert.equal(game.state, 'adPending');
  await flushMicrotasks();
  const pendingTimers = game.timers.splice(0);
  assert.ok(pendingTimers.length >= 1);
  for (const timer of pendingTimers) timer();
  assert.equal(game.state, 'offer');
  assert.ok(game.activeOffer.message.includes('暂不可用'));
  assert.ok(ad.pendingLoad, 'load should be pending');
  ad.pendingLoad.resolve();
  await flushMicrotasks();
  assert.equal(ad.showCalls, 1, 'no show after load timeout');

  // show rejected -> unavailable
  ad.nextLoad = 'resolve';
  ad.nextShow = 'reject';
  tapRect(game, game.offerRects().claim);
  await flushMicrotasks();
  assert.equal(game.state, 'offer');
  assert.equal(game.offersGranted.supply6, undefined);
  tapRect(game, game.offerRects().skip);
  assert.equal(game.stageId, 7);

  // stale callback after restart ignored
  const ad2 = createAdMock();
  const game2 = createGame({ adMock: ad2 });
  game2.CONFIG.ads.unitId = 'unit-test';
  game2.startGame(63);
  game2.jumpToStage(3);
  game2.enemies = [];
  game2.gameTime = 30000 - 1;
  game2.updateOnce(STEP + 0.2);
  tapRect(game2, game2.offerRects().claim);
  await flushMicrotasks();
  game2.startGame(64);
  const beforeScore = game2.score;
  ad2.closeCb({ isEnded: true });
  assert.equal(game2.state, 'playing');
  assert.equal(game2.stageId, 1);
  assert.equal(game2.offersGranted.supply3, undefined);
  assert.equal(game2.score, beforeScore);
});

// ===== 完整流程、存档、暂停、表现 =====
test('T09 skipping both supplies still reaches stage 9 and can win; mixed flow reaches final boss', () => {
  const game = createGame();
  game.startGame(51);
  game.player.maxHp = 1e9;
  game.player.hp = 1e9;
  game.player.damage = 1000;
  game.player.bulletCount = 9;
  game.player.fireInterval = 180;
  game.player.critChance = 0;
  const stick = { identifier: 1, clientX: 80, clientY: 700 };
  game.handlers.down({ touches: [stick], changedTouches: [stick] });
  game.handlers.move({ touches: [{ identifier: 1, clientX: 100, clientY: 705 }] });
  let guard = 0;
  while (game.state !== 'win' && game.state !== 'gameover' && guard++ < 40000) {
    if (game.state === 'levelup') { tapRect(game, game.levelCardRect(0)); continue; }
    if (game.state === 'offer') { tapRect(game, game.offerRects().skip); continue; }
    game.updateOnce(STEP);
  }
  assert.equal(game.state, 'win');
  assert.equal(game.runReport.reason, 'boss');
  assert.ok(game.offersShown.supply3 && game.offersShown.supply6);
  assert.equal(Object.keys(game.offersGranted).length, 0);
  const results = game.events.filter(e => e.type === 'offer_result');
  assert.equal(results.filter(e => e.result === 'skipped').length, 2);
  const enters = game.events.filter(e => e.type === 'stage_enter').map(e => e.stage);
  assert.deepEqual(enters, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const types = new Set(game.events.map(e => e.type));
  for (const required of ['run_start', 'stage_enter', 'stage_exit', 'first_move', 'first_kill', 'skill_offer', 'skill_pick', 'offer_show', 'offer_result', 'boss_down', 'run_end']) {
    assert.ok(types.has(required), 'missing event ' + required);
  }
  assert.equal(game.events.filter(e => e.type === 'run_end').length, 1);
  assert.ok(game.runReport.timeMs <= 120000);
  assert.equal(game.runReport.score, game.score);
  assert.ok(game.score >= 500);
});

test('T12 restart resets run state; storage errors do not break play; best never downgrades', () => {
  const shared = new Map();
  const game = createGame({ storage: Object.fromEntries(shared) });
  game.storage.clear();
  game.startGame(71);
  game.score = 100;
  game.winGame();
  assert.equal(game.score, 600);
  assert.equal(game.bestScore, 600);
  assert.equal(game.storage.get('bullet_survivor_best_120'), 600);
  game.startGame(72);
  assert.equal(game.state, 'playing');
  assert.equal(game.stageId, 1);
  assert.equal(game.gameTime, 0);
  assert.equal(game.score, 0);
  assert.equal(game.kills, 0);
  assert.equal(game.pendingLevelUps, 0);
  assert.equal(game.levelOptions.length, 0);
  assert.equal(game.activeOffer, null);
  assert.equal(game.adRequest, null);
  assert.deepEqual(game.player.evolutions, { starRing: false, echo: false, lightstrike: false });
  game.score = 50;
  game.endGame();
  assert.equal(game.bestScore, 600);
  game.drawOnce();
  assert.ok(game.texts.some(t => t.text.includes('最高: 600')));

  const throwGame = createGame({ storageThrow: true });
  throwGame.startGame(73);
  throwGame.score = 100;
  throwGame.winGame();
  assert.equal(throwGame.state, 'win');
  assert.equal(throwGame.bestScore, 600);
  throwGame.startGame(74);
  throwGame.score = 10;
  throwGame.endGame();
  assert.equal(throwGame.bestScore, 600);

  const badGame = createGame({ storage: { bullet_survivor_best_120: 'oops' } });
  assert.equal(badGame.bestScore, 0);
  const readThrow = createGame({ storageReadThrow: true });
  assert.equal(readThrow.bestScore, 0);
});

test('T13 share cancel/unavailable/success never fakes result or blocks restart', () => {
  const unsupported = createGame();
  unsupported.startGame(81);
  unsupported.endGame();
  assert.equal(unsupported.shareReport(), false);
  assert.equal(unsupported.state, 'gameover');
  tapRect(unsupported, unsupported.resultRects().restart);
  assert.equal(unsupported.state, 'playing');

  const throwing = createGame({ share: () => { throw new Error('cancel'); } });
  throwing.startGame(82);
  throwing.endGame();
  assert.equal(throwing.shareReport(), false);
  assert.equal(throwing.state, 'gameover');
  tapRect(throwing, throwing.resultRects().restart);
  assert.equal(throwing.state, 'playing');

  const ok = createGame({ share: opts => { ok.wx.lastShare = opts; } });
  ok.startGame(83);
  ok.endGame();
  assert.equal(ok.shareReport(), true);
  assert.ok(ok.wx.lastShare.title.includes('弹幕生存'));
  assert.equal(ok.state, 'gameover');
});

test('T14 hide/show pauses clock, clears joystick, keeps overlays and resets frame time on show', () => {
  const game = createGame();
  game.startGame(91);
  const stick = { identifier: 1, clientX: 80, clientY: 700 };
  game.handlers.down({ touches: [stick], changedTouches: [stick] });
  game.handlers.move({ touches: [{ identifier: 1, clientX: 120, clientY: 700 }] });
  game.advance(300);
  const t = game.gameTime;
  const x = game.player.x;
  game.handlers.hide();
  assert.equal(game.state, 'paused');
  assert.equal(game.joystick.active, false);
  game.updateOnce(500);
  assert.equal(game.gameTime, t);
  assert.equal(game.player.x, x);
  game.handlers.show();
  assert.equal(game.state, 'playing');
  game.advance(200);
  assert.equal(game.player.x, x, 'no drift without input after resume');

  game.gainExp(game.player.expNeed);
  assert.equal(game.state, 'levelup');
  const frozen = game.gameTime;
  game.handlers.hide();
  assert.equal(game.state, 'levelup');
  game.handlers.show();
  assert.equal(game.state, 'levelup');
  game.updateOnce(100);
  assert.equal(game.gameTime, frozen);
  tapRect(game, game.levelCardRect(0));
  assert.equal(game.state, 'playing');
});

test('T15 bgm single loop, expert mode, mute toggle and no-audio operation', () => {
  const game = createGame({ audio: true });
  game.startGame(101);
  assert.equal(game.Sound.running, true);
  assert.ok(game.Sound.loop);
  assert.equal(game.Sound.bgmMode, 'normal');
  const firstLoop = game.Sound.loop;
  for (let i = 0; i < 10; i++) game.startGame(102 + i);
  assert.equal(game.Sound.running, true);
  assert.equal(game.Sound.loop, firstLoop, 'restarts must keep one background loop');
  game.endGame();
  assert.equal(game.Sound.running, false);
  assert.equal(game.Sound.loop, null);

  game.startGame(120);
  game.jumpToStage(7);
  assert.equal(game.Sound.bgmMode, 'expert');
  game.jumpToStage(1);
  assert.equal(game.Sound.bgmMode, 'normal');
  game.toggleMute();
  assert.equal(game.Sound.muted, true);
  assert.equal(game.Sound.running, false);
  game.toggleMute();
  assert.equal(game.Sound.muted, false);
  assert.equal(game.Sound.running, true);

  game.endGame();
  assert.ok(game.Sound.timers.length >= 2, 'game-over tones should be scheduled');
  const oldActive = [...game.Sound.active];
  assert.ok(oldActive.length > 0);
  game.startGame(121);
  assert.equal(game.Sound.timers.length, 0);
  assert.equal(game.Sound.active.some(osc => oldActive.includes(osc)), false);

  const noAudio = createGame();
  noAudio.startGame(122);
  noAudio.advance(1000);
  assert.equal(noAudio.Sound.running, false);
  assert.equal(noAudio.state, 'playing');
});

test('T16 layouts fit 320x568, 390x844 and 430x932; buttons >=44 and gaps >=8; combo avoids bars', () => {
  for (const [width, height, safeTop] of [[320, 568, 20], [390, 844, 47], [430, 932, 59]]) {
    const capsule = { left: width - 94, top: safeTop + 4, right: width - 7, bottom: safeTop + 36 };
    const game = createGame({ width, height, safeTop, capsule });
    game.startGame(111);
    game.combo = 12;
    game.texts.length = 0;
    game.drawOnce();
    const stageText = game.texts.find(t => /^第\d+关 · 剩/.test(t.text));
    assert.ok(stageText, 'stage/time text missing');
    assert.ok(stageText.y >= capsule.bottom + 6);
    const comboText = game.texts.find(t => t.text.includes('连击'));
    assert.ok(comboText, 'combo text missing');
    assert.ok(comboText.y >= game.HUD_TOP + 54, 'combo should stay below health/exp bars');
    for (let i = 0; i < 3; i++) {
      const r = game.levelCardRect(i);
      assert.ok(r.x >= 0 && r.x + r.w <= width && r.y >= 0 && r.y + r.h <= height, 'level card out of bounds');
      assert.ok(r.h >= 44);
    }
    const offer = game.offerRects();
    for (const key of ['claim', 'skip']) {
      const r = offer[key];
      assert.ok(r.x >= 0 && r.x + r.w <= width && r.y >= 0 && r.y + r.h <= height, key + ' out of bounds');
      assert.ok(r.h >= 44);
    }
    assert.ok(offer.skip.y - (offer.claim.y + offer.claim.h) >= 8);
    const result = game.resultRects();
    for (const key of ['restart', 'share']) {
      const r = result[key];
      assert.ok(r.x >= 0 && r.x + r.w <= width && r.y >= 0 && r.y + r.h <= height, key + ' out of bounds');
      assert.ok(r.h >= 44);
    }
    assert.ok(result.share.y - (result.restart.y + result.restart.h) >= 8);
    const wr = game.weakMotionRect();
    assert.ok(wr.x >= 0 && wr.x + wr.w <= width && wr.y >= 0 && wr.y + wr.h <= height);
    const vr = game.volumeRect();
    assert.ok(vr.x >= 0 && vr.x + vr.w <= width && vr.y >= 0 && vr.y + vr.h <= height);
    const sr = game.supportRect();
    assert.ok(sr.x >= 0 && sr.x + sr.w <= width && sr.y >= 0 && sr.y + sr.h <= height);
    assert.ok(sr.h >= 44);
    const shop = game.shopRects();
    assert.ok(shop.card.x >= 0 && shop.card.x + shop.card.w <= width && shop.card.y >= 0 && shop.card.y + shop.card.h <= height);
    for (const key of ['buy', 'back']) {
      const item = shop[key];
      assert.ok(item.x >= 0 && item.x + item.w <= width && item.y >= 0 && item.y + item.h <= height, 'shop ' + key + ' out of bounds');
      assert.ok(item.h >= 44);
    }
    assert.equal(game.toggleWeakMotion(), true);
    assert.equal(game.weakMotion, true);
    assert.equal(game.toggleWeakMotion(), false);
    game.gainExp(game.player.expNeed);
    assert.equal(game.state, 'levelup');
    const r2 = game.levelCardRect(1);
    tap(game, r2.x + r2.w - 2, r2.y + r2.h - 2);
    assert.equal(game.state, 'playing');
  }
});

test('T17 deterministic replay across 20/30/60 fps yields identical stages, rewards and outcome', () => {
  function runReplay(fps) {
    const game = createGame();
    const dt = 1000 / fps;
    game.startGame(12345);
    const stick = { identifier: 1, clientX: 80, clientY: 700 };
    let steps = 0;
    while (game.state !== 'win' && game.state !== 'gameover' && steps < 30000) {
      if (game.state === 'levelup') { tapRect(game, game.levelCardRect(0)); continue; }
      if (game.state === 'offer') { tapRect(game, game.offerRects().claim); continue; }
      if (!game.joystick.active) {
        game.handlers.down({ touches: [stick], changedTouches: [stick] });
        game.handlers.move({ touches: [{ identifier: 1, clientX: 112, clientY: 708 }] });
      }
      game.updateOnce(dt);
      steps++;
    }
    return {
      state: game.state,
      reason: game.runReport && game.runReport.reason,
      score: game.score,
      kills: game.kills,
      stage: game.runReport ? game.runReport.stageId : game.stageId,
      timeMs: game.runReport ? game.runReport.timeMs : Math.round(game.gameTime),
      enters: game.events.filter(e => e.type === 'stage_enter').map(e => e.stage),
      offers: game.events.filter(e => e.type === 'offer_result').map(e => e.offerId + ':' + e.result)
    };
  }
  const a = runReplay(20);
  const b = runReplay(30);
  const c = runReplay(60);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  assert.ok(a.stage >= 1);
});

// ===== 其余行为兼容 =====
test('magnet pulls distant gems monotonically at 50ms frames', () => {
  const game = createGame();
  game.startGame(131);
  game.jumpToStage(1);
  game.enemies = [];
  game.player.invincible = 1e9;
  game.player.skillLevels.magnet = 5;
  game.player.magnet = 310;
  game.expGems = [{ x: game.player.x + 21, y: game.player.y, value: 1 }];
  let previous = 21;
  for (let frame = 0; frame < 20 && game.expGems.length; frame++) {
    game.updateOnce(50);
    if (game.expGems.length) {
      const current = Math.hypot(game.expGems[0].x - game.player.x, game.expGems[0].y - game.player.y);
      assert.ok(current <= previous + 1e-9, `distance grew: ${previous} -> ${current}`);
      previous = current;
    }
  }
  assert.equal(game.expGems.length, 0);
});

test('missed bullets are recycled; nuke damage capped at 10% max HP against boss', () => {
  const game = createGame();
  game.startGame(141);
  game.jumpToStage(1);
  game.player.invincible = 1e9;
  game.enemies = [{ x: game.player.x, y: game.player.y - 320, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, shootTimer: 0, hitFlash: 0 }];
  game.fire();
  assert.ok(game.bullets.length > 0);
  game.player.fireInterval = 1e9;
  game.enemies = [];
  game.advance(2000);
  assert.equal(game.bullets.length, 0);

  game.jumpToStage(9);
  const boss = game.finalBoss;
  const full = boss.maxHp;
  game.explodeAt(boss.x, boss.y, 1000, 5000, true);
  assert.equal(boss.hp, full - full * 0.1);
  game.explodeAt(boss.x, boss.y, 1000, 5000, true);
  assert.equal(boss.hp, full - full * 0.2);
});

test('crit sound follows crit flag; consecutive level-ups from one gem queue correctly', () => {
  const game = createGame();
  game.startGame(151);
  game.jumpToStage(1);
  game.enemies = [];
  game.player.invincible = 1e9;
  game.player.fireInterval = 1e9;
  game.player.critChance = 1;
  game.player.damage = 20;
  game.player.bulletCount = 1;
  const target = { x: game.player.x, y: game.player.y - 20, hp: 999, maxHp: 999, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, shootTimer: 0, hitFlash: 0 };
  game.enemies = [target];
  const sounds = [];
  game.Sound.play = name => sounds.push(name);
  game.fire();
  for (let i = 0; i < 6; i++) game.updateOnce(STEP);
  assert.ok(sounds.includes('crit'), 'expected crit sound');
  assert.ok(target.hp < 999);

  const queueGame = createGame();
  queueGame.startGame(152);
  Object.assign(queueGame.player, { level: 6, exp: 43, expNeed: 67 });
  queueGame.expGems = [{ x: queueGame.player.x, y: queueGame.player.y, value: 120 }];
  queueGame.updateOnce(STEP);
  assert.equal(queueGame.state, 'levelup');
  assert.equal(queueGame.pendingLevelUps, 2);
  tapRect(queueGame, queueGame.levelCardRect(0));
  assert.equal(queueGame.state, 'levelup');
  tapRect(queueGame, queueGame.levelCardRect(0));
  assert.equal(queueGame.state, 'playing');
  assert.equal(queueGame.player.level, 8);
  assert.equal(queueGame.player.exp, 6);
});

test('120 second stress run stays bounded and ends in a terminal state', () => {
  const game = createGame();
  game.startGame(161);
  game.player.maxHp = 1e9;
  game.player.hp = 1e9;
  game.player.damage = 1000;
  game.player.bulletCount = 9;
  game.player.fireInterval = 180;
  game.player.critChance = 0;
  let frame = 0;
  let maxBullets = 0;
  let maxEnemies = 0;
  let maxEnemyBullets = 0;
  while (game.gameTime < 120000 && game.state !== 'win' && game.state !== 'gameover' && frame < 30000) {
    if (game.state === 'levelup') { tapRect(game, game.levelCardRect(0)); continue; }
    if (game.state === 'offer') { tapRect(game, game.offerRects().claim); continue; }
    game.updateOnce(STEP);
    maxBullets = Math.max(maxBullets, game.bullets.length);
    maxEnemies = Math.max(maxEnemies, game.enemies.length);
    maxEnemyBullets = Math.max(maxEnemyBullets, game.enemyBullets.length);
    frame++;
  }
  assert.ok(['win', 'gameover'].includes(game.state), 'stress run must finish');
  assert.equal(game.state, 'win');
  assert.ok(maxBullets < 1000, 'max bullets ' + maxBullets);
  assert.ok(maxEnemies < 1000, 'max enemies ' + maxEnemies);
  assert.ok(maxEnemyBullets < 1000, 'max enemy bullets ' + maxEnemyBullets);
  assert.equal(game.bullets.filter(b => b.life < 0).length, 0);
});

test('final boss telegraphs attack for 0.8s before firing; elite warnings at least 1s apart in stage 8', () => {
  const game = createGame();
  game.startGame(171);
  game.jumpToStage(9);
  const boss = game.finalBoss;
  boss.speed = 0;
  game.player.invincible = 1e9;
  game.advance(4000);
  assert.ok(game.bossWarnings.length >= 1);
  for (const w of game.bossWarnings) {
    assert.ok(w.durationMs >= 800 - 0.01 && w.durationMs <= 820, 'telegraph duration ' + w.durationMs);
  }
  assert.ok(game.enemyBullets.length > 0);

  const game8 = createGame();
  game8.startGame(172);
  game8.jumpToStage(8);
  game8.player.invincible = 1e9;
  game8.advance(2500);
  assert.equal(game8.eliteWarnings.length, 2);
  assert.ok(game8.eliteWarnings[1] - game8.eliteWarnings[0] >= 1000 - 0.01);
  assert.equal(game8.enemies.filter(e => e.kind === 'elite').length, 2);
});

test('boss enters phase two at half health once and opens with a readable, gap-equipped ring volley', () => {
  const game = createGame();
  game.startGame(173);
  game.jumpToStage(9);
  const boss = game.finalBoss;
  boss.speed = 0;
  boss.hp = boss.maxHp * 0.5;
  game.player.invincible = 1e9;
  game.player.fireInterval = 1e9;
  game.advance(700);
  assert.equal(boss.phaseTwo, true);
  assert.equal(game.events.filter(event => event.type === 'boss_phase').length, 1);
  assert.equal(boss.warningPattern, 'ring');
  assert.ok(boss.warningRemaining > 0);
  assert.equal(game.banner.placement, 'bottom');
  game.advance(800);
  const ringBullets = game.enemyBullets.filter(bullet => bullet.kind === 'ring');
  assert.equal(ringBullets.length, 8, 'the wider safe lanes leave eight readable outbound bullets');
  assert.ok(ringBullets.every(bullet => bullet.damage === 6));
  assert.ok(game.bossWarnings.some(warning => warning.pattern === 'ring' && warning.durationMs >= 800 - 0.01 && warning.durationMs <= 820));
  game.texts.length = 0;
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text === '首领 II'));
  assert.ok(game.texts.some(item => item.text.includes('首领Ⅱ HP')));
  const phaseTitle = game.texts.find(item => item.text === '首领 · 二阶段');
  assert.ok(phaseTitle && phaseTitle.y > game.windowSize.height * 0.75, 'phase banner stays below the warning area');
  assert.ok(phaseTitle.y < game.windowSize.height - 30, 'phase banner stays visible');
  assert.equal(game.events.filter(event => event.type === 'boss_phase').length, 1);
});

test('active joystick survives stage transitions, supply offers and level-up choices', () => {
  const game = createGame();
  game.startGame(181);
  game.player.invincible = 1e9;
  const stick = { identifier: 1, clientX: 60, clientY: 600 };
  game.handlers.down({ touches: [stick], changedTouches: [stick] });
  game.handlers.move({ touches: [{ identifier: 1, clientX: 108, clientY: 600 }] });
  assert.equal(game.joystick.active, true);
  assert.equal(game.joystick.x, 1);
  game.enemies = [];
  game.gameTime = game.STAGES[0].endMs - 1;
  game.lastSpawn = game.gameTime;
  const beforeStage2 = game.player.x;
  game.advance(50);
  assert.equal(game.stageId, 2);
  assert.equal(game.state, 'playing');
  assert.equal(game.joystick.active, true);
  assert.equal(game.joystick.id, 1);
  const onStage2 = game.player.x;
  assert.ok(onStage2 > beforeStage2, 'held movement should continue after entering stage 2');
  game.advance(200);
  assert.ok(game.player.x > onStage2, 'held input should keep moving after the transition');

  game.enemies = [];
  game.gameTime = game.STAGES[1].endMs - 1;
  game.lastSpawn = game.gameTime;
  game.advance(50);
  assert.equal(game.stageId, 3);
  assert.equal(game.joystick.active, true);
  game.enemies = [];
  game.gameTime = game.STAGES[2].endMs - 1;
  game.lastSpawn = game.gameTime;
  game.advance(50);
  assert.equal(game.state, 'offer');
  assert.equal(game.joystick.active, true);
  const frozenX = game.player.x;
  game.advance(200);
  assert.equal(game.player.x, frozenX);
  const skip = game.offerRects().skip;
  const skipFinger = { identifier: 2, clientX: skip.x + 8, clientY: skip.y + 8 };
  game.handlers.down({ touches: [stick, skipFinger], changedTouches: [skipFinger] });
  game.handlers.up({ changedTouches: [skipFinger] });
  assert.equal(game.stageId, 4);
  assert.equal(game.state, 'playing');
  assert.equal(game.joystick.active, true);
  assert.equal(game.joystick.id, 1);
  const afterOffer = game.player.x;
  game.advance(200);
  assert.ok(game.player.x > afterOffer, 'held movement should resume after skipping supply');

  game.gainExp(game.player.expNeed);
  assert.equal(game.state, 'levelup');
  assert.equal(game.joystick.active, true);
  const beforeChoice = game.player.x;
  game.advance(200);
  assert.equal(game.player.x, beforeChoice, 'clock and movement must freeze during level-up');
  const card = game.levelCardRect(0);
  const cardFinger = { identifier: 3, clientX: card.x + card.w / 2, clientY: card.y + card.h / 2 };
  game.handlers.down({ touches: [stick, cardFinger], changedTouches: [cardFinger] });
  game.handlers.up({ changedTouches: [cardFinger] });
  assert.equal(game.state, 'playing');
  assert.equal(game.joystick.active, true);
  assert.equal(game.joystick.id, 1);
  game.advance(200);
  assert.ok(game.player.x > beforeChoice, 'held movement should resume after choosing a card');

  game.handlers.up({ changedTouches: [{ identifier: 1, clientX: 108, clientY: 600 }] });
  assert.equal(game.joystick.active, false);
  const afterRelease = game.player.x;
  game.advance(200);
  assert.equal(game.player.x, afterRelease);
});

test('fatal damage wins over same-step heal pickup, level-up and boss kill', () => {
  const game = createGame();
  game.startGame(182);
  game.jumpToStage(9);
  game.player.hp = 1;
  game.player.invincible = 0;
  game.player.aura = 20;
  game.player.auraTimer = 249;
  game.player.level = 1;
  game.player.expNeed = 1000;
  const boss = game.finalBoss;
  boss.hp = 1;
  boss.speed = 0;
  boss.x = game.player.x + 80;
  boss.y = game.player.y;
  game.items.push({ x: game.player.x, y: game.player.y, type: 'heal' });
  game.expGems = [{ x: game.player.x, y: game.player.y, value: 500 }];
  game.enemyBullets.push({ x: game.player.x, y: game.player.y, vx: 0, vy: 0, radius: 5, damage: 18, life: 2 });
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'gameover');
  assert.equal(game.runReport.result, 'gameover');
  assert.equal(game.runReport.reason, 'hp');
  assert.equal(game.player.hp, 0);
  assert.equal(game.pendingLevelUps, 0);
  assert.equal(game.levelOptions.length, 0);
  assert.ok(game.score < 600, 'win bonus must not be applied after lethal damage');
});

test('echo evolution fires once per bullet even with multiple piercing hits', () => {
  const game = createGame();
  game.startGame(183);
  game.player.invincible = 1e9;
  game.player.critChance = 0;
  game.player.fireInterval = 1e9;
  game.player.evolutions.echo = true;
  game.player.explode = false;
  game.player.x = 195;
  game.player.y = 700;
  const target = (y) => ({ x: 195, y, hp: 200, maxHp: 200, speed: 0, damage: 0, radius: 10, exp: 0, kind: 'normal', shootTimer: 0, hitFlash: 0 });
  const enemies = [target(620), target(540), target(460)];
  game.enemies = enemies;
  game.lastSpawn = game.gameTime;
  game.bullets = [{ x: 195, y: 640, vx: 0, vy: -600, damage: 20, life: 2, pierceLeft: 2, echoPending: false, echoUsed: false, explode: false, crit: false, hitIds: new Set() }];
  game.advance(500);
  assert.equal(enemies[0].hp, 180);
  assert.equal(enemies[1].hp, 173, 'echo should trigger on the first hit after the first pierce');
  assert.equal(enemies[2].hp, 180, 'echo must not trigger again after a later pierce');
});

test('evolution hints and recommendations evaluate the offered pick', () => {
  const cases = [
    { setup: ['aura'], needed: 'orbit', ev: 'starRing' },
    { setup: ['pierce'], needed: 'explode', ev: 'echo' },
    { setup: ['move'], needed: 'magnet', ev: 'lightstrike' }
  ];
  for (const item of cases) {
    let verified = false;
    for (let seed = 1; seed < 400 && !verified; seed++) {
      const game = createGame();
      game.startGame(seed);
      for (const skill of item.setup) game.applySkill(skill);
      assert.equal(game.player.evolutions[item.ev], false);
      game.gainExp(game.player.expNeed);
      assert.equal(game.state, 'levelup');
      const index = game.levelOptions.findIndex(option => option.id === item.needed);
      if (index < 0) continue;
      const option = game.levelOptions[index];
      assert.equal(option.hint.ready, true, item.ev + ' hint should be ready for completing card');
      assert.equal(option.hint.id, item.ev);
      assert.ok(option.hint.text.includes('可进化'));
      assert.equal(option.recommended, true, item.ev + ' completing card should be recommended');
      tapRect(game, game.levelCardRect(index));
      assert.equal(game.player.evolutions[item.ev], true);
      verified = true;
    }
    assert.ok(verified, 'could not find an offer for ' + item.ev);
  }
});

test('each run rotates one recommended evolution and guides the first card toward it', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 3; seed++) {
    const game = createGame();
    game.startGame(seed);
    const focus = game.EVOLUTIONS.find(ev => ev.id === game.recommendedEvolutionId);
    assert.ok(focus);
    seen.add(focus.id);
    assert.equal(game.player.evolutions[focus.id], false);
    game.gainExp(game.player.expNeed);
    assert.equal(game.state, 'levelup');
    assert.ok(game.levelOptions.some(option => focus.skills.some(pair => pair[0] === option.id)), 'focused evolution should be present in the first offer');
    const first = game.levelOptions.find(option => option.recommended);
    assert.equal(first.hint.id, focus.id);
    assert.ok(focus.skills.some(pair => pair[0] === first.id));
    game.texts.length = 0;
    game.drawOnce();
    assert.ok(game.texts.some(item => item.text.includes(`推荐：${focus.name}`)));
    tapRect(game, game.levelCardRect(game.levelOptions.indexOf(first)));
    assert.equal(game.player.evolutions[focus.id], false);
    game.gainExp(game.player.expNeed);
    assert.equal(game.state, 'levelup');
    const partner = game.levelOptions.find(option => option.recommended);
    assert.equal(partner.hint.ready, true);
    assert.equal(partner.hint.id, focus.id);
    assert.notEqual(partner.id, first.id);
    tapRect(game, game.levelCardRect(game.levelOptions.indexOf(partner)));
    assert.equal(game.player.evolutions[focus.id], true);
  }
  assert.deepEqual([...seen].sort(), ['echo', 'lightstrike', 'starRing']);
});

test('upgrade title follows the actually recommended card after the opening route completes', () => {
  const game = createGame();
  game.startGame(1);
  const focus = game.EVOLUTIONS.find(ev => ev.id === game.recommendedEvolutionId);
  for (const [skillId] of focus.skills) game.applySkill(skillId);
  assert.equal(game.player.evolutions[focus.id], true);
  game.gainExp(game.player.expNeed);
  assert.equal(game.state, 'levelup');
  const recommended = game.levelOptions.find(option => option.recommended);
  assert.ok(recommended);
  game.texts.length = 0;
  game.drawOnce();
  const header = game.texts.find(item => String(item.text).startsWith('选择技能 · 推荐：'));
  const expectedName = recommended.hint ? recommended.hint.name : recommended.name;
  assert.equal(header.text, `选择技能 · 推荐：${expectedName}`);
  assert.notEqual(header.text, `选择技能 · 推荐：${focus.name}`);
});

test('stale close callback cannot complete a later loading video request', async () => {
  const ad = createAdMock();
  const game = createGame({ adMock: ad });
  game.CONFIG.ads.unitId = 'unit-test';
  game.startGame(184);
  game.jumpToStage(3);
  game.enemies = [];
  game.player.hp = 50;
  game.player.invincible = 0;
  game.gameTime = 30000 - 1;
  game.updateOnce(STEP + 0.2);
  tapRect(game, game.offerRects().claim);
  await flushMicrotasks();
  assert.equal(game.state, 'adPending');
  assert.equal(ad.showCalls, 1);
  const firstClose = ad.closeCb;
  firstClose({ isEnded: false });
  assert.equal(game.state, 'offer');
  assert.equal(game.player.hp, 50);
  ad.nextLoad = 'pending';
  tapRect(game, game.offerRects().claim);
  await flushMicrotasks();
  assert.equal(game.state, 'adPending');
  assert.ok(ad.pendingLoad);
  firstClose({ isEnded: true });
  assert.equal(game.state, 'adPending', 'stale close must be ignored while the next request loads');
  assert.equal(game.player.hp, 50);
  assert.equal(game.offersGranted.supply3, undefined);
  assert.equal(ad.showCalls, 1);
  ad.pendingLoad.resolve();
  await flushMicrotasks();
  assert.equal(game.state, 'adPending');
  assert.equal(ad.showCalls, 2);
  ad.closeCb({ isEnded: true });
  assert.equal(game.state, 'playing');
  assert.equal(game.stageId, 4);
  assert.equal(game.player.hp, 90);
  assert.equal(game.offersGranted.supply3, true);
});

test('video close while hidden defers resume; missing close recovers without reward', async () => {
  function openVideo(seed) {
    const ad = createAdMock();
    const game = createGame({ adMock: ad });
    game.CONFIG.ads.unitId = 'unit-test';
    game.startGame(seed);
    game.jumpToStage(3);
    game.enemies = [];
    game.player.hp = 50;
    game.player.invincible = 0;
    game.gameTime = 30000 - 1;
    game.updateOnce(STEP + 0.2);
    tapRect(game, game.offerRects().claim);
    return { ad, game };
  }
  const first = openVideo(185);
  await flushMicrotasks();
  first.game.handlers.hide();
  first.ad.closeCb({ isEnded: true });
  assert.equal(first.game.offersGranted.supply3, true);
  assert.equal(first.game.state, 'paused');
  assert.equal(first.game.stageId, 3, 'stage must not advance while backgrounded');
  first.game.advance(1000);
  assert.equal(first.game.gameTime, 30000);
  first.game.handlers.show();
  assert.equal(first.game.state, 'playing');
  assert.equal(first.game.stageId, 4);
  assert.equal(first.game.gameTime, 30000);
  assert.equal(first.game.player.hp, 90);

  const second = openVideo(186);
  await flushMicrotasks();
  second.game.handlers.hide();
  second.game.handlers.show();
  for (const callback of second.game.timers.splice(0)) callback();
  assert.equal(second.game.state, 'offer');
  assert.equal(second.game.offersGranted.supply3, undefined);
  assert.ok(second.game.activeOffer.message.includes('未收到观看结果'));
  tapRect(second.game, second.game.offerRects().skip);
  assert.equal(second.game.stageId, 4);
});

test('viewport scaling normalizes movement, spawn geometry and pickup ranges', () => {
  for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
    const scale = Math.max(width, height) / 844;
    const game = createGame({ width, height });
    game.startGame(187);
    assert.ok(Math.abs(game.getMoveSpeed() - 200 * scale) < 1e-9);
    assert.ok(Math.abs(game.player.magnet - 60 * scale) < 1e-9);
    game.applySkill('magnet');
    assert.ok(Math.abs(game.player.magnet - 110 * scale) < 1e-9);
    game.enemies = [];
    game.gameTime = 1100;
    game.lastSpawn = 0;
    game.advance(50);
    const enemy = game.enemies[0];
    assert.ok(enemy && enemy.kind === 'normal');
    const distance = Math.hypot(enemy.x - game.player.x, enemy.y - game.player.y);
    assert.ok(Math.abs(distance - 380 * scale) <= 6 * scale);
    assert.ok(Math.abs(enemy.radius - 12 * scale) < 1e-9);
    const normalizedSpeed = enemy.speed / scale;
    assert.ok(normalizedSpeed >= 55 - 1e-9 && normalizedSpeed <= 85 + 1e-9, 'enemy speed not normalized: ' + normalizedSpeed);
  }
});

test('audio uses normal, expert and boss modes with new feedback cues', () => {
  const game = createGame({ audio: true });
  game.startGame(201);
  assert.equal(game.Sound.bgmMode, 'normal');
  game.jumpToStage(7);
  assert.equal(game.Sound.bgmMode, 'expert');
  game.jumpToStage(9);
  assert.equal(game.Sound.bgmMode, 'boss');
  game.jumpToStage(1);
  assert.equal(game.Sound.bgmMode, 'normal');
  for (const cue of ['combo', 'reward', 'stage', 'lowhp', 'evolve', 'lightstrike', 'enrage']) {
    assert.doesNotThrow(() => game.Sound.play(cue));
  }
});

test('banners mark stages, evolutions, combo milestones and low-health danger', () => {
  const game = createGame();
  game.startGame(202);
  assert.ok(game.banner && game.banner.title.includes('第1关'));
  assert.ok(game.banner.subtitle.includes('走位'));
  game.applySkill('orbit');
  game.applySkill('aura');
  assert.equal(game.player.evolutions.starRing, true);
  assert.ok(game.banner.title.includes('进化'));
  assert.ok(game.banner.title.includes('星环'));
  assert.ok(game.banner.subtitle.includes('光环'));
  game.combo = 4;
  game.enemies.push({ x: 80, y: 80, hp: 1, maxHp: 1, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, color: '#ef5350' });
  game.killEnemy(game.enemies[0]);
  assert.equal(game.combo, 5);
  assert.ok(game.banner.title.includes('5 连击'));
  assert.ok(game.events.some(event => event.type === 'combo_milestone' && event.milestone === 5 && event.tier === 1));
  game.combo = 9;
  game.enemies.push({ x: 80, y: 80, hp: 1, maxHp: 1, speed: 0, damage: 0, radius: 12, kind: 'normal', exp: 0, color: '#ef5350' });
  game.killEnemy(game.enemies[0]);
  assert.equal(game.combo, 10);
  assert.ok(game.banner.title.includes('10 连击'));
  assert.ok(game.events.some(event => event.type === 'combo_milestone' && event.milestone === 10 && event.tier === 2));
  game.player.hp = 30;
  game.player.invincible = 0;
  game.damagePlayer(10);
  assert.equal(game.hitsTaken, 1);
  assert.equal(game.lowHpWarned, true);
  assert.equal(game.banner.title, '背水一战');
});

test('result report records highlights, new record and richer share title', () => {
  const shares = [];
  const game = createGame({ share: options => shares.push(options) });
  game.startGame(203);
  game.score = 700;
  game.player.hp = 1;
  game.winGame();
  assert.equal(game.runReport.newRecord, true);
  assert.equal(game.runReport.hitsTaken, 0);
  assert.ok(game.runReport.highlights.includes('绝境 1 血通关'));
  assert.ok(game.runReport.highlights.includes('无伤通关'));
  assert.equal(game.score, 1200);
  assert.equal(game.bestScore, 1200);
  game.texts.length = 0;
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text === '绝境通关!'));
  assert.ok(game.texts.some(item => item.text.includes('最高: 1200')));
  assert.ok(game.texts.some(item => item.text.includes('★新纪录')));
  assert.ok(game.texts.some(item => item.text.includes('绝境 1 血通关')));
  assert.equal(game.shareReport(), true);
  assert.ok(shares[0].title.includes('弹幕生存'));
  assert.ok(shares[0].title.includes('绝境 1 血通关'));

  const loss = createGame();
  loss.startGame(204);
  loss.jumpToStage(7);
  loss.endGame();
  assert.ok(loss.runReport.highlights.includes('高手关幸存者'));
});

test('start screen, supply card metadata and reward feedback are complete on small screens', () => {
  const start = createGame({ width: 320, height: 568, safeTop: 20 });
  start.drawOnce();
  assert.ok(start.texts.some(item => item.text === '弹幕生存'));
  assert.ok(start.texts.some(item => item.text.includes('九关')));
  assert.ok(start.texts.some(item => item.text.includes('点击开始')));
  assert.ok(start.texts.some(item => item.text.includes('补给')));

  const game = createGame({ width: 320, height: 568, safeTop: 20 });
  game.startGame(205);
  game.jumpToStage(3);
  game.enemies = [];
  game.player.hp = 50;
  game.player.invincible = 0;
  game.gameTime = 30000 - 1;
  game.updateOnce(STEP + 0.2);
  assert.equal(game.state, 'offer');
  assert.equal(game.activeOffer.icon, '💊');
  assert.ok(game.activeOffer.badge.includes('第 3 关末'));
  assert.ok(game.activeOffer.footer.includes('不领取则无补给增益'));
  const rects = game.offerRects();
  assert.ok(rects.card.y >= 0 && rects.card.y + rects.card.h <= 568);
  assert.ok(rects.claim.y >= rects.card.y + 220, 'message must not overlap the claim button');
  assert.ok(rects.skip.y + rects.skip.h <= rects.card.y + rects.card.h);
  game.texts.length = 0;
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text.includes('第 3 关末')));
  assert.ok(game.texts.some(item => item.text.includes('不领取则无补给增益')));
  tapRect(game, rects.claim);
  assert.equal(game.stageId, 4);
  assert.ok(game.texts.some(item => item.text.includes('补给')));
  assert.ok(game.events.some(event => event.type === 'offer_result' && event.result === 'granted'));
});

test('renderer draws every enemy archetype, player trail and low-health overlay safely', () => {
  const game = createGame();
  game.startGame(206);
  game.player.invincible = 1e9;
  game.player.hp = 15;
  const archetypes = ['normal', 'fast', 'tank', 'split', 'shooter'];
  game.enemies = archetypes.map((typeName, index) => ({
    x: 60 + index * 60, y: 200, hp: 20, maxHp: 40, speed: 0, damage: 1,
    radius: 12, color: '#ef5350', kind: typeName === 'split' ? 'split' : typeName === 'shooter' ? 'shooter' : 'normal',
    typeName, exp: 0, shootTimer: 0, hitFlash: 0
  }));
  game.enemies.push({ x: 120, y: 320, hp: 100, maxHp: 200, speed: 0, damage: 1, radius: 17, color: '#ffb300', kind: 'elite', exp: 0, shootTimer: 0, hitFlash: 0 });
  game.enemies.push({ x: 220, y: 320, hp: 901, maxHp: 1800, speed: 0, damage: 1, radius: 34, color: '#c62828', kind: 'boss', isFinalBoss: true, exp: 0, warningRemaining: 100, hitFlash: 0 });
  game.advance(100);
  game.texts.length = 0;
  assert.doesNotThrow(() => game.drawOnce());
  assert.ok(game.texts.some(item => item.text === '首领'));
  assert.ok(game.texts.some(item => item.text === '精英'));
});

test('adaptive audio: volume levels, dynamic intensity and tiered combo cue', () => {
  const game = createGame({ audio: true });
  game.startGame(301);
  assert.equal(game.Sound.bgmMode, 'normal');
  assert.equal(game.Sound.volumeLabel(), '音量:中');
  assert.equal(game.Sound.cycleVolume(), 2);
  assert.equal(game.Sound.volumeLabel(), '音量:高');
  assert.equal(game.Sound.cycleVolume(), 0);
  assert.equal(game.Sound.volumeLabel(), '音量:低');
  assert.equal(game.Sound.cycleVolume(), 1);
  game.jumpToStage(3);
  assert.equal(game.Sound.bgmMode, 'normal');
  assert.equal(game.Sound.intensity, 1);
  game.jumpToStage(7);
  assert.equal(game.Sound.bgmMode, 'expert');
  assert.equal(game.Sound.intensity, 2);
  game.jumpToStage(9);
  assert.equal(game.Sound.bgmMode, 'boss');
  assert.equal(game.Sound.intensity, 3);
  const before = game.Sound.timers.length;
  game.Sound.play('combo', 4);
  assert.ok(game.Sound.timers.length > before, 'high combo tier should schedule a layered arpeggio');
});

test('start preview and optional supporter demo flow work on small screens and persist', () => {
  const game = createGame({ width: 320, height: 568, safeTop: 20 });
  game.texts.length = 0;
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text.includes('星环')));
  assert.ok(game.texts.some(item => item.text.includes('回响')));
  assert.ok(game.texts.some(item => item.text.includes('10s 初阵')));
  assert.ok(game.texts.some(item => item.text.includes('支持作者')));
  assert.equal(game.paymentMode(), 'demo');
  tapRect(game, game.supportRect());
  assert.equal(game.state, 'shop');
  game.texts.length = 0;
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text.includes('演示模式')));
  assert.ok(game.texts.some(item => item.text.includes('不会扣费')));
  const rects = game.shopRects();
  tapRect(game, rects.buy);
  assert.equal(game.supporterUnlocked, true);
  assert.equal(game.storage.get(game.SUPPORTER_KEY), true);
  assert.equal(game.events.filter(e => e.type === 'payment_result' && e.result === 'granted' && e.mode === 'demo').length, 1);
  tapRect(game, rects.back);
  assert.equal(game.state, 'start');
  game.texts.length = 0;
  game.drawOnce();
  assert.ok(game.texts.some(item => item.text.includes('星辉赞助者')));
  const reloaded = createGame({ storage: { [game.SUPPORTER_KEY]: true } });
  assert.equal(reloaded.supporterUnlocked, true);
});

test('result screen exposes optional support shop and returns to the result', () => {
  const game = createGame({ width: 320, height: 568, safeTop: 20 });
  game.startGame(302);
  game.endGame();
  const rects = game.resultRects();
  const sr = rects.support;
  assert.ok(sr.x >= 0 && sr.x + sr.w <= 320 && sr.y >= 0 && sr.y + sr.h <= 568);
  assert.ok(sr.h >= 44);
  tapRect(game, sr);
  assert.equal(game.state, 'shop');
  tapRect(game, game.shopRects().back);
  assert.equal(game.state, 'gameover');
  assert.ok(game.runReport);
});

test('midas payment grants only on success, handles cancel/timeout/stale callbacks and iOS fallback', () => {
  let captured = null;
  const game = createGame({ midas: opts => { captured = opts; } });
  game.CONFIG.payments.enabled = true;
  game.CONFIG.payments.midas.offerId = 'offer-test';
  assert.equal(game.paymentMode(), 'midas');
  game.openShop();
  assert.equal(game.buySupporter(), true);
  assert.equal(game.paymentState, 'paying');
  assert.equal(game.supporterUnlocked, false);
  assert.equal(captured.offerId, 'offer-test');
  assert.equal(captured.buyQuantity, 1);
  assert.equal(game.closeShop(), false, 'cannot leave while payment is in flight');
  captured.success();
  assert.equal(game.supporterUnlocked, true);
  assert.equal(game.paymentState, 'success');
  assert.equal(game.storage.get(game.SUPPORTER_KEY), true);
  assert.equal(game.events.filter(e => e.type === 'payment_result' && e.result === 'granted' && e.mode === 'midas').length, 1);
  captured.success();
  assert.equal(game.events.filter(e => e.type === 'payment_result' && e.result === 'granted').length, 1);
  tapRect(game, game.shopRects().back);
  assert.equal(game.state, 'start');

  let failedOpts = null;
  const cancelGame = createGame({ midas: opts => { failedOpts = opts; } });
  cancelGame.CONFIG.payments.enabled = true;
  cancelGame.CONFIG.payments.midas.offerId = 'offer-cancel';
  cancelGame.openShop();
  cancelGame.buySupporter();
  failedOpts.fail({ errMsg: 'requestPayment:fail cancel' });
  assert.equal(cancelGame.paymentState, 'failed');
  assert.equal(cancelGame.supporterUnlocked, false);
  assert.ok(cancelGame.paymentMessage.includes('已取消'));
  failedOpts.success();
  assert.equal(cancelGame.supporterUnlocked, false, 'stale success after cancel must be ignored');

  let timeoutOpts = null;
  const timeoutGame = createGame({ midas: opts => { timeoutOpts = opts; } });
  timeoutGame.CONFIG.payments.enabled = true;
  timeoutGame.CONFIG.payments.midas.offerId = 'offer-timeout';
  timeoutGame.openShop();
  timeoutGame.buySupporter();
  assert.equal(timeoutGame.paymentState, 'paying');
  const pendingTimers = timeoutGame.timers.splice(0);
  assert.ok(pendingTimers.length >= 1);
  for (const timer of pendingTimers) timer();
  assert.equal(timeoutGame.paymentState, 'failed');
  assert.equal(timeoutGame.supporterUnlocked, false);
  timeoutOpts.success();
  assert.equal(timeoutGame.supporterUnlocked, false, 'late success after timeout must be ignored');

  const ios = createGame({ platform: 'ios', midas: () => { throw new Error('must not request midas on iOS'); } });
  ios.CONFIG.payments.enabled = true;
  ios.CONFIG.payments.midas.offerId = 'offer-ios';
  assert.equal(ios.paymentMode(), 'demo');
  ios.openShop();
  assert.doesNotThrow(() => ios.buySupporter());
  assert.equal(ios.supporterUnlocked, true);
});

(async () => {
  for (const [name, fn] of queue) {
    try {
      await fn();
      results.push(['PASS', name]);
    } catch (error) {
      results.push(['FAIL', name, error.message]);
    }
  }
  for (const row of results) console.log(row.join(' | '));
  const failures = results.filter(row => row[0] === 'FAIL');
  console.log(`\n${results.length - failures.length}/${results.length} passed`);
  process.exitCode = failures.length ? 1 : 0;
})();
