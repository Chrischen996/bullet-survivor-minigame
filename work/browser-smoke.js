const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    'C:/Program Files/nodejs/node_modules/@playwright/mcp/node_modules/playwright-core',
    'playwright-core',
    'playwright'
  ].filter(Boolean);
  for (const candidate of candidates) {
    try { return require(candidate); } catch (e) {}
  }
  throw new Error('playwright-core not found; set PLAYWRIGHT_CORE');
}

function chromiumPath() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    'C:/Users/Cccch/AppData/Local/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-win64/chrome-headless-shell.exe'
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

const root = path.resolve('minigame-template/web');
const outDir = path.resolve('docs/evidence/screenshots');
const reportPath = path.resolve('docs/evidence/browser-smoke-report.json');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(path.dirname(reportPath), { recursive: true });

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(root, rel);
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': ext === '.html' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' });
    res.end(data);
  });
});

async function tapRect(page, rect) {
  await page.touchscreen.tap(rect.x + rect.w / 2, rect.y + rect.h / 2);
  await page.waitForTimeout(140);
}

async function readEval(page, expression) {
  return page.evaluate(expr => eval(expr), expression);
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(outDir, name) });
  return `docs/evidence/screenshots/${name}`;
}

async function runViewport(browser, width, height, label, screenshots) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push('pageerror: ' + error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push('console: ' + message.text());
  });
  await page.addInitScript(() => {
    window.__texts = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...rest) {
      window.__texts.push(String(text));
      if (window.__texts.length > 1200) window.__texts.splice(0, 400);
      return original.call(this, text, x, y, ...rest);
    };
  });
  const base = globalThis.__SERVER_URL;
  await page.goto(base + '/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(350);
  const result = { viewport: `${width}x${height}`, states: {}, errors };

  result.states.start = await readEval(page, 'state');
  assert.equal(result.states.start, 'start');
  screenshots.push(await screenshot(page, `${label}-01-start.png`));

  await tapRect(page, await readEval(page, 'supportRect()'));
  result.states.shop = await readEval(page, 'state');
  assert.equal(result.states.shop, 'shop');
  assert.equal(await readEval(page, 'paymentMode()'), 'demo');
  screenshots.push(await screenshot(page, `${label}-02-shop.png`));

  await tapRect(page, (await readEval(page, 'shopRects()')).buy);
  assert.equal(await readEval(page, 'supporterUnlocked'), true);
  assert.equal(await readEval(page, 'paymentState'), 'success');
  screenshots.push(await screenshot(page, `${label}-03-shop-unlocked.png`));

  await tapRect(page, (await readEval(page, 'shopRects()')).back);
  result.states.backFromShop = await readEval(page, 'state');
  assert.equal(result.states.backFromShop, 'start');
  screenshots.push(await screenshot(page, `${label}-04-start-supporter.png`));

  const startButton = { x: width / 2 - 110, y: await readEval(page, 'startButtonY()'), w: 220, h: 56 };
  await tapRect(page, startButton);
  result.states.playing = await readEval(page, 'state');
  assert.equal(result.states.playing, 'playing');

  await readEval(page, 'gainExp(player.expNeed)');
  await page.waitForTimeout(120);
  result.states.levelup = await readEval(page, 'state');
  assert.equal(result.states.levelup, 'levelup');
  screenshots.push(await screenshot(page, `${label}-05-levelup.png`));

  await tapRect(page, await readEval(page, 'levelCardRect(0)'));
  result.states.afterPick = await readEval(page, 'state');
  assert.equal(result.states.afterPick, 'playing');

  await readEval(page, "applySkill('move');");
  await page.waitForTimeout(930);
  await readEval(page, "applySkill('magnet');");
  await page.waitForTimeout(140);
  result.states.lightstrike = await readEval(page, 'player.evolutions.lightstrike');
  assert.equal(result.states.lightstrike, true);
  screenshots.push(await screenshot(page, `${label}-05b-lightstrike.png`));

  await readEval(page, 'gainExp(player.expNeed)');
  await page.waitForTimeout(120);
  result.states.levelupAfterEvolution = await readEval(page, 'state');
  assert.equal(result.states.levelupAfterEvolution, 'levelup');
  result.recommendationAfterEvolution = await readEval(page, 'levelRecommendationText()');
  const expectedRecommendation = await readEval(page, "(() => { const pick = levelOptions.find(option => option.recommended) || levelOptions[0]; return '选择技能 · 推荐：' + (pick.hint ? pick.hint.name : pick.name); })()");
  assert.equal(result.recommendationAfterEvolution, expectedRecommendation);
  assert.notEqual(result.recommendationAfterEvolution, '选择技能 · 推荐：追光');
  screenshots.push(await screenshot(page, `${label}-05c-recommendation-after-evolve.png`));
  await tapRect(page, await readEval(page, 'levelCardRect(0)'));
  assert.equal(await readEval(page, 'state'), 'playing');

  await readEval(page, 'jumpToStage(3); enemies=[]; enemyBullets=[]; player.hp=50; player.invincible=0; gameTime=30000-1;');
  await page.waitForTimeout(160);
  result.states.offer = await readEval(page, 'state');
  assert.equal(result.states.offer, 'offer');
  screenshots.push(await screenshot(page, `${label}-06-offer.png`));

  const offerRects = await readEval(page, 'offerRects()');
  await tapRect(page, offerRects.claim);
  result.states.afterOffer = await readEval(page, 'state');
  assert.equal(result.states.afterOffer, 'playing');
  assert.equal(await readEval(page, 'stageId'), 4);
  assert.equal(await readEval(page, 'player.hp'), 90);

  await readEval(page, 'jumpToStage(9); player.hp=7; hitsTaken=2; maxCombo=32; score=1280;');
  await page.waitForTimeout(160);
  result.states.boss = await readEval(page, 'stageId');
  assert.equal(result.states.boss, 9);
  screenshots.push(await screenshot(page, `${label}-07-boss.png`));

  await readEval(page, 'finalBoss.hp=finalBoss.maxHp*0.5; finalBoss.speed=0; player.invincible=1e9;');
  await page.waitForTimeout(900);
  result.states.bossPhase = await readEval(page, 'finalBoss.phaseTwo');
  assert.equal(result.states.bossPhase, true);
  assert.equal(await readEval(page, 'finalBoss.warningPattern'), 'ring');
  screenshots.push(await screenshot(page, `${label}-07b-boss-phase2.png`));

  await readEval(page, "finishRun('win','boss')");
  await page.waitForTimeout(140);
  result.states.win = await readEval(page, 'state');
  assert.equal(result.states.win, 'win');
  screenshots.push(await screenshot(page, `${label}-08-result.png`));

  await tapRect(page, (await readEval(page, 'resultRects()')).support);
  result.states.resultShop = await readEval(page, 'state');
  assert.equal(result.states.resultShop, 'shop');
  await tapRect(page, (await readEval(page, 'shopRects()')).back);
  result.states.backToResult = await readEval(page, 'state');
  assert.equal(result.states.backToResult, 'win');

  assert.deepEqual(errors, []);
  const texts = await page.evaluate(() => window.__texts);
  result.keyTexts = texts.filter(text => /弹幕生存|星辉|补给|推荐|绝境|分享|首领|二阶段|追光/.test(text)).slice(-24);
  await context.close();
  return result;
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  globalThis.__SERVER_URL = `http://127.0.0.1:${port}`;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required']
  });
  const screenshots = [];
  const runs = [];
  try {
    runs.push(await runViewport(browser, 390, 844, '390x844', screenshots));
    runs.push(await runViewport(browser, 320, 568, '320x568', screenshots));
    const report = {
      ok: true,
      checkedAt: new Date().toISOString(),
      runs,
      screenshots
    };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  server.close();
  process.exit(1);
});
