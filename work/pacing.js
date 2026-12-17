const fs = require('node:fs');
const source = fs.readFileSync('minigame-template/js/main.js', 'utf8');
const STEP = 1000 / 60;

const args = {};
for (const arg of process.argv.slice(2)) {
  const match = arg.match(/^--([^=]+)=(.*)$/);
  if (match) args[match[1]] = match[2];
}
const policyName = args.policy || 'first';
const runCount = Number(args.runs) || 100;
const skipOffers = args.skip === '1';
const viewportWidth = Number(args.width) || 390;
const viewportHeight = Number(args.height) || 844;
const viewportScale = Math.max(viewportWidth, viewportHeight) / 844;

const PRIORITY = ['aura', 'maxhp', 'damage', 'orbit', 'explode', 'speed', 'pierce', 'crit', 'multishot', 'magnet', 'move', 'heal'];
const POLICIES = {
  first: () => 0,
  recommended: options => options.findIndex(option => option.recommended),
  priority: (options, player) => {
    const heal = options.findIndex(skill => skill.id === 'heal');
    if (heal >= 0 && player.hp <= 40) return heal;
    let best = 0;
    for (let i = 1; i < options.length; i++) {
      if (PRIORITY.indexOf(options[i].id) < PRIORITY.indexOf(options[best].id)) best = i;
    }
    return best;
  }
};
const chooseCard = POLICIES[policyName] || POLICIES.first;

function simulate(seed) {
  const noop = () => {};
  const ctx = new Proxy({}, { get: () => noop, set: () => true });
  const wx = {
    getSystemInfoSync: () => ({ windowWidth: viewportWidth, windowHeight: viewportHeight, pixelRatio: 3, safeArea: { top: 47 } }),
    getMenuButtonBoundingClientRect: () => null,
    createCanvas: () => ({ getContext: () => ctx }),
    onTouchStart: noop, onTouchMove: noop, onTouchEnd: noop, onTouchCancel: noop,
    onHide: noop, onShow: noop,
    getStorageSync: () => 0,
    setStorageSync: noop
  };
  const game = new Function('wx', 'requestAnimationFrame', 'setTimeout', source + `
    return {
      startGame, update, get state() { return state; }, get stageId() { return stageId; },
      get gameTime() { return gameTime; }, get player() { return player; }, get enemies() { return enemies; },
      get kills() { return kills; }, get levelOptions() { return levelOptions; }, get joystick() { return joystick; },
      levelCardRect, handleLevelUpChoice, claimOffer, skipOffer,
      get runReport() { return runReport; }, get events() { return events; }
    };
  `)(wx, noop, noop);

  game.startGame(seed);
  let firstEnemy = null;
  let firstKill = null;
  let firstSkill = null;
  let frame = 0;
  while (game.state !== 'win' && game.state !== 'gameover' && game.gameTime < 120000 + 1000 && frame < 20000) {
    if (game.state === 'levelup') {
      if (firstSkill === null) firstSkill = game.gameTime;
      const options = game.levelOptions;
      const index = Math.max(0, Math.min(options.length - 1, chooseCard(options, game.player)));
      const rect = game.levelCardRect(index);
      if (!game.handleLevelUpChoice(rect.x + rect.w / 2, rect.y + rect.h / 2)) throw new Error('level card did not apply');
      continue;
    }
    if (game.state === 'offer') {
      if (skipOffers) game.skipOffer();
      else game.claimOffer();
      continue;
    }
    const targetAngle = game.gameTime * 0.0015;
    const targetX = viewportWidth / 2 + 120 * viewportScale * Math.cos(targetAngle);
    const targetY = viewportHeight / 2 + 120 * viewportScale * Math.sin(targetAngle);
    const dx = targetX - game.player.x;
    const dy = targetY - game.player.y;
    const distance = Math.max(3.5 * viewportScale, Math.hypot(dx, dy));
    game.joystick.active = true;
    game.joystick.x = dx / distance;
    game.joystick.y = dy / distance;
    game.update(STEP);
    frame++;
    if (firstEnemy === null && game.enemies.some(e => e.x + e.radius > 0 && e.x - e.radius < viewportWidth && e.y + e.radius > 0 && e.y - e.radius < viewportHeight)) {
      firstEnemy = game.gameTime;
    }
    if (firstKill === null && game.kills > 0) firstKill = game.gameTime;
  }
  const events = game.events;
  const entered = events.filter(e => e.type === 'stage_enter').map(e => e.stage);
  const report = game.runReport;
  return {
    seed,
    state: game.state,
    reason: report ? report.reason : null,
    gameTime: report ? report.timeMs : Math.round(game.gameTime),
    kills: game.kills,
    stage: Math.max(...entered, 1),
    bossReached: entered.includes(9),
    firstEnemy,
    firstKill,
    firstSkill,
    level: game.player.level
  };
}

function median(key) {
  const sorted = results.map(result => result[key]).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
}

const results = Array.from({ length: runCount }, (_, index) => simulate((index + 1) * 1000003));
const stageReach = {};
for (let stage = 1; stage <= 9; stage++) stageReach[stage] = results.filter(result => result.stage >= stage).length;
const wins = results.filter(result => result.state === 'win').length;
const reachedExpert = results.filter(result => result.stage >= 7).length;
const reachedBoss = results.filter(result => result.bossReached).length;
const summary = {
  policy: policyName,
  offers: skipOffers ? 'skip' : 'claim',
  viewport: { width: viewportWidth, height: viewportHeight, scale: Number(viewportScale.toFixed(4)) },
  runs: results.length,
  medianSurvivalMs: median('gameTime'),
  medianKills: median('kills'),
  medianFirstEnemyMs: median('firstEnemy'),
  medianFirstKillMs: median('firstKill'),
  firstKillWithin5s: results.filter(result => result.firstKill !== null && result.firstKill <= 5000).length,
  firstUpgradeCount: results.filter(result => result.firstSkill !== null).length,
  medianFirstUpgradeMs: median('firstSkill'),
  firstUpgradeWithin15s: results.filter(result => result.firstSkill !== null && result.firstSkill <= 15000).length,
  stageReach,
  expertReachCount: reachedExpert,
  bossReachCount: reachedBoss,
  wins,
  expertClearRate: reachedExpert ? Number((wins / reachedExpert).toFixed(4)) : null,
  bossClearRate: reachedBoss ? Number((wins / reachedBoss).toFixed(4)) : null,
  globalClearRate: Number((wins / results.length).toFixed(4)),
  endedHp: results.filter(result => result.state === 'gameover' && result.reason === 'hp').length,
  endedTimeout: results.filter(result => result.state === 'gameover' && result.reason === 'timeout').length
};
console.log(JSON.stringify(summary, null, 2));
