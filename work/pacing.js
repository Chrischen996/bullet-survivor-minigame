const fs = require('node:fs');
const source = fs.readFileSync('minigame-template/js/main.js', 'utf8');
function simulate(seed) {
  const input = {};
  const noop = () => {};
  const ctx = new Proxy({}, { get: () => noop, set: () => true });
  const wx = {
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3, safeArea: { top: 47 } }),
    createCanvas: () => ({ getContext: () => ctx }),
    onTouchStart: handler => input.down = handler,
    onTouchMove: handler => input.move = handler,
    onTouchEnd: handler => input.up = handler,
    getStorageSync: () => 0,
    setStorageSync: noop
  };
  let randomState = seed;
  const math = Object.create(Math);
  math.random = () => { randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0; return randomState / 4294967296; };
  const game = new Function('wx', 'requestAnimationFrame', 'setTimeout', 'Math', 'input', source + `
    return {
      startGame, update, get state() { return state; }, set state(value) { state = value; },
      get gameTime() { return gameTime; }, set gameTime(value) { gameTime = value; },
      get lastSpawn() { return lastSpawn; }, set lastSpawn(value) { lastSpawn = value; },
      get nextBossAt() { return nextBossAt; },
      get player() { return player; }, get joystick() { return joystick; },
      get enemies() { return enemies; }, get kills() { return kills; },
      get bossLevel() { return bossLevel; }, get levelOptions() { return levelOptions; },
      getSpawnInterval
    };
  `)(wx, noop, handler => input.bossReady = handler, math, input);

  const pointer = (left, top) => ({ identifier: 1, clientX: left, clientY: top });
  function tap(left, top) {
    const touch = pointer(left, top);
    input.down({ touches: [touch] });
    input.up({ changedTouches: [touch] });
  }
  tap(195, 540);
  let firstEnemy = null;
  let firstKill = null;
  let firstSkill = null;
  let frame = 0;
  let intervalAt25 = null;
  while (game.gameTime < 90000 && game.state !== 'gameover') {
    if (game.state === 'boss') input.bossReady();
    if (game.state === 'levelup') {
      firstSkill ??= game.gameTime;
      input.up({ changedTouches: [pointer(80, 645)] });
      tap(195, 414);
      if (game.state !== 'playing') throw new Error('level card did not apply');
    }
    if (!game.joystick.active) input.down({ touches: [pointer(80, 645)] });
    const targetAngle = game.gameTime * 0.0015;
    const dx = 195 + 120 * Math.cos(targetAngle) - game.player.x;
    const dy = 422 + 120 * Math.sin(targetAngle) - game.player.y;
    const distance = Math.max(3.5, Math.hypot(dx, dy));
    input.move({ touches: [pointer(80 + 48 * dx / distance, 645 + 48 * dy / distance)] });
    const interval = game.getSpawnInterval();
    game.update([17, 16, 17][frame++ % 3]);
    if (intervalAt25 === null && game.gameTime >= 25000) intervalAt25 = game.getSpawnInterval();
    if (firstEnemy === null && game.enemies.some(enemy => enemy.x + enemy.radius > 0 && enemy.x - enemy.radius < 390 && enemy.y + enemy.radius > 0 && enemy.y - enemy.radius < 844)) firstEnemy = game.gameTime;
    if (firstKill === null && game.kills > 0) firstKill = game.gameTime;
    if (frame > 5700) throw new Error('simulation stalled');
  }
  input.up({ changedTouches: [pointer(80, 645)] });
  return { seed, gameTime: game.gameTime, kills: game.kills, bossLevel: game.bossLevel, firstEnemy, firstKill, firstSkill, intervalAt25, level: game.player.level, state: game.state };
}
function median(key) {
  const sorted = results.map(result => result[key]).filter(Number.isFinite).sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
}
const results = Array.from({ length: 100 }, (_, index) => simulate((index + 1) * 1000003));
const summary = {
  runs: results.length,
  medianSurvivalMs: median('gameTime'),
  medianKills: median('kills'),
  medianFirstEnemyMs: median('firstEnemy'),
  medianFirstKillMs: median('firstKill'),
  firstUpgradeCount: results.filter(result => result.firstSkill !== null).length,
  medianFirstUpgradeMs: median('firstSkill'),
  intervalAt25sValues: [...new Set(results.map(result => result.intervalAt25))],
  bossWarnings: results.filter(result => result.bossLevel > 0).length,
  ended: results.filter(result => result.state === 'gameover').length
};
console.log(JSON.stringify(summary, null, 2));
