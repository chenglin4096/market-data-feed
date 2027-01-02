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
  evaluateCyclePhaseR2,
  computeMacroLevel,
  evaluateCyclePhaseV3,
  evaluateCyclePhaseV4,
  alignAndComputeCycleHistory,
  extractQuoteFromYahooChart,
  parseFredCsv,
  extractForwardPePoints,
  computeFedNetLiquiditySeries,
  computeSofrIorbSpread,
  computeWeeklyTrendMeta,
  computeHySpreadTrendMeta,
  evaluateLiquidityRisk,
  evaluateRecessionRegime
} from './update_market_data.mjs';
import {
  evaluateTacticalStrategy,
  parseStatementDogTaiexPe,
  parseTwseBwibbuMedian,
  buildUsMacroFromIndicators,
  scoreToLight
} from './tactical_monitor.mjs';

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
  // 故意顛倒順序，並驗證動量 10/20/80 加權正規化為 100%
  const etfMap = {
    XSMO: [...dates].reverse().map((dt) => ({ date: dt, close: 100 + (dates.indexOf(dt)) * 0.2 })),
    XMMO: [...dates].reverse().map((dt) => ({ date: dt, close: 100 + (dates.indexOf(dt)) * 0.2 })),
    SPMO: [...dates].reverse().map((dt) => ({ date: dt, close: 100 + (dates.indexOf(dt)) * 0.2 })),
    MGV: [], IVE: [], IJR: [], AVUV: [], JQUA: [], QUAL: [], SPHQ: [], SPLV: [], USMV: [], VFLO: [], DUHP: [], VIG: []
  };
  const aligned = alignAndComputeExcessReturns(spyRows, etfMap);
  assert.ok(aligned);
  assert.equal(aligned.asOfDate, dates[dates.length - 1]);
  const mom = aligned.etfs.find(e => e.symbol === 'MOM');
  assert.equal(mom.status, 'ok');
  assert.ok(mom.ex3m > 0 && mom.ex6m > 0);
  assert.equal(aligned.etfs.find(e => e.symbol === 'PROF').status, 'error');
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

// 8. R2 景氣位階判定（防禦三檔平均＋總經濾網）
{
  const defEtfs = [
    { symbol: 'IVE',  ex3m: 0.2, ex6m: 0.2 },
    { symbol: 'IWM',  ex3m: 0.0, ex6m: 0.0 },
    { symbol: 'MTUM', ex3m: -5.0, ex6m: -6.0 },
    { symbol: 'QUAL', ex3m: 2.0, ex6m: 1.5 },
    { symbol: 'USMV', ex3m: 4.0, ex6m: 3.0 },
    { symbol: 'SCHD', ex3m: 6.0, ex6m: 5.0 }
  ];
  const healthy = evaluateCyclePhaseR2(defEtfs, { hy: 3.1, hyDelta: 0.1, indpro: 1.2, t10y2y: 0.25 });
  assert.equal(healthy.phase, 'Slowdown');
  assert.equal(healthy.zh, '放緩期');

  const stressHy = evaluateCyclePhaseR2(defEtfs, { hy: 4.5, hyDelta: 0.1, indpro: 1.2, t10y2y: 0.25 });
  assert.equal(stressHy.phase, 'Contraction');
  assert.equal(stressHy.zh, '緊縮期');

  const stressIp = evaluateCyclePhaseR2(defEtfs, { hy: 3.1, hyDelta: 0.1, indpro: -0.5, t10y2y: 0.25 });
  assert.equal(stressIp.phase, 'Contraction');

  const stressYc = evaluateCyclePhaseR2(defEtfs, { hy: 3.1, hyDelta: 0.1, indpro: 1.2, t10y2y: -0.3 });
  assert.equal(stressYc.phase, 'Contraction');

  // 即使 SCHD 單檔衝高，QUAL+USMV 偏弱時仍不會誤判緊縮期
  const singleSchdSpike = [
    { symbol: 'IVE',  ex3m: 4.0, ex6m: 4.0 },
    { symbol: 'IWM',  ex3m: 4.0, ex6m: 4.0 },
    { symbol: 'MTUM', ex3m: 0.0, ex6m: 0.0 },
    { symbol: 'QUAL', ex3m: -1.0, ex6m: -1.0 },
    { symbol: 'USMV', ex3m: -1.0, ex6m: -1.0 },
    { symbol: 'SCHD', ex3m: 12.0, ex6m: 12.0 }
  ];
  const resSpike = evaluateCyclePhaseR2(singleSchdSpike, { hy: 3.0, hyDelta: 0.0, indpro: 1.0, t10y2y: 0.4 });
  assert.equal(resSpike.phase, 'Recovery');
}

// 9. 3M 滾動 5 點歷史回推（含缺日向前對齊與資料不足安全略過）
{
  const makeDaily = (startIso, totalDays, slopeFn) => {
    const out = [];
    const d = new Date(`${startIso}T00:00:00Z`);
    for (let i = 0; i < totalDays; i++) {
      const dt = d.toISOString().slice(0, 10);
      out.push({ date: dt, close: slopeFn(i) });
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
  };
  const spyRows = makeDaily('2025-01-01', 730, i => 100 + i * 0.1);
  const etfMap = {
    MGV:  makeDaily('2025-01-01', 730, i => 100 + i * 0.1),
    IVE:  makeDaily('2025-01-01', 730, i => 100 + i * 0.1),
    IJR:  makeDaily('2025-01-01', 730, i => 100 + i * 0.1),
    AVUV: makeDaily('2025-01-01', 730, i => 100 + i * 0.1),
    XSMO: makeDaily('2025-01-01', 730, i => 100 + i * 0.2),
    XMMO: makeDaily('2025-01-01', 730, i => 100 + i * 0.2),
    SPMO: makeDaily('2025-01-01', 730, i => 100 + i * 0.2),
    JQUA: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    QUAL: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    SPHQ: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    SPLV: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    USMV: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    VFLO: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    DUHP: makeDaily('2025-01-01', 730, i => 100 + i * 0.05),
    VIG:  makeDaily('2025-01-01', 730, i => 100 + i * 0.05)
  };
  const hist = alignAndComputeCycleHistory(spyRows, etfMap, {
    hyObs: [{ date: '2026-12-20', value: 3.2 }],
    indproYoY: [{ date: '2026-11-01', value: 1.5 }],
    t10y2yObs: [{ date: '2026-12-20', value: 0.2 }]
  }, 4);
  assert.equal(hist.length, 5);
  for (let i = 1; i < hist.length; i++) {
    assert.ok(hist[i].date > hist[i - 1].date, '歷史點日期必須嚴格遞增');
  }
  assert.equal(hist[hist.length - 1].leaderPhase, 'Expansion');

  // 資料不足 18 個月時，不可拋錯，僅回傳可計算之較近點位
  const shortSpy = spyRows.slice(-260);
  const shortMap = Object.fromEntries(Object.entries(etfMap).map(([k, v]) => [k, v.slice(-260)]));
  const shortHist = alignAndComputeCycleHistory(shortSpy, shortMap, {}, 4);
  assert.ok(shortHist.length >= 1 && shortHist.length < 5);
}

// 10. V3 總經領先時鐘（四象限＋0.3×3M + 0.7×6M 平滑因子輔助）
{
  const etfs = [
    { symbol: 'IVE',  ex3m: 0, ex6m: 0 },
    { symbol: 'IWM',  ex3m: 0, ex6m: 0 },
    { symbol: 'MTUM', ex3m: -10, ex6m: 8 }, // 0.3*-10 + 0.7*8 = +2.6（平滑後仍正值）
    { symbol: 'QUAL', ex3m: 2, ex6m: 1 },
    { symbol: 'USMV', ex3m: 2, ex6m: 1 },
    { symbol: 'SCHD', ex3m: 2, ex6m: 1 }
  ];
  const highMacro = { indpro: 1.8, rsafs: 6.2, t10y2y: 0.3, hy: 2.9 };
  const midMacro  = { indpro: 1.2, rsafs: 5.0, t10y2y: 0.2, hy: 3.4 };
  const lowMacro  = { indpro: -1.2, rsafs: 0.5, t10y2y: -0.4, hy: 5.0 };
  const worstMacro= { indpro: -2.0, rsafs: -1.0, t10y2y: -0.6, hy: 5.8 };

  assert.equal(evaluateCyclePhaseV3(etfs, highMacro, midMacro).phase, 'Expansion');
  assert.equal(evaluateCyclePhaseV3(etfs, midMacro, highMacro).phase, 'Slowdown');
  assert.equal(evaluateCyclePhaseV3(etfs, worstMacro, lowMacro).phase, 'Contraction');
  assert.equal(evaluateCyclePhaseV3(etfs, lowMacro, worstMacro).phase, 'Recovery');
  const ex = evaluateCyclePhaseV3(etfs, highMacro, midMacro);
  assert.equal(ex.factorLeader, 'Expansion');
  assert.equal(ex.scores.Expansion, 2.6);
  assert.ok(computeMacroLevel(highMacro) > 0 && computeMacroLevel(lowMacro) < 0);
}

// 11. 公開參考報價解析與隱私邊界（不得含 shares/avgCost 等欄位）
{
  const fakeChart = {
    chart: {
      result: [{
        meta: { regularMarketPrice: 105 },
        timestamp: [1766534400, 1766620800], // 2025-12-24, 2025-12-25
        indicators: { quote: [{ close: [100, 105] }] }
      }]
    }
  };
  const q = extractQuoteFromYahooChart(fakeChart, { symbol: 'VOO', name: '標普500指數', market: 'US', currency: 'USD' });
  assert.equal(q.price, 105);
  assert.equal(q.prevClose, 100);
  assert.equal(q.change, 5);
  assert.equal(q.changePct, 5);
  for (const bad of ['shares', 'avgCost', 'costTwd', 'mktTwd', 'pnlTwd']) {
    assert.equal(bad in q, false, `公開報價禁止出現欄位：${bad}`);
  }

  // 台美時差驗證：UTC 2027-01-01 01:00 = 美東 2026-12-31 20:00 / 台灣 2027-01-01 09:00
  const crossYearTs = Math.floor(Date.parse('2027-01-01T01:00:00Z') / 1000);
  const prevUsTs = Math.floor(Date.parse('2026-12-30T21:00:00Z') / 1000);
  const usChart = {
    chart: {
      result: [{
        meta: { regularMarketPrice: 102, regularMarketTime: crossYearTs, exchangeTimezoneName: 'America/New_York' },
        timestamp: [prevUsTs, crossYearTs],
        indicators: { quote: [{ close: [100, 102] }] }
      }]
    }
  };
  const twChart = {
    chart: {
      result: [{
        meta: { regularMarketPrice: 52, regularMarketTime: crossYearTs, exchangeTimezoneName: 'Asia/Taipei' },
        timestamp: [Math.floor(Date.parse('2026-12-31T05:30:00Z') / 1000), crossYearTs],
        indicators: { quote: [{ close: [50, 52] }] }
      }]
    }
  };
  assert.equal(extractQuoteFromYahooChart(usChart, { symbol: 'VOO', name: 'VOO', market: 'US', currency: 'USD' }).date, '2026-12-31');
  assert.equal(extractQuoteFromYahooChart(twChart, { symbol: '00631L', name: '00631L', market: 'TW', currency: 'TWD' }).date, '2027-01-01');
}

// 12. V4 平滑複合因子主軸（0.3×3M + 0.7×6M）＋ 總經濾網 ＋ 保留總經時鐘輔助
{
  const highMacro = { indpro: 1.8, rsafs: 6.2, t10y2y: 0.3, hy: 2.9, hyDelta: 0.0 };
  const midMacro  = { indpro: 1.2, rsafs: 5.0, t10y2y: 0.2, hy: 3.4, hyDelta: 0.1 };
  const stressMacro = { indpro: -0.5, rsafs: 1.5, t10y2y: -0.2, hy: 4.6, hyDelta: 0.6 };

  // Recovery：VALUE + SIZE 平滑勝出（即使總經動能負值使總經時鐘為 Slowdown，主軸仍判定 Recovery）
  const recEtfs = [
    { symbol: 'VALUE', ex3m: 5.0, ex6m: 8.0 },
    { symbol: 'SIZE',  ex3m: 4.0, ex6m: 6.0 },
    { symbol: 'MOM',   ex3m: -3.0, ex6m: 2.0 },
    { symbol: 'QUAL',  ex3m: 1.0, ex6m: 1.0 },
    { symbol: 'USMV',  ex3m: 0.5, ex6m: 0.5 },
    { symbol: 'PROF',  ex3m: 0.0, ex6m: 0.0 }
  ];
  const rRec = evaluateCyclePhaseV4(recEtfs, midMacro, highMacro);
  assert.equal(rRec.phase, 'Recovery');
  assert.equal(rRec.zh, '復甦期');
  assert.equal(rRec.macroPhase, 'Slowdown');
  assert.equal(rRec.primarySource, 'smooth-composite-factor');

  // Expansion：MOM 0.3*(-10) + 0.7*(8) = +2.6（平滑後仍勝過防禦）
  const expEtfs = [
    { symbol: 'VALUE', ex3m: 0.0, ex6m: 0.0 },
    { symbol: 'SIZE',  ex3m: 0.0, ex6m: 0.0 },
    { symbol: 'MOM',   ex3m: -10.0, ex6m: 8.0 },
    { symbol: 'QUAL',  ex3m: 1.0, ex6m: 1.0 },
    { symbol: 'USMV',  ex3m: 1.0, ex6m: 1.0 },
    { symbol: 'PROF',  ex3m: 1.0, ex6m: 1.0 }
  ];
  const rExp = evaluateCyclePhaseV4(expEtfs, highMacro, midMacro);
  assert.equal(rExp.phase, 'Expansion');
  assert.equal(rExp.factorLeaderScore, 2.6);

  // Slowdown vs Contraction：防禦複合因子領先，總經健康時為 Slowdown、總經壓力觸發為 Contraction
  const defEtfs = [
    { symbol: 'VALUE', ex3m: -2.0, ex6m: -1.0 },
    { symbol: 'SIZE',  ex3m: -3.0, ex6m: -2.0 },
    { symbol: 'MOM',   ex3m: -8.0, ex6m: -6.0 },
    { symbol: 'QUAL',  ex3m: 4.0, ex6m: 5.0 },
    { symbol: 'USMV',  ex3m: 6.0, ex6m: 7.0 },
    { symbol: 'PROF',  ex3m: 5.0, ex6m: 6.0 }
  ];
  const rSlow = evaluateCyclePhaseV4(defEtfs, midMacro, highMacro);
  assert.equal(rSlow.phase, 'Slowdown');
  assert.equal(rSlow.zh, '放緩期');

  const rCon = evaluateCyclePhaseV4(defEtfs, stressMacro, midMacro);
  assert.equal(rCon.phase, 'Contraction');
  assert.equal(rCon.zh, '緊縮期');
}

// 13. 技術指標加碼策略（S&P500 四條件 + 冷卻45日）、財報狗大盤本益比解析、禁填假值驗證
{
  const makeDate = (idx) => {
    const d = new Date('2026-01-01T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + idx);
    return d.toISOString().slice(0, 10);
  };
  const gspc = [];
  const vix = [];
  for (let i = 0; i < 160; i++) {
    let close = 5000 + i * 2;
    let vixC = 16;
    // 製造第 60~80 日回檔 > 10%、RSI 超賣、VIX 飆升 35 後降溫反彈
    if (i >= 60 && i <= 74) {
      close = 5120 - (i - 59) * 42; // 跌至 ~4490 (-12.3%)，RSI 跌破 30
      vixC = i <= 70 ? 34 : 26;      // VIX >= 30 後回落超過 15%
    } else if (i >= 75 && i <= 90) {
      close = 4490 + (i - 74) * 55; // 快速站回 20MA 且 RSI >= 38
      vixC = 22;
    }
    const dt = makeDate(i);
    gspc.push({ date: dt, open: close - 5, high: close + 15, low: close - 15, close });
    vix.push({ date: dt, open: vixC, high: vixC + 1, low: vixC - 1, close: vixC });
  }
  const tac = evaluateTacticalStrategy(gspc, vix);
  assert.equal(tac.candles120.length, 120);
  assert.ok(tac.checks.usedCapitalPct >= 25, '應觸發第 1 波加碼');
  assert.ok(tac.recentPerf.length >= 1, '應產生加碼績效追蹤');

  // 財報狗加權大盤 PE 解析與 YYYYMMDD 更新日期
  const sdHtml = `<script>var taiexData = { pe: [[0,18.17],[1,18.55]], date: [[0,"26/12/23"],[1,"26/12/24"]] };</script>`;
  const parsedSd = parseStatementDogTaiexPe(sdHtml);
  assert.deepEqual(parsedSd, { value: 18.55, updateDate: '20261224', source: '財報狗(加權大盤PE)' });

  // TWSE BWIBBU_d 備援中位數
  const twRows = Array.from({ length: 60 }, (_, idx) => [`10${idx}`, '測試', '100', '3.0', 114, String(10 + idx * 0.2), '1.5', '115/3']);
  const parsedTw = parseTwseBwibbuMedian({ date: '20261224', data: twRows });
  assert.equal(parsedTw.updateDate, '20261224');
  assert.equal(parsedTw.source, 'TWSE上市中位數');

  // 缺資料時嚴格回傳 null，不得自填假數字
  const incompleteMacro = buildUsMacroFromIndicators({ indpro: { value: 1.5, date: '2026-11-01', history: [] } });
  assert.equal(incompleteMacro.score, null);
  assert.equal(scoreToLight(40).name, '紅燈');
}

// 14. 獨立資金流動性寬鬆度評分（單位換算防呆、向前對齊、寬鬆導向 0=緊縮 / 100=寬鬆、缺值排除）
{
  const makeWeekly = (startIso, n, fn) => {
    const out = [];
    const d = new Date(`${startIso}T00:00:00Z`);
    for (let i = 0; i < n; i++) {
      out.push({ date: d.toISOString().slice(0, 10), value: String(fn(i)) });
      d.setUTCDate(d.getUTCDate() + 7);
    }
    return out;
  };
  // WALCL 百萬美元、WTREGEN 百萬美元、RRPONTSYD 十億美元（必須 ×1000）
  const walcl = makeWeekly('2026-09-02', 16, i => 6700000 + i * 10000);
  const tga   = makeWeekly('2026-09-02', 16, () => 900000);
  const rrp   = [{ date: '2026-09-01', value: '50' }, { date: '2026-12-16', value: '1.5' }]; // 50B -> 50000M
  const netLiq = computeFedNetLiquiditySeries(walcl, tga, rrp);
  // 最後一點：6,850,000 - 900,000 - 1,500 = 5,948,500M = 5.949T
  assert.equal(netLiq.valueT, 5.949);
  assert.ok(netLiq.chg4wPct > 0 && netLiq.chg13wPct > 0);

  const sofr = [
    { date: '2026-12-22', value: '4.17' },
    { date: '2026-12-23', value: '4.19' },
    { date: '2026-12-24', value: '4.22' },
    { date: '2026-12-28', value: '4.22' },
    { date: '2026-12-29', value: '4.25' }
  ];
  const iorb = [{ date: '2026-12-01', value: '4.15' }];
  const sp = computeSofrIorbSpread(sofr, iorb);
  assert.equal(sp.valueBps, 10);
  assert.equal(sp.median5dBps, 7);
  assert.equal(sp.isQuarterEnd, true);

  const ref = new Date('2026-12-30T00:00:00Z');
  // 寬鬆情境 → 高分
  const easyRes = evaluateLiquidityRisk({
    netLiq: { valueT: 6.2, chg4wPct: 3.0, chg13wPct: 4.0, date: '2026-12-23' },
    sofrIorb: { valueBps: -4, median5dBps: -3, date: '2026-12-29' },
    stlfsi4: { value: -0.8, date: '2026-12-18', status: 'ok' },
    hySpread: { value: 2.8, prev: 2.9, date: '2026-12-28', status: 'ok' },
    refDate: ref
  });
  assert.ok(easyRes.score >= 85, `寬鬆情境應為高分，實得 ${easyRes.score}`);
  assert.equal(easyRes.direction, 'easing-high');

  // 緊縮情境 → 低分
  const tightRes = evaluateLiquidityRisk({
    netLiq: { valueT: 5.5, chg4wPct: -3.5, chg13wPct: -4.5, date: '2026-12-23' },
    sofrIorb: { valueBps: 14, median5dBps: 12, date: '2026-12-29' },
    stlfsi4: { value: 1.8, date: '2026-12-18', status: 'ok' },
    hySpread: { value: 6.2, prev: 5.3, date: '2026-12-28', status: 'ok' },
    refDate: ref
  });
  assert.ok(tightRes.score <= 20, `緊縮情境應為低分，實得 ${tightRes.score}`);

  // 異常值與缺值必須排除，不可產生 NaN
  const partialRes = evaluateLiquidityRisk({
    netLiq: { valueT: 99.9, chg4wPct: 0, chg13wPct: 0, date: '2026-12-23' }, // 超出上限應被攔截
    sofrIorb: null,
    stlfsi4: { value: -0.24, date: '2026-12-18', status: 'ok' },
    hySpread: null,
    refDate: ref
  });
  assert.equal(partialRes.validCount, 1);
  assert.equal(partialRes.score, 75);
  assert.equal(partialRes.components[0].status, 'blocked');
  assert.equal(partialRes.stlfsi4.chg4w, null);
  assert.deepEqual(partialRes.stlfsi4.history, []);

  // STLFSI4 週更 4W 變化與 HY 60 日區間（不可誤用月最高值）
  const stWeeklyRaw = makeWeekly('2026-11-06', 7, i => -0.5 + i * 0.1);
  const stMeta = computeWeeklyTrendMeta(stWeeklyRaw, 4, 26);
  assert.equal(stMeta.value, 0.1);
  assert.equal(stMeta.chg4w, 0.4); // 0.1 - (-0.3)
  assert.equal(stMeta.history.length, 7);

  const hyRaw = [
    { date: '2026-12-21', value: '3.70' },
    { date: '2026-12-22', value: '3.55' },
    { date: '2026-12-23', value: '3.62' },
    { date: '2026-12-28', value: '3.54' }
  ];
  const hyMeta = computeHySpreadTrendMeta(hyRaw, 60);
  assert.equal(hyMeta.min60d, 3.54);
  assert.equal(hyMeta.max60d, 3.7);
  assert.equal(hyMeta.history.length, 4);

  const richRes = evaluateLiquidityRisk({
    netLiq: { valueT: 5.856, chg4wPct: 0.46, chg13wPct: 1.49, date: '2026-12-23', walclT: 6.72, tgaT: 0.85, rrpB: 14.0 },
    sofrIorb: { valueBps: 6.0, median5dBps: 6.0, date: '2026-12-29', isQuarterEnd: true },
    stlfsi4: { ...stMeta, status: 'ok' },
    hySpread: { value: 3.54, prev: 3.70, date: '2026-12-28', status: 'ok', ...hyMeta },
    refDate: ref
  });
  assert.equal(richRes.stlfsi4.chg4w, 0.4);
  assert.equal(richRes.stlfsi4.history.length, 7);
  assert.equal(richRes.hySpread.delta20dBps, -16);
  assert.equal(richRes.hySpread.min60d, 3.54);
  assert.equal(richRes.hySpread.max60d, 3.7);
}

// 11. 正交四維衰退階段狀態機（Model E）單元測試
{
  // (a) 常態擴張（類似 2026-10）：低衰退風險 State=0
  const normal = evaluateRecessionRegime({
    sahm: 0.0, t10y3m: 0.78, invMonths18: 0, icsaNormYoy: -8, indpro3mAnn: 2.5, permitYoy: 4,
    baa10y: 1.53, baaDelta3m: -0.05, baaPct: 12, nfci: -0.45, sofrIorbBps: 1.0,
    spyClose: 610, spySma200: 560, belowSma200: false, factorLeader: 'Expansion'
  });
  assert.equal(normal.state, 0);
  assert.ok(normal.score < 20, `常態擴張風險分應 < 20，實得 ${normal.score}`);
  assert.equal(normal.dimensions.d2Credit.sofrPlumbingAlert, false);

  // (b) 2022–24 類倒掛軟著陸（倒掛 > 3 個月但 Sahm 低、信用平穩、SPY 在均線上）→ 應停留在 Watch(1)，不可誤跳 Contraction(3)
  const softLand = evaluateRecessionRegime({
    sahm: 0.05, t10y3m: -1.1, invMonths18: 12, icsaNormYoy: 2, indpro3mAnn: 0.5, permitYoy: -3,
    baa10y: 1.75, baaDelta3m: -0.1, baaPct: 25, nfci: -0.35, sofrIorbBps: 0.5,
    spyClose: 500, spySma200: 460, belowSma200: false, factorLeader: 'Defensive'
  });
  assert.ok(softLand.state <= 1, `倒掛但信用/Sahm 平穩不應誤報 Warning/Contraction，實得 state=${softLand.state}`);

  // (c) 2000 科技泡沫修正：即使 VALUE 領先（非 Defensive），只要 SPY < 200MA 閘門仍需拉高 D4 風險
  const dotCom = evaluateRecessionRegime({
    sahm: 0.45, t10y3m: 0.4, invMonths18: 8, icsaNormYoy: 22, indpro3mAnn: -3.5, permitYoy: -8,
    baa10y: 2.8, baaDelta3m: 0.45, baaPct: 82, nfci: 0.35, sofrIorbBps: 12,
    spyClose: 110, spySma200: 132, belowSma200: true, factorLeader: 'Recovery'
  });
  assert.equal(dotCom.dimensions.d4Factor.score, 70);
  assert.equal(dotCom.dimensions.d2Credit.sofrPlumbingAlert, true);
  assert.ok(dotCom.rawState >= 2, `科技泡沫主跌段 rawState 應 >= 2，實得 ${dotCom.rawState}`);

  // (d) 2008 型衰退緊縮確認（Sahm >= 0.5 + 信用惡化 + 破 200MA）→ 立即進入 Contraction(3)
  const gfc = evaluateRecessionRegime({
    sahm: 0.72, t10y3m: 1.4, invMonths18: 6, icsaNormYoy: 38, indpro3mAnn: -7, permitYoy: -28,
    baa10y: 3.9, baaDelta3m: 1.1, baaPct: 98, nfci: 1.2, sofrIorbBps: 15,
    spyClose: 90, spySma200: 130, belowSma200: true, factorLeader: 'Defensive'
  });
  assert.equal(gfc.state, 3);
  assert.ok(gfc.score >= 80, `2008 緊縮風險分應 >= 80，實得 ${gfc.score}`);

  // (e) 同月重複執行不可累加 warnStreak（修正「連 2 天」誤當「連 2 月」問題）
  const warnInput = {
    sahm: 0.30, t10y3m: 0.3, invMonths18: 6, icsaNormYoy: 12, indpro3mAnn: -1.0, permitYoy: -5,
    baa10y: 2.35, baaDelta3m: 0.25, baaPct: 62, nfci: 0.02, sofrIorbBps: 2,
    spyClose: 450, spySma200: 480, belowSma200: true, belowSma200Raw: true, spyGapPct: -6.25, spyBelow200Days: 5,
    factorLeader: 'Defensive'
  };
  const m1Run1 = evaluateRecessionRegime({ ...warnInput, currentMonth: '2027-01', prevRegime: null });
  assert.equal(m1Run1.rawState, 2);
  assert.equal(m1Run1.warnStreak, 1);
  assert.equal(m1Run1.state, 1, '首月出現 Warning 應先停在 Watch(1) 等待次月確認');
  assert.equal(m1Run1.streakMonth, '2027-01');

  const m1Run2 = evaluateRecessionRegime({ ...warnInput, currentMonth: '2027-01', prevRegime: m1Run1 });
  assert.equal(m1Run2.warnStreak, 1, '同月內重跑不可再次累加 warnStreak');
  assert.equal(m1Run2.state, 1, '同月內重跑不可提早升級為 Warning(2)');

  const m2Run1 = evaluateRecessionRegime({ ...warnInput, currentMonth: '2027-02', prevRegime: m1Run2 });
  assert.equal(m2Run1.warnStreak, 2, '跨入次月應累加 warnStreak 至 2');
  assert.equal(m2Run1.state, 2, '連續 2 個月出現 Warning 應正式升級為 Warning(2)');
  assert.equal(m2Run1.streakMonth, '2027-02');

  // (f) D4 緩衝帶元資料紀錄（-1.48% 在 ±2% 緩衝內，belowSma200=false 但 belowSma200Raw=true）
  const buffered = evaluateRecessionRegime({
    sahm: -0.03, t10y3m: 0.75, invMonths18: 1, icsaNormYoy: -14.56, indpro3mAnn: 0.21, permitYoy: -14.14,
    baa10y: 1.59, baaDelta3m: 0.13, baaPct: 30.3, nfci: -0.458, sofrIorbBps: 6,
    spyClose: 723.41, spySma200: 734.29, belowSma200: false, belowSma200Raw: true, spyGapPct: -1.48, spyBelow200Days: 0,
    factorLeader: 'Defensive', currentMonth: '2027-01'
  });
  assert.equal(buffered.dimensions.d4Factor.score, 40);
  assert.equal(buffered.dimensions.d4Factor.belowSma200, false);
  assert.equal(buffered.dimensions.d4Factor.belowSma200Raw, true);
  assert.equal(buffered.dimensions.d4Factor.spyGapPct, -1.48);
}

console.log('ALL_MARKET_DATA_TESTS_PASSED');
