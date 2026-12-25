/**
 * 公開總經資料處理邏輯單元測試（純 Node.js assert，零外部套件）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  filterValidObs,
  calcStrictYoYSeries,
  aggregateMonthlyMaxWithLatest,
  validateIndicatorValue,
  computeMaxInLastDays,
  alignAndComputeExcessReturns,
  parseFredCsv,
  extractForwardPePoints
} from './update_market_data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, '..', 'data', 'market-data.json');

// 1. 休市缺值 '.' 過濾與降冪排序
{
  const obs = filterValidObs([
    { date: '2026-12-23', value: '15.8' },
    { date: '2026-12-25', value: '.' },
    { date: '2026-12-24', value: '15.2' },
    { date: 'bad-date', value: '99' }
  ]);
  assert.equal(obs.length, 2);
  assert.equal(obs[0].date, '2026-12-24');
  assert.equal(obs[1].date, '2026-12-23');
}

// 2. 嚴格同月 YoY（缺月不可位移錯算）
{
  const raw = [
    { date: '2025-10-01', value: '100' },
    { date: '2025-11-01', value: '100' },
    { date: '2026-09-01', value: '105' }, // 刻意跳過 2026-10，驗證不會用錯月份
    { date: '2026-11-01', value: '102' }
  ];
  const yoy = calcStrictYoYSeries(raw);
  assert.equal(yoy.length, 1);
  assert.equal(yoy[0].ym, '2026-11');
  assert.equal(yoy[0].value, 2);
}

// 3. 歷史月取最高值、當月保留最新值
{
  const raw = [
    { date: '2026-11-05', value: '20.0' },
    { date: '2026-11-18', value: '35.89' },
    { date: '2026-11-28', value: '24.0' },
    { date: '2026-12-05', value: '22.0' },
    { date: '2026-12-18', value: '15.8' }
  ];
  const hist = aggregateMonthlyMaxWithLatest(raw, 12);
  assert.deepEqual(hist, [
    { date: '2026-11', value: 35.89 },
    { date: '2026-12', value: 15.8 }
  ]);
  assert.equal(computeMaxInLastDays(raw, 90), 35.89);
}

// 4. 防呆護欄攔截異常值（例如先前 257.70x 必須被擋下，負值 T10Y2Y 合法）
{
  const ref = new Date('2026-12-25T00:00:00Z');
  const badPe = validateIndicatorValue('fwdpe', 257.7, 17.41, '2026-12-24', ref);
  assert.equal(badPe.ok, false);
  assert.equal(badPe.status, 'blocked');

  const okSpread = validateIndicatorValue('t10y2y', -0.45, -0.40, '2026-12-24', ref);
  assert.equal(okSpread.ok, true);
  assert.equal(okSpread.status, 'ok');

  const stalePe = validateIndicatorValue('fwdpe', 17.41, 17.5, '2026-12-01', ref);
  assert.equal(stalePe.ok, true);
  assert.equal(stalePe.status, 'stale');
}

// 5. ETF 亂序輸入與共同交易日對齊
{
  const makeDates = (n) => {
    const out = [];
    const d = new Date('2026-01-01T00:00:00Z');
    for (let i = 0; i < n; i++) {
      d.setUTCDate(d.getUTCDate() + 1);
      out.push(d.toISOString().slice(0, 10));
    }
    return out;
  };
  const dates = makeDates(220);
  const spyRows = dates.map((dt, i) => ({ date: dt, close: 100 + i * 0.1 }));
  // 故意顛倒順序
  const etfMap = {
    MTUM: [...dates].reverse().map((dt) => ({ date: dt, close: 100 + (dates.indexOf(dt)) * 0.2 })),
    IVE: [], IWM: [], QUAL: [], USMV: [], SCHD: []
  };
  const aligned = alignAndComputeExcessReturns(spyRows, etfMap);
  assert.ok(aligned);
  assert.equal(aligned.asOfDate, dates[dates.length - 1]);
  const mtum = aligned.etfs.find(e => e.symbol === 'MTUM');
  assert.equal(mtum.status, 'ok');
  assert.ok(mtum.ex3m > 0 && mtum.ex6m > 0);
  assert.equal(aligned.etfs.find(e => e.symbol === 'SCHD').status, 'error');
}

// 6. FRED CSV 解析與 Forward P/E 多格式解析
{
  const csv = 'observation_date,VIXCLS\n2026-12-23,15.80\n2026-12-24,15.10\n2026-12-25,.\n';
  const parsed = parseFredCsv(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].date, '2026-12-24');
  assert.equal(parsed[0].value, '15.10');

  const peTuple = extractForwardPePoints({ series: { forward: [['2026-11-20', 18.2], ['2026-12-21', 17.41]] } });
  assert.equal(peTuple.length, 2);
  assert.equal(peTuple[1].value, 17.41);

  const peLatest = extractForwardPePoints({ 'sp500/forward-pe': { value: 17.41, date: '2026-12-21' } });
  assert.equal(peLatest.length, 1);
  assert.equal(peLatest[0].value, 17.41);

  // 多序列時必須合併較舊歷史與較新 Forward/Daily 序列，重疊日以較新序列為準，且排除 trailing
  const peMulti = extractForwardPePoints({
    history: [
      { date: '2026-01-15', value: 22.10 },
      { date: '2026-08-05', value: 20.12 }
    ],
    trailing: [{ date: '2026-12-25', value: 26.50 }],
    daily_forward: [
      { date: '2026-08-05', value: 19.30 },
      { date: '2026-12-24', value: 17.40 }
    ]
  });
  assert.equal(peMulti.length, 3);
  assert.equal(peMulti[0].date, '2026-01-15');
  assert.equal(peMulti[0].value, 22.1);
  assert.equal(peMulti[1].date, '2026-08-05');
  assert.equal(peMulti[1].value, 19.3);
  assert.equal(peMulti[2].date, '2026-12-24');
  assert.equal(peMulti[2].value, 17.4);
}

// 7. 驗證輸出 JSON 符合 schema 且僅含公開欄位（無任何個人帳務鍵名）
{
  const raw = await fs.readFile(DATA_PATH, 'utf8');
  const json = JSON.parse(raw);
  assert.equal(json.schemaVersion, 1);
  assert.equal(json.publicDataOnly, true);
  for (const forbidden of ['holdings', 'transactions', 'password', 'netWorth', 'snapshots', 'apiKey', 'fredApiKey', 'finnhubApiKey', 'fmpApiKey']) {
    assert.equal(forbidden in json, false, `禁止出現欄位：${forbidden}`);
  }
  for (const k of ['icsa', 'indpro', 'rsafs', 'unrate', 't10y2y', 'stlfsi4', 'vix', 'fwdpe']) {
    assert.ok(json.indicators[k], `缺少指標 ${k}`);
  }
}

console.log('ALL_MARKET_DATA_TESTS_PASSED');
