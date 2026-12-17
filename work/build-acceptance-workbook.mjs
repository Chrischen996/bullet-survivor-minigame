import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const artifactToolUrl = process.env.ARTIFACT_TOOL_URL ||
  'file:///C:/Users/Cccch/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@oai/artifact-tool/dist/artifact_tool.mjs';
const { FileBlob, SpreadsheetFile } = await import(artifactToolUrl);

const sourcePath = process.env.ACCEPTANCE_SOURCE_XLSX || '如何创造一个成功的产品.xlsx';
const outputPath = 'docs/如何创造一个成功的产品_弹幕生存复验.xlsx';
const previewDir = 'docs/evidence/workbook-preview';

const input = await FileBlob.load(sourcePath);
const workbook = await SpreadsheetFile.importXlsx(input);

const zn = workbook.worksheets.getItem('榜样准入');
const daily = workbook.worksheets.getItem('每日验收汇总');

zn.getRange('B7:H7').values = [[
  '向僵尸开炮',
  '微信小游戏 / 中国区',
  '微信小游戏畅销榜Top100（小游快爆/腾讯新闻，综合畅销日榜）',
  1,
  '2026-09-18（2026-09-19发布）',
  'https://news.qq.com/rain/a/20260919A06X6G00\n截图: docs/evidence/screenshots/benchmark-qqnews-20260918.png'
]];
zn.getRange('H7').values = [['已核验']];
zn.getRange('A7:I7').format.rowHeight = 86;

daily.getRange('A5:D5').values = [[
  '2026-12-17',
  '弹幕生存',
  'v2.1-120s',
  'Codex 初验'
]];
daily.getRange('E5').formulas = [['=榜样准入!I9']];
daily.getRange('F5:I5').values = [[85, 0.151, 0.65, 85]];
daily.getRange('J5').values = [['待真机']];
daily.getRange('L5:O5').values = [[
  '真机、支付参数、真人复测',
  '产品经理/研发',
  '2026-12-18',
  'docs/验收证据与复验报告.md'
]];
daily.getRange('A5:O5').format.rowHeight = 72;

workbook.recalculate();

const baseline = await workbook.inspect({
  kind: 'table',
  range: '榜样准入!A4:I9',
  include: 'values,formulas',
  tableMaxRows: 6,
  tableMaxCols: 9,
  maxChars: 4000
});
console.log('--- 榜样准入 baseline ---');
console.log(baseline.ndjson);

const dailyCheck = await workbook.inspect({
  kind: 'table',
  range: '每日验收汇总!A4:O5',
  include: 'values,formulas',
  tableMaxRows: 2,
  tableMaxCols: 15,
  maxChars: 5000
});
console.log('--- 每日验收汇总 baseline ---');
console.log(dailyCheck.ndjson);

const passValues = zn.getRange('I7').values[0][0];
const passOverall = zn.getRange('I9').values[0][0];
if (passValues !== '通过' || passOverall !== '通过') {
  throw new Error(`榜样准入未通过: I7=${passValues}, I9=${passOverall}`);
}

const summaryCell = daily.getRange('E5').values[0][0];
const launchCell = daily.getRange('K5').values[0][0];
console.log('computed:', { summaryCell, launchCell });

// Boundary check: changing 已核验 to 待核验 must invalidate the row, then restore.
zn.getRange('H7').values = [['待核验']];
workbook.recalculate();
const invalidRow = zn.getRange('I7').values[0][0];
const invalidOverall = zn.getRange('I9').values[0][0];
if (invalidRow !== '不通过' || invalidOverall !== '待补证') {
  throw new Error(`负向校验失败: I7=${invalidRow}, I9=${invalidOverall}`);
}
zn.getRange('H7').values = [['已核验']];
workbook.recalculate();
if (zn.getRange('I7').values[0][0] !== '通过' || zn.getRange('I9').values[0][0] !== '通过') {
  throw new Error('恢复已核验后未重新通过');
}

const errors = await workbook.inspect({
  kind: 'match',
  searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!',
  options: { useRegex: true, maxResults: 100 },
  maxChars: 3000
});
console.log('--- formula error scan ---');
console.log(errors.ndjson);

await fs.mkdir(previewDir, { recursive: true });
for (const [sheetName, fileName] of [
  ['榜样准入', 'after-zhunru.png'],
  ['每日验收汇总', 'after-daily.png']
]) {
  const png = await workbook.render({ sheetName, scale: 1, format: 'png' });
  await fs.writeFile(`${previewDir}/${fileName}`, new Uint8Array(await png.arrayBuffer()));
}

const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(outputPath);
execFileSync('python', ['work/set-xlsx-calc.py', outputPath], { stdio: 'inherit' });
await fs.rm(`${outputPath}.inspect.ndjson`, { force: true });
console.log('saved:', outputPath);
