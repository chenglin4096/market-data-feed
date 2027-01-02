/**
 * 公開總經指標與美股因子 ETF 自動抓取腳本（零外部相依，純 Node.js 20+）
 * 嚴格原則：僅處理公開總經數據與公開 ETF 歷史收盤價，絕不包含任何個人帳務或隱私資訊。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTacticalMonitor } from './tactical_monitor.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '..', 'data', 'market-data.json');

export const GUARDRAILS = {
  icsa:    { min: 100000, max: 1500000, maxJumpPct: 40,  maxStaleDays: 21, unit: '人', freq: 'weekly',  provider: 'FRED:ICSA',         label: '初領失業金 (ICSA)' },
  indpro:  { min: -25,    max: 25,      maxJumpAbs: 5,   maxStaleDays: 75, unit: '%',  freq: 'monthly', provider: 'FRED:INDPRO',       label: '工業生產年增率 (INDPRO)' },
  rsafs:   { min: -25,    max: 35,      maxJumpAbs: 6,   maxStaleDays: 75, unit: '%',  freq: 'monthly', provider: 'FRED:RSAFS',        label: '零售銷售年增率 (RSAFS)' },
  unrate:  { min: 2.0,    max: 18.0,    maxJumpAbs: 1.5, maxStaleDays: 75, unit: '%',  freq: 'monthly', provider: 'FRED:UNRATE',       label: '美國失業率 (UNRATE)' },
  t10y2y:  { min: -3.0,   max: 4.0,     maxJumpAbs: 0.8, maxStaleDays: 10, unit: '%',  freq: 'daily',   provider: 'FRED:T10Y2Y',       label: '10Y-2Y 殖利率利差 (T10Y2Y)' },
  stlfsi4: { min: -2.5,   max: 8.0,     maxJumpAbs: 1.5, maxStaleDays: 21, unit: 'σ',  freq: 'weekly',  provider: 'FRED:STLFSI4',      label: '短期金融壓力指數 (STLFSI4)' },
  vix:     { min: 8,      max: 95,      maxJumpAbs: 20,  maxStaleDays: 10, unit: '',   freq: 'daily',   provider: 'FRED:VIXCLS',       label: 'VIX 恐慌指數 (VIXCLS)' },
  fwdpe:   { min: 8.0,    max: 40.0,    maxJumpAbs: 4.0, maxStaleDays: 21, unit: 'x',  freq: 'daily',   provider: 'historyofmarket',   label: 'S&P 500 前瞻本益比 (SPY)' },
  hySpread:{ min: 1.5,    max: 22.0,    maxJumpAbs: 1.5, maxStaleDays: 10, unit: '%',  freq: 'daily',   provider: 'FRED:BAMLH0A0HYM2', label: '高收益債信用利差 (BAMLH0A0HYM2)' },
  walcl:       { min: 2000000, max: 15000000, maxJumpPct: 15, maxStaleDays: 21, unit: '百萬美元', freq: 'weekly', provider: 'FRED:WALCL',     label: 'Fed 總資產 (WALCL)' },
  wtregen:     { min: 10000,   max: 3000000,  maxJumpPct: 80, maxStaleDays: 21, unit: '百萬美元', freq: 'weekly', provider: 'FRED:WTREGEN',   label: '財政部一般帳戶 (WTREGEN)' },
  rrpontsyd:   { min: 0,       max: 3500,     maxJumpAbs: 500, maxStaleDays: 10, unit: '十億美元', freq: 'daily', provider: 'FRED:RRPONTSYD', label: '隔夜逆回購 (RRPONTSYD)' },
  sofr:        { min: 0,       max: 12,       maxJumpAbs: 1.5, maxStaleDays: 10, unit: '%',        freq: 'daily', provider: 'FRED:SOFR',      label: '隔夜融資利率 (SOFR)' },
  iorb:        { min: 0,       max: 12,       maxJumpAbs: 1.5, maxStaleDays: 10, unit: '%',        freq: 'daily', provider: 'FRED:IORB',      label: '準備金餘額利率 (IORB)' },
  netLiquidity:{ min: 2.0,     max: 12.0,     maxJumpPct: 15, maxStaleDays: 21, unit: '兆美元',   freq: 'weekly', provider: 'FRED:WALCL-TGA-RRP', label: 'Fed 淨流動性' },
  sofrIorb:    { min: -50,     max: 100,      maxJumpAbs: 50, maxStaleDays: 10, unit: 'bps',      freq: 'daily', provider: 'FRED:SOFR-IORB', label: 'SOFR - IORB 利差' },
  sahm:        { min: -2.0,    max: 12.0,     maxJumpAbs: 2.0, maxStaleDays: 75, unit: 'pp',      freq: 'monthly', provider: 'FRED:SAHMREALTIME', label: '薩姆規則 (Sahm Rule)' },
  t10y3m:      { min: -4.0,    max: 5.0,      maxJumpAbs: 1.0, maxStaleDays: 10, unit: '%',       freq: 'daily',   provider: 'FRED:T10Y3M',       label: '10Y-3M 殖利率利差 (T10Y3M)' },
  nfci:        { min: -2.0,    max: 5.0,      maxJumpAbs: 1.5, maxStaleDays: 21, unit: 'σ',       freq: 'weekly',  provider: 'FRED:NFCI',         label: '芝加哥聯準金融狀況指數 (NFCI)' },
  permit:      { min: -70,     max: 120,      maxJumpAbs: 25,  maxStaleDays: 75, unit: '%',       freq: 'monthly', provider: 'FRED:PERMIT',       label: '建築許可年增率 (PERMIT)' },
  baa10y:      { min: 0.5,     max: 10.0,     maxJumpAbs: 1.5, maxStaleDays: 10, unit: '%',       freq: 'daily',   provider: 'FRED:BAA10Y',       label: '穆迪 Baa 公司債利差 (BAA10Y)' }
};

export const FACTOR_ETFS = [
  {
    symbol: 'VALUE', factor: 'Value', zh: '價值因子', phase: 'Recovery',
    composition: '30% MGV + 70% IVE',
    components: [{ symbol: 'MGV', weight: 30 }, { symbol: 'IVE', weight: 70 }]
  },
  {
    symbol: 'SIZE', factor: 'Size', zh: '規模因子', phase: 'Recovery',
    composition: '30% IJR + 70% AVUV',
    components: [{ symbol: 'IJR', weight: 30 }, { symbol: 'AVUV', weight: 70 }]
  },
  {
    symbol: 'MOM', factor: 'Momentum', zh: '動量因子', phase: 'Expansion',
    composition: '10% XSMO + 20% XMMO + 70% SPMO',
    components: [{ symbol: 'XSMO', weight: 10 }, { symbol: 'XMMO', weight: 20 }, { symbol: 'SPMO', weight: 70 }]
  },
  {
    symbol: 'QUAL', factor: 'Quality', zh: '品質因子', phase: 'Slowdown',
    composition: '20% JQUA + 40% QUAL + 40% SPHQ',
    components: [{ symbol: 'JQUA', weight: 20 }, { symbol: 'QUAL', weight: 40 }, { symbol: 'SPHQ', weight: 40 }]
  },
  {
    symbol: 'USMV', factor: 'Low Vol.', zh: '低波動因子', phase: 'Slowdown',
    composition: '30% SPLV + 70% USMV',
    components: [{ symbol: 'SPLV', weight: 30 }, { symbol: 'USMV', weight: 70 }]
  },
  {
    symbol: 'PROF', factor: 'Profitability', zh: '獲利因子', phase: 'Contraction',
    composition: '40% VFLO + 40% DUHP + 20% VIG',
    components: [{ symbol: 'VFLO', weight: 40 }, { symbol: 'DUHP', weight: 40 }, { symbol: 'VIG', weight: 20 }]
  }
];

export const FACTOR_COMPONENT_SYMBOLS = Array.from(
  new Set(FACTOR_ETFS.flatMap(f => f.components.map(c => c.symbol)))
);

// 公開參考報價觀察清單（僅含公開代號與名稱，絕不含股數、成本、市值、現金或負債）
export const PUBLIC_WATCHLIST = [
  { symbol: 'AVGV',   yahooSymbol: 'AVGV',       name: '全球價值股ETF',     market: 'US', currency: 'USD' },
  { symbol: 'AVIV',   yahooSymbol: 'AVIV',       name: '國際大型價值股ETF', market: 'US', currency: 'USD' },
  { symbol: 'GDE',    yahooSymbol: 'GDE',        name: '黃金＋美股槓桿ETF', market: 'US', currency: 'USD' },
  { symbol: 'GPIQ',   yahooSymbol: 'GPIQ',       name: '那斯達克100收益ETF', market: 'US', currency: 'USD' },
  { symbol: 'MGV',    yahooSymbol: 'MGV',        name: '超大型價值股ETF',   market: 'US', currency: 'USD' },
  { symbol: 'SMH',    yahooSymbol: 'SMH',        name: '半導體ETF',         market: 'US', currency: 'USD' },
  { symbol: 'SPMO',   yahooSymbol: 'SPMO',       name: '標普500動能ETF',    market: 'US', currency: 'USD' },
  { symbol: 'USD',    yahooSymbol: 'USD',        name: '半導體2倍槓桿ETF',  market: 'US', currency: 'USD' },
  { symbol: 'USMV',   yahooSymbol: 'USMV',       name: '美國最低波動ETF',   market: 'US', currency: 'USD' },
  { symbol: 'VGT',    yahooSymbol: 'VGT',        name: '資訊科技ETF',       market: 'US', currency: 'USD' },
  { symbol: 'VIG',    yahooSymbol: 'VIG',        name: '股息增值ETF',       market: 'US', currency: 'USD' },
  { symbol: 'VOO',    yahooSymbol: 'VOO',        name: '標普500指數',       market: 'US', currency: 'USD' },
  { symbol: 'XMMO',   yahooSymbol: 'XMMO',       name: '標普中型動能ETF',   market: 'US', currency: 'USD' },
  { symbol: '00631L', yahooSymbol: '00631L.TW',  name: '元大台灣50正2',     market: 'TW', currency: 'TWD' },
  { symbol: '00675L', yahooSymbol: '00675L.TW',  name: '富邦臺灣加權正2',   market: 'TW', currency: 'TWD' },
  { symbol: '00865B', yahooSymbol: '00865B.TW',  name: '國泰US短期公債',    market: 'TW', currency: 'TWD' }
];

export function filterValidObs(rawObs) {
  if (!Array.isArray(rawObs)) return [];
  return rawObs
    .map(o => ({ date: String(o?.date || '').slice(0, 10), rawValue: o?.value }))
    .filter(o => /^\d{4}-\d{2}-\d{2}$/.test(o.date) && o.rawValue !== '.' && Number.isFinite(Number.parseFloat(o.rawValue)))
    .map(o => ({ date: o.date, value: Number.parseFloat(o.rawValue) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function calcStrictYoYSeries(rawObs) {
  const validDesc = filterValidObs(rawObs);
  const byYm = new Map();
  for (const o of validDesc) {
    const ym = o.date.slice(0, 7);
    if (!byYm.has(ym)) byYm.set(ym, o);
  }
  const monthsAsc = Array.from(byYm.keys()).sort((a, b) => a.localeCompare(b));
  const yoyAsc = [];
  for (const ym of monthsAsc) {
    const prevYm = `${Number.parseInt(ym.slice(0, 4), 10) - 1}-${ym.slice(5, 7)}`;
    const cur = byYm.get(ym);
    const prev = byYm.get(prevYm);
    if (cur && prev && prev.value > 0) {
      yoyAsc.push({
        date: cur.date,
        ym,
        value: Number((((cur.value / prev.value) - 1) * 100).toFixed(2))
      });
    }
  }
  return yoyAsc;
}

export function aggregateMonthlyMaxWithLatest(rawObs, maxMonths = 18) {
  const validAsc = filterValidObs(rawObs).reverse();
  if (validAsc.length === 0) return [];
  const latestYm = validAsc[validAsc.length - 1].date.slice(0, 7);
  const byYm = new Map();
  for (const o of validAsc) {
    const ym = o.date.slice(0, 7);
    if (ym === latestYm) {
      byYm.set(ym, { date: ym, value: Number(o.value.toFixed(4)) }); // 最新月保留最後實測值
    } else if (!byYm.has(ym) || o.value > byYm.get(ym).value) {
      byYm.set(ym, { date: ym, value: Number(o.value.toFixed(4)) }); // 歷史月取當月最大值
    }
  }
  return Array.from(byYm.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-maxMonths);
}

export function aggregateMonthlyLatest(rawObs, maxMonths = 18) {
  const validAsc = filterValidObs(rawObs).reverse();
  const byYm = new Map();
  for (const o of validAsc) {
    const ym = o.date.slice(0, 7);
    byYm.set(ym, { date: ym, value: Number(o.value.toFixed(4)) });
  }
  return Array.from(byYm.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-maxMonths);
}

export function daysBetween(dateStr, refDate = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return 9999;
  const t = Date.parse(`${dateStr}T00:00:00Z`);
  const now = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  return Math.max(0, Math.round((now - t) / 86400000));
}

export function validateIndicatorValue(key, value, prevValue = null, dateStr = null, refDate = new Date()) {
  const rule = GUARDRAILS[key];
  if (!rule) return { ok: false, status: 'error', reason: `未知指標 ${key}` };
  if (!Number.isFinite(value)) return { ok: false, status: 'blocked', reason: '非有效數值' };
  if (value < rule.min || value > rule.max) {
    return {
      ok: false,
      status: 'blocked',
      reason: `超出合理區間 [${rule.min}, ${rule.max}]，收到 ${value}`
    };
  }
  const warnings = [];
  if (Number.isFinite(prevValue) && prevValue !== 0) {
    if (rule.maxJumpAbs !== undefined && Math.abs(value - prevValue) > rule.maxJumpAbs) {
      warnings.push(`單期跳動較大（${prevValue} → ${value}）`);
    }
    if (rule.maxJumpPct !== undefined && Math.abs((value - prevValue) / prevValue) * 100 > rule.maxJumpPct) {
      warnings.push(`單期變動逾 ±${rule.maxJumpPct}%（${prevValue} → ${value}）`);
    }
  }
  const ageDays = dateStr ? daysBetween(dateStr, refDate) : null;
  if (ageDays !== null && ageDays > rule.maxStaleDays) {
    return { ok: true, status: 'stale', reason: `資料已逾期 ${ageDays} 天`, ageDays, warnings };
  }
  return { ok: true, status: 'ok', reason: null, ageDays, warnings };
}

export function computeMaxInLastDays(rawObs, days = 90) {
  const validDesc = filterValidObs(rawObs);
  if (validDesc.length === 0) return null;
  const latestMs = Date.parse(`${validDesc[0].date}T00:00:00Z`);
  const cutoffMs = latestMs - days * 86400000;
  const vals = validDesc
    .filter(o => Date.parse(`${o.date}T00:00:00Z`) >= cutoffMs)
    .map(o => o.value);
  return vals.length > 0 ? Number(Math.max(...vals).toFixed(2)) : null;
}

export function alignAndComputeExcessReturns(spyRows, etfRowsMap) {
  const toMap = (rows) => {
    const m = new Map();
    for (const r of (rows || [])) {
      const dt = String(r?.date || '').slice(0, 10);
      const px = Number(r?.close);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && Number.isFinite(px) && px > 0) m.set(dt, px);
    }
    return m;
  };
  const spyMap = toMap(spyRows);
  const compMaps = new Map();
  for (const sym of FACTOR_COMPONENT_SYMBOLS) {
    compMaps.set(sym, toMap(etfRowsMap[sym]));
  }
  const validCompMaps = Array.from(compMaps.values()).filter(m => m.size >= 100);
  if (spyMap.size < 100 || validCompMaps.length === 0) return null;

  // 找出所有有效成分 ETF 與 SPY 共同擁有的交易日（降冪）
  const commonDates = Array.from(spyMap.keys())
    .filter(d => validCompMaps.every(m => m.has(d)))
    .sort((a, b) => b.localeCompare(a));

  if (commonDates.length < 2) return null;
  const asOfDate = commonDates[0];

  const findDateMonthsAgo = (monthsAgo) => {
    const d = new Date(`${asOfDate}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - monthsAgo);
    const target = d.toISOString().slice(0, 10);
    return commonDates.find(dt => dt <= target) || null;
  };

  const baseDate3m = findDateMonthsAgo(3);
  const baseDate6m = findDateMonthsAgo(6);
  if (!baseDate3m || !baseDate6m) return null;

  const spyEnd = spyMap.get(asOfDate);
  const spy3m = (spyEnd / spyMap.get(baseDate3m) - 1) * 100;
  const spy6m = (spyEnd / spyMap.get(baseDate6m) - 1) * 100;

  const etfs = FACTOR_ETFS.map((meta) => {
    let wSum = 0, r3Sum = 0, r6Sum = 0;
    for (const c of meta.components) {
      const m = compMaps.get(c.symbol);
      if (!m || !m.has(asOfDate) || !m.has(baseDate3m) || !m.has(baseDate6m)) continue;
      const end = m.get(asOfDate);
      r3Sum += c.weight * ((end / m.get(baseDate3m) - 1) * 100);
      r6Sum += c.weight * ((end / m.get(baseDate6m) - 1) * 100);
      wSum += c.weight;
    }
    if (wSum <= 0) {
      return { symbol: meta.symbol, factor: meta.factor, zh: meta.zh, phase: meta.phase, composition: meta.composition, ex3m: null, ex6m: null, status: 'error' };
    }
    return {
      symbol: meta.symbol,
      factor: meta.factor,
      zh: meta.zh,
      phase: meta.phase,
      composition: meta.composition,
      ex3m: Number(((r3Sum / wSum) - spy3m).toFixed(2)),
      ex6m: Number(((r6Sum / wSum) - spy6m).toFixed(2)),
      status: 'ok'
    };
  });

  return { asOfDate, baseDate3m, baseDate6m, priceBasis: 'adjclose', etfs };
}

export function clampLiquidityScore(v) {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function isQuarterEndDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return false;
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  return (m === 3 || m === 6 || m === 9 || m === 12) && d >= 24;
}

/**
 * 計算聯準會淨流動性（兆美元）：
 * WALCL (百萬美元) - WTREGEN (百萬美元) - RRPONTSYD (十億美元 × 1000)
 * 嚴格以 WALCL 週報日為主軸，TGA 與 ON RRP 採 <= 該日最近一筆觀察值向前對齊。
 */
export function computeFedNetLiquiditySeries(walclRaw, tgaRaw, rrpRaw) {
  const toAsc = (obs) => filterValidObs(obs).sort((a, b) => a.date.localeCompare(b.date));
  const wAsc = toAsc(walclRaw);
  const tAsc = toAsc(tgaRaw);
  const rAsc = toAsc(rrpRaw);
  if (wAsc.length === 0 || tAsc.length === 0 || rAsc.length === 0) return null;

  const findLE = (arr, dt) => {
    let lo = 0, hi = arr.length - 1, ans = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].date <= dt) { ans = arr[mid]; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  };

  const series = [];
  for (const w of wAsc) {
    const t = findLE(tAsc, w.date);
    const r = findLE(rAsc, w.date);
    if (!t || !r) continue;
    const valMillions = w.value - t.value - r.value * 1000;
    const valueT = Number((valMillions / 1e6).toFixed(4));
    series.push({
      date: w.date,
      valueT,
      walclT: Number((w.value / 1e6).toFixed(3)),
      tgaT: Number((t.value / 1e6).toFixed(3)),
      rrpB: Number(r.value.toFixed(3))
    });
  }
  if (series.length === 0) return null;

  const latest = series[series.length - 1];
  const prev4w = series.length >= 5 ? series[series.length - 5] : null;
  const prev13w = series.length >= 14 ? series[series.length - 14] : null;
  const chg4wPct = (prev4w && prev4w.valueT > 0) ? Number((((latest.valueT / prev4w.valueT) - 1) * 100).toFixed(2)) : null;
  const chg13wPct = (prev13w && prev13w.valueT > 0) ? Number((((latest.valueT / prev13w.valueT) - 1) * 100).toFixed(2)) : null;
  const win52 = series.slice(-52).map(x => x.valueT);
  const rank52 = win52.filter(v => v <= latest.valueT).length;
  const pct52w = win52.length > 0 ? Math.round((rank52 / win52.length) * 100) : null;

  return {
    valueT: Number(latest.valueT.toFixed(3)),
    date: latest.date,
    walclT: latest.walclT,
    tgaT: latest.tgaT,
    rrpB: latest.rrpB,
    chg4wPct,
    chg13wPct,
    pct52w,
    min52wT: Number(Math.min(...win52).toFixed(3)),
    max52wT: Number(Math.max(...win52).toFixed(3)),
    history: series.slice(-52).map(x => ({ date: x.date, value: Number(x.valueT.toFixed(3)) }))
  };
}

/**
 * 計算 SOFR - IORB 短端融資利差（bps），取近 5 個交易日中位數以降低季末窗口雜訊
 */
export function computeSofrIorbSpread(sofrRaw, iorbRaw) {
  const sAsc = filterValidObs(sofrRaw).sort((a, b) => a.date.localeCompare(b.date));
  const iAsc = filterValidObs(iorbRaw).sort((a, b) => a.date.localeCompare(b.date));
  if (sAsc.length === 0 || iAsc.length === 0) return null;

  const findLE = (arr, dt) => {
    let lo = 0, hi = arr.length - 1, ans = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].date <= dt) { ans = arr[mid]; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  };

  const pts = [];
  for (const s of sAsc) {
    const io = findLE(iAsc, s.date);
    if (!io) continue;
    const bps = Number(((s.value - io.value) * 100).toFixed(1));
    pts.push({ date: s.date, sofr: Number(s.value.toFixed(2)), iorb: Number(io.value.toFixed(2)), bps });
  }
  if (pts.length === 0) return null;

  const latest = pts[pts.length - 1];
  const last5 = pts.slice(-5).map(p => p.bps).sort((a, b) => a - b);
  const mid = Math.floor(last5.length / 2);
  const median5dBps = last5.length % 2 === 1
    ? last5[mid]
    : Number(((last5[mid - 1] + last5[mid]) / 2).toFixed(1));

  return {
    valueBps: latest.bps,
    median5dBps,
    sofr: latest.sofr,
    iorb: latest.iorb,
    date: latest.date,
    isQuarterEnd: isQuarterEndDate(latest.date),
    history: pts.slice(-60).map(p => ({ date: p.date, value: p.bps }))
  };
}

/**
 * 計算週更序列（如 STLFSI4）近 N 期變化量與最近幾期歷史走勢，避免誤用晴雨表月最高值
 */
export function computeWeeklyTrendMeta(rawObs, lookbackSteps = 4, historyLen = 26) {
  const asc = filterValidObs(rawObs).sort((a, b) => a.date.localeCompare(b.date));
  if (asc.length === 0) return null;
  const latest = asc[asc.length - 1];
  const prev = asc.length > lookbackSteps ? asc[asc.length - 1 - lookbackSteps] : null;
  return {
    value: Number(latest.value.toFixed(2)),
    date: latest.date,
    chg4w: prev ? Number((latest.value - prev.value).toFixed(2)) : null,
    history: asc.slice(-historyLen).map(p => ({ date: p.date, value: Number(p.value.toFixed(2)) }))
  };
}

/**
 * 計算高收益債利差（HY）近 60 個交易日走勢與區間，供流動性卡片繪製折線圖與顯示方向
 */
export function computeHySpreadTrendMeta(rawObs, historyLen = 60) {
  const asc = filterValidObs(rawObs).sort((a, b) => a.date.localeCompare(b.date));
  if (asc.length === 0) return null;
  const slice = asc.slice(-historyLen);
  const vals = slice.map(p => p.value);
  return {
    min60d: Number(Math.min(...vals).toFixed(2)),
    max60d: Number(Math.max(...vals).toFixed(2)),
    history: slice.map(p => ({ date: p.date, value: Number(p.value.toFixed(2)) }))
  };
}

/**
 * 寬鬆導向流動性綜合評分（對齊原晴雨表方向：0 = 極度緊縮／壓力大，100 = 極度寬鬆／資金充裕）
 * 缺值或防呆攔截之維度自動排除於分母，絕不自填假數字。
 */
export function evaluateLiquidityRisk({ netLiq = null, sofrIorb = null, stlfsi4 = null, hySpread = null, refDate = new Date() } = {}) {
  const components = [];

  // 1. Fed 淨流動性動能 (40%)：chgMix = 0.4 * 4W% + 0.6 * 13W% [-5%, +5%] -> [0, 100]
  if (netLiq && Number.isFinite(Number(netLiq.valueT))) {
    const guard = validateIndicatorValue('netLiquidity', Number(netLiq.valueT), null, netLiq.date, refDate);
    if (guard.ok) {
      const has4 = Number.isFinite(Number(netLiq.chg4wPct));
      const has13 = Number.isFinite(Number(netLiq.chg13wPct));
      if (has4 || has13) {
        const chgMix = (has4 && has13)
          ? (0.4 * Number(netLiq.chg4wPct) + 0.6 * Number(netLiq.chg13wPct))
          : Number(has13 ? netLiq.chg13wPct : netLiq.chg4wPct);
        components.push({
          key: 'netLiquidity',
          label: 'Fed 淨流動性',
          weight: 40,
          score: clampLiquidityScore(((chgMix + 5) / 10) * 100),
          status: guard.status,
          date: netLiq.date,
          error: guard.status === 'stale' ? guard.reason : null
        });
      }
    } else {
      components.push({ key: 'netLiquidity', label: 'Fed 淨流動性', weight: 40, score: null, status: 'blocked', date: netLiq.date || null, error: guard.reason });
    }
  } else {
    components.push({ key: 'netLiquidity', label: 'Fed 淨流動性', weight: 40, score: null, status: 'error', date: null, error: netLiq?.error || '尚無有效資料' });
  }

  // 2. SOFR - IORB 短端融資利差 (25%)：[+15 bps, -5 bps] -> [0, 100]
  if (sofrIorb && Number.isFinite(Number(sofrIorb.median5dBps))) {
    const guard = validateIndicatorValue('sofrIorb', Number(sofrIorb.median5dBps), null, sofrIorb.date, refDate);
    if (guard.ok) {
      components.push({
        key: 'sofrIorb',
        label: 'SOFR − IORB 利差',
        weight: 25,
        score: clampLiquidityScore(((15 - Number(sofrIorb.median5dBps)) / 20) * 100),
        status: guard.status,
        date: sofrIorb.date,
        error: guard.status === 'stale' ? guard.reason : null
      });
    } else {
      components.push({ key: 'sofrIorb', label: 'SOFR − IORB 利差', weight: 25, score: null, status: 'blocked', date: sofrIorb.date || null, error: guard.reason });
    }
  } else {
    components.push({ key: 'sofrIorb', label: 'SOFR − IORB 利差', weight: 25, score: null, status: 'error', date: null, error: sofrIorb?.error || '尚無有效資料' });
  }

  // 3. STLFSI4 金融壓力指數 (20%)：對齊晴雨表既有公式 [-1.0, +2.0] -> [100, 0]
  if (stlfsi4 && Number.isFinite(Number(stlfsi4.value)) && stlfsi4.status !== 'blocked' && stlfsi4.status !== 'error') {
    const guard = validateIndicatorValue('stlfsi4', Number(stlfsi4.value), null, stlfsi4.date, refDate);
    if (guard.ok) {
      components.push({
        key: 'stlfsi4',
        label: '金融壓力指數 (STLFSI4)',
        weight: 20,
        score: clampLiquidityScore(100 - ((Number(stlfsi4.value) - (-1.0)) / (2.0 - (-1.0))) * 100),
        status: guard.status,
        date: stlfsi4.date,
        error: guard.status === 'stale' ? guard.reason : null
      });
    } else {
      components.push({ key: 'stlfsi4', label: '金融壓力指數 (STLFSI4)', weight: 20, score: null, status: 'blocked', date: stlfsi4.date || null, error: guard.reason });
    }
  } else {
    components.push({ key: 'stlfsi4', label: '金融壓力指數 (STLFSI4)', weight: 20, score: null, status: 'error', date: stlfsi4?.date || null, error: stlfsi4?.error || '尚無有效資料' });
  }

  // 4. 高收益債信用利差 HY (15%)：[6.5%, 2.5%] -> [0, 100]，若 20 日快速走闊額外扣分
  if (hySpread && Number.isFinite(Number(hySpread.value)) && hySpread.status !== 'blocked' && hySpread.status !== 'error') {
    const guard = validateIndicatorValue('hySpread', Number(hySpread.value), null, hySpread.date, refDate);
    if (guard.ok) {
      const hy = Number(hySpread.value);
      const hyDelta = Number.isFinite(Number(hySpread.prev)) ? (hy - Number(hySpread.prev)) : 0;
      const base = ((6.5 - hy) / 4.0) * 100;
      const penalty = hyDelta > 0 ? Math.min(20, hyDelta * 25) : 0;
      components.push({
        key: 'hySpread',
        label: '高收益債利差 (HY)',
        weight: 15,
        score: clampLiquidityScore(base - penalty),
        status: guard.status,
        date: hySpread.date,
        error: guard.status === 'stale' ? guard.reason : null
      });
    } else {
      components.push({ key: 'hySpread', label: '高收益債利差 (HY)', weight: 15, score: null, status: 'blocked', date: hySpread.date || null, error: guard.reason });
    }
  } else {
    components.push({ key: 'hySpread', label: '高收益債利差 (HY)', weight: 15, score: null, status: 'error', date: hySpread?.date || null, error: hySpread?.error || '尚無有效資料' });
  }

  let wSum = 0, wTot = 0, validCount = 0;
  for (const c of components) {
    if (Number.isFinite(c.score)) {
      wSum += c.score * c.weight;
      wTot += c.weight;
      validCount++;
    }
  }
  const score = wTot > 0 ? Math.round(wSum / wTot) : null;
  let level = { key: 'unknown', label: '資料不足' };
  if (score !== null) {
    if (score <= 20) level = { key: 'extreme_tight', label: '極度緊縮' };
    else if (score <= 40) level = { key: 'tight', label: '偏緊警戒' };
    else if (score <= 60) level = { key: 'neutral', label: '常態中性' };
    else if (score <= 80) level = { key: 'easy', label: '溫和寬鬆' };
    else level = { key: 'abundant', label: '極度寬鬆' };
  }

  const dates = components.map(c => c.date).filter(Boolean).sort();
  const hyDeltaBps = (hySpread && Number.isFinite(Number(hySpread.value)) && Number.isFinite(Number(hySpread.prev)))
    ? Math.round((Number(hySpread.value) - Number(hySpread.prev)) * 100)
    : null;
  return {
    direction: 'easing-high',
    score,
    level,
    validCount,
    totalCount: components.length,
    asOfDate: dates.length ? dates[dates.length - 1] : null,
    netLiquidity: netLiq && Number.isFinite(Number(netLiq.valueT)) ? { ...netLiq, status: components[0].status, error: components[0].error } : null,
    sofrIorb: sofrIorb && Number.isFinite(Number(sofrIorb.median5dBps)) ? { ...sofrIorb, status: components[1].status, error: components[1].error } : null,
    stlfsi4: stlfsi4 && Number.isFinite(Number(stlfsi4.value)) ? {
      value: Number(Number(stlfsi4.value).toFixed(2)),
      date: stlfsi4.date || null,
      chg4w: Number.isFinite(Number(stlfsi4.chg4w)) ? Number(Number(stlfsi4.chg4w).toFixed(2)) : null,
      history: Array.isArray(stlfsi4.history) ? stlfsi4.history : [],
      status: components[2].status,
      error: components[2].error
    } : null,
    hySpread: hySpread && Number.isFinite(Number(hySpread.value)) ? {
      value: Number(Number(hySpread.value).toFixed(2)),
      prev: Number.isFinite(Number(hySpread.prev)) ? Number(Number(hySpread.prev).toFixed(2)) : null,
      delta20dBps: hyDeltaBps,
      date: hySpread.date || null,
      min60d: Number.isFinite(Number(hySpread.min60d)) ? Number(Number(hySpread.min60d).toFixed(2)) : null,
      max60d: Number.isFinite(Number(hySpread.max60d)) ? Number(Number(hySpread.max60d).toFixed(2)) : null,
      history: Array.isArray(hySpread.history) ? hySpread.history : [],
      status: components[3].status,
      error: components[3].error
    } : null,
    components
  };
}

/**
 * 正交四維衰退階段狀態機（Model E，去共線性，與估值居高思危完全分離）：
 * - D1 總經先行 (45%)：T10Y3M 倒掛→轉正狀態機、Sahm Rule、ICSA/勞動力 YoY、INDPRO 3M 年化、PERMIT YoY
 * - D2 信用流動性 (35%)：BAA10Y 分位數＋3M 走闊速度（或 HY 備援）、NFCI（或 STLFSI4 備援）；SOFR-IORB 僅作斷鏈開關
 * - D4 市場趨勢＋因子閘門 (20%)：以 SPY < 200MA 閘門修正 2000 型價值領漲陷阱
 * - Hysteresis 遲滯確認：進入／解除 Warning(2) 與 Contraction(3) 需連續 2 期確認（Sahm+信用重壓可單期進入）
 */
export function evaluateRecessionRegime({
  sahm = null, sahmDate = null,
  t10y3m = null, t10y3mDate = null, invMonths18 = 0,
  icsaNormYoy = null, icsaNormDate = null,
  indpro3mAnn = null, indpro3mDate = null,
  permitYoy = null, permitDate = null,
  baa10y = null, baaDate = null, baaDelta3m = null, baaPct = null,
  nfci = null, nfciDate = null,
  hySpread = null, stlfsi4 = null,
  sofrIorbBps = null,
  spyClose = null, spySma200 = null, belowSma200 = false,
  belowSma200Raw = null, spyGapPct = null, spyBelow200Days = null, trendGateMode = '200ma-2pct-5d',
  factorLeader = null,
  currentMonth = null,
  prevRegime = null
} = {}) {
  const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
  const round1 = v => Number(Number(v).toFixed(1));
  const invCnt = Number.isFinite(Number(invMonths18)) ? Number(invMonths18) : 0;

  // D1 總經先行（各分項缺值時依有效權重正規化）
  const d1Parts = [];
  let ycRisk = null;
  if (Number.isFinite(Number(t10y3m))) {
    const y = Number(t10y3m);
    if (y < 0) ycRisk = clamp(55 + Math.min(35, (-y) * 25));
    else if (invCnt >= 3) ycRisk = clamp(75 + Math.min(25, y * 20)); // 倒掛後轉正：最高警訊
    else if (y < 0.5) ycRisk = 30;
    else ycRisk = 0;
    d1Parts.push({ w: 0.25, s: ycRisk });
  }
  let sahmRisk = null;
  if (Number.isFinite(Number(sahm))) {
    sahmRisk = clamp((Number(sahm) / 0.50) * 85, 0, 100);
    d1Parts.push({ w: 0.25, s: sahmRisk });
  }
  let icsaRisk = null;
  if (Number.isFinite(Number(icsaNormYoy))) {
    icsaRisk = clamp(((Number(icsaNormYoy) + 5) / 30) * 100);
    d1Parts.push({ w: 0.20, s: icsaRisk });
  }
  let indproRisk = null;
  if (Number.isFinite(Number(indpro3mAnn))) {
    indproRisk = clamp(((2 - Number(indpro3mAnn)) / 8) * 100);
    d1Parts.push({ w: 0.15, s: indproRisk });
  }
  let permitRisk = null;
  if (Number.isFinite(Number(permitYoy))) {
    permitRisk = clamp(((5 - Number(permitYoy)) / 30) * 100);
    d1Parts.push({ w: 0.15, s: permitRisk });
  }
  const d1W = d1Parts.reduce((s, p) => s + p.w, 0);
  const d1Score = d1W > 0 ? round1(d1Parts.reduce((s, p) => s + p.w * p.s, 0) / d1W) : null;

  // D2 信用與系統流動性閘門
  const d2Parts = [];
  let baaRisk = null;
  if (Number.isFinite(Number(baa10y))) {
    const pct = Number.isFinite(Number(baaPct)) ? Number(baaPct) : clamp(((Number(baa10y) - 1.4) / 2.2) * 100);
    const d3 = Number.isFinite(Number(baaDelta3m)) ? Number(baaDelta3m) : 0;
    baaRisk = clamp(pct * 0.5 + clamp(((d3 + 0.1) / 0.8) * 100) * 0.5);
    d2Parts.push({ w: 0.55, s: baaRisk });
  } else if (Number.isFinite(Number(hySpread))) {
    baaRisk = clamp(((Number(hySpread) - 2.5) / 4.0) * 100);
    d2Parts.push({ w: 0.55, s: baaRisk });
  }
  let nfciRisk = null;
  if (Number.isFinite(Number(nfci))) {
    nfciRisk = clamp(((Number(nfci) - (-0.6)) / 1.1) * 100);
    d2Parts.push({ w: 0.45, s: nfciRisk });
  } else if (Number.isFinite(Number(stlfsi4))) {
    nfciRisk = clamp(((Number(stlfsi4) - (-1.0)) / 3.0) * 100);
    d2Parts.push({ w: 0.45, s: nfciRisk });
  }
  const d2W = d2Parts.reduce((s, p) => s + p.w, 0);
  const d2Score = d2W > 0 ? round1(d2Parts.reduce((s, p) => s + p.w * p.s, 0) / d2W) : null;
  const sofrPlumbingAlert = Number.isFinite(Number(sofrIorbBps)) && Number(sofrIorbBps) >= 10;

  // D4 市場趨勢＋因子閘門
  const factorDefensive = factorLeader === 'Defensive';
  const below = Boolean(belowSma200);
  const d4Score = below
    ? (factorDefensive ? 90 : 70)
    : (factorDefensive ? 40 : 10);

  // 綜合衰退風險分（0=低風險, 100=高風險）
  const compParts = [];
  if (d1Score !== null) compParts.push({ w: 0.45, s: d1Score });
  if (d2Score !== null) compParts.push({ w: 0.35, s: d2Score });
  compParts.push({ w: 0.20, s: d4Score });
  const compW = compParts.reduce((s, p) => s + p.w, 0);
  const score = compW > 0 ? round1(compParts.reduce((s, p) => s + p.w * p.s, 0) / compW) : null;

  const d1 = d1Score ?? 0;
  const d2 = d2Score ?? 0;
  const sahmNum = Number.isFinite(Number(sahm)) ? Number(sahm) : null;
  const rawContraction = (
    (sahmNum !== null && sahmNum >= 0.50 && (d2 >= 55 || below)) ||
    (d1 >= 60 && d2 >= 65)
  );
  const rawWarning = (
    !rawContraction && (
      (d1 >= 48 && (d2 >= 52 || below)) ||
      (score !== null && score >= 56)
    )
  );
  const rawWatch = !rawContraction && !rawWarning && (d1 >= 38 || invCnt >= 3);
  const rawState = rawContraction ? 3 : (rawWarning ? 2 : (rawWatch ? 1 : 0));

  const dates = [sahmDate, t10y3mDate, icsaNormDate, indpro3mDate, permitDate, baaDate, nfciDate].filter(Boolean).sort();
  const asOfDate = dates.length ? dates[dates.length - 1] : null;
  const streakMonth = (typeof currentMonth === 'string' && /^\d{4}-\d{2}$/.test(currentMonth))
    ? currentMonth
    : (asOfDate ? asOfDate.slice(0, 7) : new Date().toISOString().slice(0, 7));

  let state = Number.isInteger(prevRegime?.state) ? prevRegime.state : 0;
  let warnStreak = Number.isInteger(prevRegime?.warnStreak) ? prevRegime.warnStreak : 0;
  let contStreak = Number.isInteger(prevRegime?.contStreak) ? prevRegime.contStreak : 0;
  const prevMonth = (typeof prevRegime?.streakMonth === 'string' && /^\d{4}-\d{2}$/.test(prevRegime.streakMonth))
    ? prevRegime.streakMonth
    : null;
  const isSameMonth = prevMonth !== null && prevMonth === streakMonth;
  const severeImmediate = rawContraction && sahmNum !== null && sahmNum >= 0.50 && d2 >= 65;

  if (!isSameMonth) {
    // 僅在跨月時推進遲滯計數（避免每日排程誤將「連 2 月」變成「連 2 天」）
    if (rawState === 3) { contStreak++; warnStreak++; }
    else if (rawState === 2) { contStreak = 0; warnStreak++; }
    else { contStreak = 0; warnStreak = 0; }

    if (contStreak >= 2 || severeImmediate) {
      state = 3;
    } else if (state === 3) {
      if (rawState <= 1) state = rawState;
      else if (rawState === 2 && !below && d2 < 55) state = 2;
    } else if (warnStreak >= 2) {
      state = 2;
    } else {
      state = rawState === 2 ? Math.max(1, state) : rawState;
    }
  } else if (severeImmediate) {
    // 同月內若爆發 Sahm≥0.50 + 信用重壓（D2≥65）仍允許立即升級緊急防禦
    state = 3;
  }

  const stateMeta = [
    { key: 'normal', label: '常態擴張／低風險' },
    { key: 'watch', label: '晚期觀察' },
    { key: 'warning', label: '高度警戒' },
    { key: 'contraction', label: '衰退／緊縮確認' }
  ][state] || { key: 'normal', label: '常態擴張／低風險' };

  return {
    version: 'e-orthogonal-4d-v2',
    direction: 'risk-high',
    score,
    state,
    stateKey: stateMeta.key,
    stateLabel: stateMeta.label,
    rawState,
    streakMonth,
    warnStreak,
    contStreak,
    dimensions: {
      d1Macro: {
        score: d1Score,
        weight: 45,
        components: {
          ycRisk: ycRisk !== null ? round1(ycRisk) : null,
          sahmRisk: sahmRisk !== null ? round1(sahmRisk) : null,
          icsaRisk: icsaRisk !== null ? round1(icsaRisk) : null,
          indproRisk: indproRisk !== null ? round1(indproRisk) : null,
          permitRisk: permitRisk !== null ? round1(permitRisk) : null
        }
      },
      d2Credit: {
        score: d2Score,
        weight: 35,
        components: {
          baaRisk: baaRisk !== null ? round1(baaRisk) : null,
          nfciRisk: nfciRisk !== null ? round1(nfciRisk) : null
        },
        sofrPlumbingAlert
      },
      d4Factor: {
        score: d4Score,
        weight: 20,
        belowSma200: below,
        belowSma200Raw: belowSma200Raw !== null ? Boolean(belowSma200Raw) : below,
        spyGapPct: Number.isFinite(Number(spyGapPct)) ? Number(Number(spyGapPct).toFixed(2)) : null,
        spyBelow200Days: Number.isInteger(spyBelow200Days) ? spyBelow200Days : null,
        trendGateMode,
        factorLeader: factorLeader || null
      }
    },
    metrics: {
      sahm: sahmNum,
      t10y3m: Number.isFinite(Number(t10y3m)) ? Number(Number(t10y3m).toFixed(2)) : null,
      invMonths18: invCnt,
      icsaNormYoy: Number.isFinite(Number(icsaNormYoy)) ? Number(Number(icsaNormYoy).toFixed(2)) : null,
      indpro3mAnn: Number.isFinite(Number(indpro3mAnn)) ? Number(Number(indpro3mAnn).toFixed(2)) : null,
      permitYoy: Number.isFinite(Number(permitYoy)) ? Number(Number(permitYoy).toFixed(2)) : null,
      baa10y: Number.isFinite(Number(baa10y)) ? Number(Number(baa10y).toFixed(2)) : null,
      baaDelta3m: Number.isFinite(Number(baaDelta3m)) ? Number(Number(baaDelta3m).toFixed(2)) : null,
      baaPct: Number.isFinite(Number(baaPct)) ? Number(Number(baaPct).toFixed(1)) : null,
      nfci: Number.isFinite(Number(nfci)) ? Number(Number(nfci).toFixed(3)) : null,
      sofrIorbBps: Number.isFinite(Number(sofrIorbBps)) ? Number(Number(sofrIorbBps).toFixed(1)) : null,
      spyClose: Number.isFinite(Number(spyClose)) ? Number(Number(spyClose).toFixed(2)) : null,
      spySma200: Number.isFinite(Number(spySma200)) ? Number(Number(spySma200).toFixed(2)) : null,
      spyGapPct: Number.isFinite(Number(spyGapPct)) ? Number(Number(spyGapPct).toFixed(2)) : null
    },
    asOfDate,
    validCount: d1Parts.length + d2Parts.length
  };
}

/**
 * R2 景氣位階判定（三群平衡＋既有總經濾網）
 * - Recovery：avg(IVE, IWM)
 * - Expansion：MTUM
 * - Defensive：avg(QUAL, USMV, SCHD)；領先時若總經警戒成立則為 Contraction，否則為 Slowdown
 */
export function evaluateCyclePhaseR2(etfs, macro = {}) {
  const scoreBySym = new Map();
  for (const e of (etfs || [])) {
    if (Number.isFinite(Number(e?.ex3m)) && Number.isFinite(Number(e?.ex6m))) {
      scoreBySym.set(e.symbol, Number(e.ex3m) * 0.6 + Number(e.ex6m) * 0.4);
    }
  }
  const avgOf = (syms) => {
    const vals = syms.map(s => scoreBySym.get(s)).filter(v => Number.isFinite(v));
    if (!vals.length) return -999;
    return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
  };

  const scores = {
    Recovery: avgOf(['IVE', 'IWM']),
    Expansion: avgOf(['MTUM']),
    Defensive: avgOf(['QUAL', 'USMV', 'SCHD'])
  };

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [topGroup, topScore] = ranked[0];

  const hy = Number.isFinite(Number(macro.hy)) ? Number(macro.hy) : null;
  const hyDelta = Number.isFinite(Number(macro.hyDelta)) ? Number(macro.hyDelta) : 0;
  const indpro = Number.isFinite(Number(macro.indpro)) ? Number(macro.indpro) : null;
  const t10y2y = Number.isFinite(Number(macro.t10y2y)) ? Number(macro.t10y2y) : null;

  const hyStress = hy !== null && (hy >= 4.2 || hyDelta >= 0.5);
  const macroCaution = (indpro !== null && indpro < 0) || (t10y2y !== null && t10y2y < 0);
  const isContractionTrigger = hyStress || macroCaution;

  let phase = topGroup;
  let zh = topGroup === 'Recovery' ? '復甦期' : '擴張期';
  if (topGroup === 'Defensive') {
    phase = isContractionTrigger ? 'Contraction' : 'Slowdown';
    zh = isContractionTrigger ? '緊縮期' : '放緩期';
  }

  return {
    phase,
    zh,
    score: topScore,
    scores,
    macroUsed: { hy, hyDelta, indpro, t10y2y, hyStress, macroCaution, isContractionTrigger }
  };
}

/**
 * 總經綜合水準分數（正值＝健康擴張，負值＝降溫緊縮；範圍 [-2, +2]）
 */
export function computeMacroLevel(macro = {}) {
  const clamp = (v, lo = -2, hi = 2) => Math.max(lo, Math.min(hi, v));
  const parts = [];
  if (Number.isFinite(Number(macro.indpro))) parts.push({ w: 0.30, s: clamp(Number(macro.indpro) / 1.0) });
  if (Number.isFinite(Number(macro.rsafs)))  parts.push({ w: 0.25, s: clamp((Number(macro.rsafs) - 3.0) / 1.5) });
  if (Number.isFinite(Number(macro.t10y2y))) parts.push({ w: 0.20, s: clamp(Number(macro.t10y2y) / 0.5) });
  if (Number.isFinite(Number(macro.hy)))     parts.push({ w: 0.25, s: clamp((3.8 - Number(macro.hy)) / 0.8) });
  const wSum = parts.reduce((a, p) => a + p.w, 0);
  if (wSum <= 0) return null;
  return Number((parts.reduce((a, p) => a + p.w * p.s, 0) / wSum).toFixed(3));
}

/**
 * V3 景氣位階判定：總經領先時鐘為主軸（水準 × 3M 動能）＋ 平滑因子輪動為輔助（0.3×3M + 0.7×6M）
 */
export function evaluateCyclePhaseV3(etfs, macroCur = {}, macroPrev3m = null) {
  const level = computeMacroLevel(macroCur);
  const prevLevel = macroPrev3m ? computeMacroLevel(macroPrev3m) : null;
  const momentum = (level !== null && prevLevel !== null) ? Number((level - prevLevel).toFixed(3)) : null;

  // 平滑因子輪動輔助分數：0.3×3M + 0.7×6M
  const scoreBySym = new Map();
  for (const e of (etfs || [])) {
    if (Number.isFinite(Number(e?.ex3m)) && Number.isFinite(Number(e?.ex6m))) {
      scoreBySym.set(e.symbol, Number(e.ex3m) * 0.3 + Number(e.ex6m) * 0.7);
    }
  }
  const avgOf = (syms) => {
    const vals = syms.map(s => scoreBySym.get(s)).filter(v => Number.isFinite(v));
    if (!vals.length) return -999;
    return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
  };
  const factorScores = {
    Recovery: avgOf(scoreBySym.has('VALUE') || scoreBySym.has('SIZE') ? ['VALUE', 'SIZE'] : ['IVE', 'IWM']),
    Expansion: avgOf(scoreBySym.has('MOM') ? ['MOM'] : ['MTUM']),
    Defensive: avgOf(scoreBySym.has('PROF') ? ['QUAL', 'USMV', 'PROF'] : ['QUAL', 'USMV', 'SCHD'])
  };
  const topFactor = Object.entries(factorScores).sort((a, b) => b[1] - a[1])[0];
  const factorZhMap = { Recovery: '復甦（價值／規模領先）', Expansion: '擴張（動量領先）', Defensive: '防禦（品質／低波／獲利領先）' };

  let phase = 'Slowdown';
  let zh = '放緩期';
  let primarySource = 'macro-clock';

  if (level !== null && momentum !== null) {
    if (level >= 0 && momentum >= 0) { phase = 'Expansion'; zh = '擴張期'; }
    else if (level >= 0 && momentum < 0) { phase = 'Slowdown'; zh = '放緩期'; }
    else if (level < 0 && momentum < 0) { phase = 'Contraction'; zh = '緊縮期'; }
    else { phase = 'Recovery'; zh = '復甦期'; }
  } else {
    // 總經動能資料不足時安全退回 R2 因子輔助判斷
    primarySource = 'factor-fallback';
    if (topFactor[0] === 'Recovery') { phase = 'Recovery'; zh = '復甦期'; }
    else if (topFactor[0] === 'Expansion') { phase = 'Expansion'; zh = '擴張期'; }
    else {
      const hy = Number.isFinite(Number(macroCur.hy)) ? Number(macroCur.hy) : null;
      const trig = (hy !== null && hy >= 4.2) || (Number(macroCur.indpro) < 0) || (Number(macroCur.t10y2y) < 0);
      phase = trig ? 'Contraction' : 'Slowdown';
      zh = trig ? '緊縮期' : '放緩期';
    }
  }

  return {
    phase,
    zh,
    level,
    prevLevel,
    momentum,
    primarySource,
    factorLeader: topFactor[0],
    factorLeaderZh: factorZhMap[topFactor[0]] || '',
    factorLeaderScore: topFactor[1],
    scores: factorScores,
    macroUsed: {
      hy: Number.isFinite(Number(macroCur.hy)) ? Number(macroCur.hy) : null,
      hyDelta: Number.isFinite(Number(macroCur.hyDelta)) ? Number(macroCur.hyDelta) : 0,
      indpro: Number.isFinite(Number(macroCur.indpro)) ? Number(macroCur.indpro) : null,
      rsafs: Number.isFinite(Number(macroCur.rsafs)) ? Number(macroCur.rsafs) : null,
      t10y2y: Number.isFinite(Number(macroCur.t10y2y)) ? Number(macroCur.t10y2y) : null
    }
  };
}

/**
 * V4 景氣位階判定：以平滑複合因子輪動（0.3×3M + 0.7×6M）＋ 總經風險濾網（Slowdown／Contraction 分流）為主軸，
 * 同時保留總經領先時鐘（macroPhase／macroZh／level／momentum）作為輔助參考。
 */
export function evaluateCyclePhaseV4(etfs, macroCur = {}, macroPrev3m = null) {
  const v3 = evaluateCyclePhaseV3(etfs, macroCur, macroPrev3m);
  const { hy, hyDelta, indpro, t10y2y } = v3.macroUsed;
  const hyStress = hy !== null && (hy >= 4.2 || hyDelta >= 0.5);
  const macroCaution = (indpro !== null && indpro < 0) || (t10y2y !== null && t10y2y < 0);
  const isContractionTrigger = hyStress || macroCaution;

  let phase = 'Recovery';
  let zh = '復甦期';
  if (v3.factorLeader === 'Expansion') {
    phase = 'Expansion';
    zh = '擴張期';
  } else if (v3.factorLeader === 'Defensive') {
    phase = isContractionTrigger ? 'Contraction' : 'Slowdown';
    zh = isContractionTrigger ? '緊縮期' : '放緩期';
  }

  return {
    phase,
    zh,
    level: v3.level,
    prevLevel: v3.prevLevel,
    momentum: v3.momentum,
    macroPhase: v3.phase,
    macroZh: v3.zh,
    primarySource: 'smooth-composite-factor',
    factorLeader: v3.factorLeader,
    factorLeaderZh: v3.factorLeaderZh,
    factorLeaderScore: v3.factorLeaderScore,
    scores: v3.scores,
    macroUsed: { ...v3.macroUsed, hyStress, macroCaution, isContractionTrigger }
  };
}

/**
 * 回推近一年 4 個 3M 滾動季度點＋現況點（共 5 點，遞增排序）
 * 需要至少 18 個月歷史股價才能完整算出 12 個月前的 6M 超額報酬；不足之早點位會安全略過。
 */
export function alignAndComputeCycleHistory(spyRows, etfRowsMap, macroSeries = {}, quarterCount = 4) {
  const toMap = (rows) => {
    const m = new Map();
    for (const r of (rows || [])) {
      const dt = String(r?.date || '').slice(0, 10);
      const px = Number(r?.close);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && Number.isFinite(px) && px > 0) m.set(dt, px);
    }
    return m;
  };
  const spyMap = toMap(spyRows);
  const compMaps = new Map();
  for (const sym of FACTOR_COMPONENT_SYMBOLS) {
    compMaps.set(sym, toMap(etfRowsMap[sym]));
  }
  const validCompMaps = Array.from(compMaps.values()).filter(m => m.size >= 100);
  if (spyMap.size < 100 || validCompMaps.length === 0) return [];

  const commonDatesDesc = Array.from(spyMap.keys())
    .filter(d => validCompMaps.every(m => m.has(d)))
    .sort((a, b) => b.localeCompare(a));
  if (commonDatesDesc.length < 2) return [];

  const hyDesc = (macroSeries.hyObs || [])
    .filter(o => /^\d{4}-\d{2}-\d{2}$/.test(String(o?.date || '')) && Number.isFinite(Number(o?.value)))
    .map(o => ({ date: String(o.date).slice(0, 10), value: Number(o.value) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const indproYoYDesc = (macroSeries.indproYoY || [])
    .filter(o => /^\d{4}-\d{2}-\d{2}$/.test(String(o?.date || '')) && Number.isFinite(Number(o?.value)))
    .map(o => ({ date: String(o.date).slice(0, 10), value: Number(o.value) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const rsafsYoYDesc = (macroSeries.rsafsYoY || [])
    .filter(o => /^\d{4}-\d{2}-\d{2}$/.test(String(o?.date || '')) && Number.isFinite(Number(o?.value)))
    .map(o => ({ date: String(o.date).slice(0, 10), value: Number(o.value) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const t10Desc = (macroSeries.t10y2yObs || [])
    .filter(o => /^\d{4}-\d{2}-\d{2}$/.test(String(o?.date || '')) && Number.isFinite(Number(o?.value)))
    .map(o => ({ date: String(o.date).slice(0, 10), value: Number(o.value) }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const getMacroAt = (dt) => {
    const hyIdx = hyDesc.findIndex(o => o.date <= dt);
    const hy = hyIdx >= 0 ? Number(hyDesc[hyIdx].value.toFixed(2)) : null;
    const hyPrevObj = hyIdx >= 0 ? hyDesc[Math.min(hyIdx + 20, hyDesc.length - 1)] : null;
    const hyDelta = (hy !== null && hyPrevObj) ? Number((hy - hyPrevObj.value).toFixed(2)) : 0;
    const indpro = indproYoYDesc.find(o => o.date <= dt)?.value ?? null;
    const rsafs = rsafsYoYDesc.find(o => o.date <= dt)?.value ?? null;
    const t10y2y = t10Desc.find(o => o.date <= dt)?.value ?? null;
    return {
      hy,
      hyDelta,
      indpro: indpro !== null ? Number(indpro.toFixed(2)) : null,
      rsafs: rsafs !== null ? Number(rsafs.toFixed(2)) : null,
      t10y2y: t10y2y !== null ? Number(t10y2y.toFixed(2)) : null
    };
  };

  const shiftMonths = (anchorIso, monthsAgo) => {
    const d = new Date(`${anchorIso}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - monthsAgo);
    return d.toISOString().slice(0, 10);
  };

  const latestDate = commonDatesDesc[0];
  const findMonthsAgo = (anchorIso, monthsAgo) => {
    const target = shiftMonths(anchorIso, monthsAgo);
    return commonDatesDesc.find(dt => dt <= target) || null;
  };

  const points = [];
  for (let q = quarterCount; q >= 0; q--) {
    const asOfDate = q === 0 ? latestDate : findMonthsAgo(latestDate, q * 3);
    if (!asOfDate) continue;
    const baseDate3m = findMonthsAgo(asOfDate, 3);
    const baseDate6m = findMonthsAgo(asOfDate, 6);
    if (!baseDate3m || !baseDate6m) continue;

    const spyEnd = spyMap.get(asOfDate);
    const spy3m = (spyEnd / spyMap.get(baseDate3m) - 1) * 100;
    const spy6m = (spyEnd / spyMap.get(baseDate6m) - 1) * 100;

    const etfs = FACTOR_ETFS.map((meta) => {
      let wSum = 0, r3Sum = 0, r6Sum = 0;
      for (const c of meta.components) {
        const m = compMaps.get(c.symbol);
        if (!m || !m.has(asOfDate) || !m.has(baseDate3m) || !m.has(baseDate6m)) continue;
        const end = m.get(asOfDate);
        r3Sum += c.weight * ((end / m.get(baseDate3m) - 1) * 100);
        r6Sum += c.weight * ((end / m.get(baseDate6m) - 1) * 100);
        wSum += c.weight;
      }
      if (wSum <= 0) return { symbol: meta.symbol, phase: meta.phase, ex3m: null, ex6m: null };
      return {
        symbol: meta.symbol,
        phase: meta.phase,
        ex3m: Number(((r3Sum / wSum) - spy3m).toFixed(2)),
        ex6m: Number(((r6Sum / wSum) - spy6m).toFixed(2))
      };
    });

    const macro = getMacroAt(asOfDate);
    const macroPrev3m = getMacroAt(shiftMonths(asOfDate, 3));
    const ev = evaluateCyclePhaseV4(etfs, macro, macroPrev3m);
    points.push({
      date: asOfDate,
      baseDate3m,
      baseDate6m,
      leaderPhase: ev.phase,
      leaderZh: ev.zh,
      leaderScore: ev.factorLeaderScore,
      macroLevel: ev.level,
      macroMomentum: ev.momentum,
      macroPhase: ev.macroPhase,
      macroZh: ev.macroZh,
      factorLeader: ev.factorLeader,
      factorLeaderZh: ev.factorLeaderZh,
      scores: ev.scores,
      macro: {
        hy: macro.hy,
        hyDelta: macro.hyDelta,
        indpro: macro.indpro,
        rsafs: macro.rsafs,
        t10y2y: macro.t10y2y
      }
    });
  }
  return points;
}

export function parseFredCsv(csvText) {
  if (typeof csvText !== 'string' || !csvText.trim()) return [];
  const lines = csvText.trim().split(/\r?\n/);
  const obs = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length < 2) continue;
    const date = parts[0].trim();
    const rawVal = parts[1].trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && rawVal !== '.' && rawVal !== '') {
      obs.push({ date, value: rawVal });
    }
  }
  return obs.sort((a, b) => b.date.localeCompare(a.date));
}

export function extractForwardPePoints(json) {
  const toPoint = (r) => {
    if (Array.isArray(r) && r.length >= 2) {
      const d = String(r[0] || '').slice(0, 10);
      const v = Number.parseFloat(r[1]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v >= 5 && v <= 80) {
        return { date: d, value: Number(v.toFixed(2)) };
      }
      return null;
    }
    if (r && typeof r === 'object') {
      const d = String(r.date ?? r.Date ?? r.d ?? r.t ?? r.observation_date ?? '').slice(0, 10);
      const rawV = r.forward_pe ?? r.forwardPe ?? r.fwd_pe ?? r.fwdPe ?? r.forward ?? r.pe ?? r.value ?? r.v ?? r.y;
      const v = Number.parseFloat(rawV);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v >= 5 && v <= 80) {
        return { date: d, value: Number(v.toFixed(2)) };
      }
    }
    return null;
  };

  // 收集所有候選陣列，明確排除 trailing/ttm/cape/shiller/eps/price 等非 Forward P/E 序列
  const candidateArrays = [];
  const skipKeyRe = /trailing|ttm|shiller|cape|earnings|eps|price|yield|margin|growth/i;
  const collect = (node, keyPath = '', depth = 0) => {
    if (!node || depth > 4) return;
    if (Array.isArray(node)) {
      if (node.length > 0 && !skipKeyRe.test(keyPath)) {
        candidateArrays.push({ keyPath, arr: node });
      }
      return;
    }
    if (typeof node === 'object') {
      for (const [k, val] of Object.entries(node)) {
        if (skipKeyRe.test(k)) continue;
        if (Array.isArray(val) || (val && typeof val === 'object')) {
          collect(val, keyPath ? `${keyPath}.${k}` : k, depth + 1);
        }
      }
    }
  };
  collect(json, '', 0);

  // 將所有合法的 Forward P/E 候選序列依「舊→新／優先權低→高」合併（解決 weekly 歷史停在 2026-08、daily 只從 2026-08 開始的問題）
  const scored = [];
  for (const { keyPath, arr } of candidateArrays) {
    const parsed = arr.map(toPoint).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
    if (parsed.length === 0) continue;
    const latestDate = parsed[parsed.length - 1].date;
    const isFwdPreferred = /forward|fwd|daily/i.test(keyPath) ? 1 : 0;
    scored.push({ keyPath, latestDate, isFwdPreferred, len: parsed.length, parsed });
  }
  if (scored.length > 0) {
    // 優先權低的先寫入，優先權高且日期較新的後寫入覆蓋重疊日期
    scored.sort((a, b) =>
      a.latestDate.localeCompare(b.latestDate) ||
      (a.isFwdPreferred - b.isFwdPreferred) ||
      (a.len - b.len)
    );
    const mergedByDate = new Map();
    for (const s of scored) {
      for (const pt of s.parsed) {
        mergedByDate.set(pt.date, pt.value);
      }
    }
    return Array.from(mergedByDate.entries())
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  // 若為單一物件格式（例如 _latest.json）
  if (json && typeof json === 'object') {
    const findDirect = (node, keyHint = '') => {
      if (!node || typeof node !== 'object') return null;
      const directVal = Number.parseFloat(node.forward_pe ?? node.forwardPe ?? node.fwd_pe ?? node.current ?? (keyHint.includes('forward') ? node.value : undefined));
      if (Number.isFinite(directVal) && directVal >= 5 && directVal <= 80) {
        const dt = String(node.date ?? node.asOf ?? node.updated ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
        return [{ date: /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : new Date().toISOString().slice(0, 10), value: Number(directVal.toFixed(2)) }];
      }
      for (const [k, v] of Object.entries(node)) {
        if (/forward[-_]?pe/i.test(k) && v && typeof v === 'object') {
          const hit = findDirect(v, 'forward');
          if (hit) return hit;
        }
      }
      return null;
    };
    const direct = findDirect(json);
    if (direct) return direct;
  }
  return [];
}

async function fetchTextWithTimeout(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'market-data-feed/1.0 (+public-macro-only)' },
      signal: ctrl.signal
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 12000) {
  const text = await fetchTextWithTimeout(url, timeoutMs);
  return JSON.parse(text);
}

async function fetchFred(seriesId, apiKey, limit = 120) {
  let apiErr = null;
  if (apiKey) {
    try {
      const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(seriesId)}&api_key=${encodeURIComponent(apiKey)}&file_type=json&sort_order=desc&limit=${limit}`;
      const json = await fetchJsonWithTimeout(url);
      if (Array.isArray(json?.observations) && json.observations.length > 0) {
        return { obs: json.observations, provider: `FRED:${seriesId}` };
      }
    } catch (err) {
      apiErr = err;
    }
  }
  // 官方免金鑰公開 CSV 端點（FRED 圖表右上角 Download CSV 同源）
  const csvUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`;
  try {
    const csv = await fetchTextWithTimeout(csvUrl, 15000);
    const parsed = parseFredCsv(csv);
    if (parsed.length > 0) {
      return { obs: parsed.slice(0, Math.max(limit, 120)), provider: `FRED-CSV:${seriesId}` };
    }
    throw new Error('CSV 無有效列');
  } catch (csvErr) {
    throw new Error(apiErr ? `${apiErr.message} / CSV: ${csvErr.message}` : csvErr.message);
  }
}

async function fetchForwardPe() {
  const endpoints = [
    'https://historyofmarket.com/api/sp500/forward-pe.json',
    'https://historyofmarket.com/api/_latest.json'
  ];
  const errs = [];
  for (const url of endpoints) {
    try {
      const json = await fetchJsonWithTimeout(url);
      const parsed = extractForwardPePoints(json);
      if (parsed.length > 0) {
        const latest = parsed[parsed.length - 1];
        return {
          value: latest.value,
          date: latest.date,
          history: parsed.length >= 2 ? aggregateMonthlyLatest(parsed, 18) : [],
          provider: url.includes('_latest') ? 'historyofmarket:_latest' : 'historyofmarket'
        };
      }
      const keys = json && typeof json === 'object' ? Object.keys(json).slice(0, 12).join(',') : typeof json;
      errs.push(`${url.split('/').pop()} keys=[${keys}]`);
    } catch (err) {
      errs.push(`${url.split('/').pop()}: ${err.message}`);
    }
  }
  throw new Error(`Forward P/E JSON 格式無法辨識 (${errs.join(' | ')})`);
}

async function fetchYahooAdjHistory(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
  const json = await fetchJsonWithTimeout(url);
  const res0 = json?.chart?.result?.[0];
  const ts = res0?.timestamp;
  const adj = res0?.indicators?.adjclose?.[0]?.adjclose;
  if (!Array.isArray(ts) || !Array.isArray(adj)) {
    throw new Error(`Yahoo ${symbol} 無 adjclose 資料`);
  }
  const rows = [];
  for (let i = 0; i < ts.length; i++) {
    const close = Number(adj[i]);
    if (Number.isFinite(close) && close > 0) {
      rows.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), close });
    }
  }
  return rows;
}

export function formatDateInTimeZone(ms, timeZone = 'UTC') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function extractQuoteFromYahooChart(json, meta) {
  const res0 = json?.chart?.result?.[0];
  const ts = res0?.timestamp;
  const closes = res0?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(ts) || !Array.isArray(closes)) return null;
  const tz = res0?.meta?.exchangeTimezoneName
    || (meta?.market === 'US' ? 'America/New_York' : (meta?.market === 'TW' ? 'Asia/Taipei' : 'UTC'));
  const pts = [];
  for (let i = 0; i < ts.length; i++) {
    const px = Number(closes[i]);
    if (Number.isFinite(px) && px > 0) {
      pts.push({ date: formatDateInTimeZone(ts[i] * 1000, tz), close: px });
    }
  }
  if (pts.length === 0) return null;
  // 去重同一日期（保留最後一筆）
  const byDate = new Map();
  for (const p of pts) byDate.set(p.date, p.close);
  const daily = Array.from(byDate.entries()).map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
  const last = daily[daily.length - 1];
  const regPx = Number(res0?.meta?.regularMarketPrice);
  const regTs = Number(res0?.meta?.regularMarketTime);
  const regDate = Number.isFinite(regTs) && regTs > 0 ? formatDateInTimeZone(regTs * 1000, tz) : last.date;
  const price = Number.isFinite(regPx) && regPx > 0 ? regPx : last.close;
  const prevClose = regDate > last.date
    ? last.close
    : (daily.length >= 2 ? daily[daily.length - 2].close : (Number(res0?.meta?.chartPreviousClose) || price));
  const change = Number((price - prevClose).toFixed(4));
  const changePct = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;
  return {
    symbol: meta.symbol,
    name: meta.name,
    market: meta.market,
    currency: meta.currency,
    price: Number(price.toFixed(2)),
    prevClose: Number(prevClose.toFixed(2)),
    change: Number(change.toFixed(2)),
    changePct,
    date: regDate >= last.date ? regDate : last.date,
    status: 'ok'
  };
}

async function fetchYahooQuoteSnapshot(meta) {
  const candidates = [meta.yahooSymbol];
  if (meta.market === 'TW') {
    if (meta.yahooSymbol.endsWith('.TW')) candidates.push(meta.yahooSymbol.replace(/\.TW$/, '.TWO'));
    else if (meta.yahooSymbol.endsWith('.TWO')) candidates.push(meta.yahooSymbol.replace(/\.TWO$/, '.TW'));
  }
  const errs = [];
  for (const sym of candidates) {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=10d&interval=1d`;
      const json = await fetchJsonWithTimeout(url);
      const q = extractQuoteFromYahooChart(json, { ...meta, yahooSymbol: sym });
      if (q) return q;
      errs.push(`${sym}: 無有效報價`);
    } catch (err) {
      errs.push(`${sym}: ${err.message}`);
    }
  }
  throw new Error(`Yahoo ${candidates.join('/')} 皆無有效報價 (${errs.join(' | ')})`);
}

async function loadPreviousSnapshot() {
  try {
    const txt = await fs.readFile(OUT_PATH, 'utf8');
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

async function main() {
  const fredKey = (process.env.FRED_API_KEY || '').trim();
  const prev = await loadPreviousSnapshot();
  const prevInd = prev?.indicators || {};
  const warnings = [];
  const indicators = {};

  const applyWithGuard = (key, candidate, fallbackError = null) => {
    const rule = GUARDRAILS[key];
    const oldItem = prevInd[key];
    if (!candidate) {
      const preserved = oldItem ? { ...oldItem, status: 'stale', error: fallbackError || '抓取失敗，保留前次有效值' } : {
        value: null, date: null, unit: rule.unit, freq: rule.freq, provider: rule.provider, status: 'error', history: [], error: fallbackError || '抓取失敗'
      };
      warnings.push(`${key}: ${preserved.error}`);
      indicators[key] = preserved;
      return;
    }
    const check = validateIndicatorValue(key, candidate.value, oldItem?.value ?? null, candidate.date);
    if (!check.ok) {
      const reason = `防呆攔截：${check.reason}`;
      warnings.push(`${key}: ${reason}`);
      indicators[key] = oldItem
        ? { ...oldItem, status: 'blocked', error: reason }
        : { value: null, date: null, unit: rule.unit, freq: rule.freq, provider: candidate.provider || rule.provider, status: 'blocked', history: [], error: reason };
      return;
    }
    if (check.warnings?.length) warnings.push(...check.warnings.map(w => `${key}: ${w}`));
    indicators[key] = {
      value: candidate.value,
      date: candidate.date,
      unit: rule.unit,
      freq: rule.freq,
      provider: candidate.provider || rule.provider,
      status: check.status,
      ...(candidate.max3m !== undefined ? { max3m: candidate.max3m } : {}),
      history: Array.isArray(candidate.history) && candidate.history.length > 0 ? candidate.history : (oldItem?.history || []),
      error: check.status === 'stale' ? check.reason : null
    };
  };

  const fredJobs = [
    { key: 'icsa',    id: 'ICSA',    limit: 120, mode: 'max' },
    { key: 'indpro',  id: 'INDPRO',  limit: 40,  mode: 'yoy' },
    { key: 'rsafs',   id: 'RSAFS',   limit: 40,  mode: 'yoy' },
    { key: 'unrate',  id: 'UNRATE',  limit: 30,  mode: 'latest' },
    { key: 't10y2y',  id: 'T10Y2Y',  limit: 520, mode: 'max' },
    { key: 'stlfsi4', id: 'STLFSI4', limit: 120, mode: 'max' },
    { key: 'vix',     id: 'VIXCLS',  limit: 420, mode: 'max', withMax3m: true }
  ];
  const macroSeries = { hyObs: [], indproYoY: [], rsafsYoY: [], t10y2yObs: [], stlfsi4Raw: [] };
  for (const j of fredJobs) {
    try {
      const { obs: raw, provider } = await fetchFred(j.id, fredKey, j.limit);
      if (j.mode === 'yoy') {
        const yoy = calcStrictYoYSeries(raw);
        if (yoy.length === 0) throw new Error('YoY 配對不足 13 個月');
        if (j.key === 'indpro') macroSeries.indproYoY = yoy.map(r => ({ date: r.date, value: r.value }));
        if (j.key === 'rsafs') macroSeries.rsafsYoY = yoy.map(r => ({ date: r.date, value: r.value }));
        const latest = yoy[yoy.length - 1];
        applyWithGuard(j.key, {
          value: latest.value,
          date: latest.date,
          provider,
          history: yoy.slice(-18).map(r => ({ date: r.ym, value: r.value }))
        });
      } else {
        const validDesc = filterValidObs(raw);
        if (validDesc.length === 0) throw new Error('無有效觀察值');
        if (j.key === 't10y2y') macroSeries.t10y2yObs = validDesc;
        if (j.key === 'stlfsi4') macroSeries.stlfsi4Raw = raw;
        const latest = validDesc[0];
        const hist = j.mode === 'max' ? aggregateMonthlyMaxWithLatest(raw, 18) : aggregateMonthlyLatest(raw, 18);
        applyWithGuard(j.key, {
          value: j.key === 'icsa' ? Math.round(latest.value) : Number(latest.value.toFixed(2)),
          date: latest.date,
          provider,
          max3m: j.withMax3m ? computeMaxInLastDays(raw, 90) : undefined,
          history: hist
        });
      }
    } catch (err) {
      applyWithGuard(j.key, null, String(err.message || err));
    }
  }

  // Forward P/E（僅接受真實 Forward P/E，禁用 Trailing P/E 或股價推算頂替）
  try {
    const pe = await fetchForwardPe();
    applyWithGuard('fwdpe', pe);
  } catch (err) {
    applyWithGuard('fwdpe', null, String(err.message || err));
  }

  // 高收益債利差（支援 FRED API 與官方公開 CSV 備援，抓 520 日以支援近一年回推）
  let hySpread = prev?.cycleRotation?.hySpread || { value: null, prev: null, date: null, status: 'error', error: '尚無資料' };
  try {
    const { obs: rawHy } = await fetchFred('BAMLH0A0HYM2', fredKey, 520);
    const validHy = filterValidObs(rawHy);
    macroSeries.hyObs = validHy;
    if (validHy.length >= 2) {
      const check = validateIndicatorValue('hySpread', validHy[0].value, hySpread.value, validHy[0].date);
      if (check.ok) {
        hySpread = {
          value: Number(validHy[0].value.toFixed(2)),
          prev: Number(validHy[Math.min(20, validHy.length - 1)].value.toFixed(2)),
          date: validHy[0].date,
          status: check.status,
          error: check.status === 'stale' ? check.reason : null
        };
      } else {
        warnings.push(`hySpread: 防呆攔截 ${check.reason}`);
        hySpread = { ...hySpread, status: 'blocked', error: check.reason };
      }
    }
  } catch (err) {
    warnings.push(`hySpread: ${err.message || err}`);
    hySpread = { ...hySpread, status: 'stale', error: String(err.message || err) };
  }

  // 因子 ETF 含息報酬（Yahoo Finance adjclose，強制共同日期對齊）
  let cycleRotation = prev?.cycleRotation || { asOfDate: null, baseDate3m: null, baseDate6m: null, priceBasis: 'adjclose', hySpread, etfs: [] };
  cycleRotation.hySpread = hySpread;
  try {
    const spyRows = await fetchYahooAdjHistory('SPY');
    const etfRowsMap = {};
    for (const sym of FACTOR_COMPONENT_SYMBOLS) {
      try {
        etfRowsMap[sym] = await fetchYahooAdjHistory(sym);
      } catch (err) {
        warnings.push(`ETF ${sym}: ${err.message || err}`);
        etfRowsMap[sym] = [];
      }
    }
    const aligned = alignAndComputeExcessReturns(spyRows, etfRowsMap);
    if (aligned) {
      const history = alignAndComputeCycleHistory(spyRows, etfRowsMap, macroSeries, 4);
      const latestPt = history[history.length - 1] || null;
      cycleRotation = {
        ...aligned,
        ruleVersion: 'v4-smooth-composite-factor',
        hySpread,
        macroClock: latestPt ? {
          level: latestPt.macroLevel,
          momentum: latestPt.macroMomentum,
          phase: latestPt.macroPhase || latestPt.leaderPhase,
          zh: latestPt.macroZh || latestPt.leaderZh,
          rsafs: latestPt.macro?.rsafs ?? null,
          indpro: latestPt.macro?.indpro ?? null,
          t10y2y: latestPt.macro?.t10y2y ?? null,
          hy: latestPt.macro?.hy ?? null,
          factorLeader: latestPt.factorLeader,
          factorLeaderZh: latestPt.factorLeaderZh
        } : null,
        history
      };
    } else {
      warnings.push('ETF 共同交易日對齊失敗，保留前次有效輪動資料');
    }
  } catch (err) {
    warnings.push(`SPY 歷史抓取失敗：${err.message || err}`);
  }

  // 公開參考報價清單（股票與 ETF 參考市價與當日漲跌幅；絕不含任何個人股數、成本、現金或負債）
  const prevQuotesMap = new Map((prev?.quotes || []).map(q => [q.symbol, q]));
  const quotes = [];
  for (const meta of PUBLIC_WATCHLIST) {
    try {
      const q = await fetchYahooQuoteSnapshot(meta);
      quotes.push(q);
    } catch (err) {
      warnings.push(`Quote ${meta.symbol}: ${err.message || err}`);
      const oldQ = prevQuotesMap.get(meta.symbol);
      quotes.push(oldQ
        ? { ...oldQ, status: 'stale' }
        : { symbol: meta.symbol, name: meta.name, market: meta.market, currency: meta.currency, price: null, prevClose: null, change: null, changePct: null, date: null, status: 'error' }
      );
    }
  }

  let fxUsdTwd = prev?.fxUsdTwd || null;
  try {
    const fxJson = await fetchJsonWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/USDTWD%3DX?range=5d&interval=1d');
    const fxQ = extractQuoteFromYahooChart(fxJson, { symbol: 'USDTWD', name: 'USD/TWD', market: 'FX', currency: 'TWD' });
    if (fxQ && fxQ.price > 20 && fxQ.price < 45) {
      fxUsdTwd = { rate: Number(fxQ.price.toFixed(3)), changePct: fxQ.changePct, date: fxQ.date };
    }
  } catch (err) {
    warnings.push(`FX USDTWD: ${err.message || err}`);
  }

  // 獨立資金流動性寬鬆度評分（WALCL, WTREGEN, RRPONTSYD, SOFR, IORB + 重用 STLFSI4 & HY）
  let liquidityRisk = prev?.liquidityRisk || null;
  try {
    const liqJobs = [
      { key: 'walcl',     id: 'WALCL',     limit: 70 },
      { key: 'wtregen',   id: 'WTREGEN',   limit: 70 },
      { key: 'rrpontsyd', id: 'RRPONTSYD', limit: 360 },
      { key: 'sofr',      id: 'SOFR',      limit: 120 },
      { key: 'iorb',      id: 'IORB',      limit: 120 }
    ];
    const liqRaw = {};
    for (const lj of liqJobs) {
      try {
        const { obs } = await fetchFred(lj.id, fredKey, lj.limit);
        const valid = filterValidObs(obs);
        if (valid.length === 0) throw new Error('無有效觀察值');
        const check = validateIndicatorValue(lj.key, valid[0].value, null, valid[0].date);
        if (!check.ok) throw new Error(`防呆攔截：${check.reason}`);
        liqRaw[lj.key] = obs;
      } catch (err) {
        warnings.push(`liquidity:${lj.key}: ${err.message || err}`);
        liqRaw[lj.key] = [];
      }
    }
    const netLiq = computeFedNetLiquiditySeries(liqRaw.walcl, liqRaw.wtregen, liqRaw.rrpontsyd);
    const sofrIorb = computeSofrIorbSpread(liqRaw.sofr, liqRaw.iorb);
    const stWeekly = computeWeeklyTrendMeta(macroSeries.stlfsi4Raw, 4, 26);
    const stlfsi4ForLiq = indicators.stlfsi4
      ? {
          ...indicators.stlfsi4,
          chg4w: stWeekly?.chg4w ?? prev?.liquidityRisk?.stlfsi4?.chg4w ?? null,
          history: stWeekly?.history?.length ? stWeekly.history : (prev?.liquidityRisk?.stlfsi4?.history || [])
        }
      : null;
    const hyTrend = computeHySpreadTrendMeta(macroSeries.hyObs, 60);
    const hyForLiq = hySpread
      ? {
          ...hySpread,
          min60d: hyTrend?.min60d ?? prev?.liquidityRisk?.hySpread?.min60d ?? null,
          max60d: hyTrend?.max60d ?? prev?.liquidityRisk?.hySpread?.max60d ?? null,
          history: hyTrend?.history?.length ? hyTrend.history : (prev?.liquidityRisk?.hySpread?.history || [])
        }
      : null;
    liquidityRisk = evaluateLiquidityRisk({
      netLiq,
      sofrIorb,
      stlfsi4: stlfsi4ForLiq,
      hySpread: hyForLiq
    });
    if (liquidityRisk.validCount === 0 && prev?.liquidityRisk?.score !== undefined) {
      warnings.push('liquidityRisk: 本次無有效流動性資料，保留前次快照');
      liquidityRisk = prev.liquidityRisk;
    }
  } catch (err) {
    warnings.push(`liquidityRisk: ${err.message || err}`);
  }

  const tacticalMonitor = await buildTacticalMonitor(indicators, warnings, prev?.tacticalMonitor || null);

  // 正交四維衰退階段狀態機（Model E：去共線性，與估值居高思危分離）
  let recessionRegime = prev?.recessionRegime || null;
  try {
    const recFetch = async (id, limit) => {
      try {
        const { obs } = await fetchFred(id, fredKey, limit);
        return filterValidObs(obs);
      } catch (err) {
        warnings.push(`recession:${id}: ${err.message || err}`);
        return [];
      }
    };
    const [sahmObs, clfObs, t10y3mObs, nfciObs, permitObs, baaObs, icsaFullObs, indproFullObs] = await Promise.all([
      recFetch('SAHMREALTIME', 12),
      recFetch('CLF16OV', 36),
      recFetch('T10Y3M', 480),
      recFetch('NFCI', 30),
      recFetch('PERMIT', 30),
      recFetch('BAA10Y', 1200),
      recFetch('ICSA', 90),
      recFetch('INDPRO', 24)
    ]);

    // 1) T10Y3M 倒掛狀態機（以各月底最後收盤判定近 18 個月倒掛月數，與回測邏輯完全一致）
    let t10y3mVal = null, t10y3mDate = null, invMonths18 = 0;
    if (t10y3mObs.length) {
      t10y3mVal = Number(t10y3mObs[0].value.toFixed(2));
      t10y3mDate = t10y3mObs[0].date;
      const byYmLast = new Map();
      for (const r of t10y3mObs) {
        const ym = r.date.slice(0, 7);
        if (!byYmLast.has(ym)) byYmLast.set(ym, r.value); // t10y3mObs 為降冪，首筆即月底最後值
      }
      const recentYms = Array.from(byYmLast.keys()).sort().slice(-18);
      invMonths18 = recentYms.filter(ym => byYmLast.get(ym) < 0).length;
    }

    // 2) Sahm Rule
    const sahmVal = sahmObs.length ? Number(sahmObs[0].value.toFixed(2)) : null;
    const sahmDate = sahmObs.length ? sahmObs[0].date : null;

    // 3) ICSA / CLF16OV 標準化 YoY%
    let icsaNormYoy = null, icsaNormDate = null;
    if (icsaFullObs.length >= 50 && clfObs.length >= 13) {
      const icsaByYm = new Map();
      for (const r of icsaFullObs) {
        const ym = r.date.slice(0, 7);
        if (!icsaByYm.has(ym)) icsaByYm.set(ym, []);
        icsaByYm.get(ym).push(r.value);
      }
      const clfByYm = new Map(clfObs.map(r => [r.date.slice(0, 7), r.value]));
      const yms = Array.from(icsaByYm.keys()).sort();
      const latestYm = yms[yms.length - 1];
      const [ly, lm] = latestYm.split('-').map(Number);
      const prevYm = new Date(Date.UTC(ly - 1, lm - 1, 1)).toISOString().slice(0, 7);
      const curArr = icsaByYm.get(latestYm)?.slice(0, 4) || [];
      const prevArr = icsaByYm.get(prevYm)?.slice(0, 4) || [];
      const curLf = clfByYm.get(latestYm) || clfObs[0]?.value;
      const prevLf = clfByYm.get(prevYm) || curLf;
      if (curArr.length && prevArr.length && curLf > 0 && prevLf > 0) {
        const curMean = curArr.reduce((a, b) => a + b, 0) / curArr.length;
        const prevMean = prevArr.reduce((a, b) => a + b, 0) / prevArr.length;
        const curNorm = curMean / curLf;
        const prevNorm = prevMean / prevLf;
        icsaNormYoy = Number((((curNorm / prevNorm) - 1) * 100).toFixed(2));
        icsaNormDate = icsaFullObs[0].date;
      }
    }

    // 4) INDPRO 3M 年化動能
    let indpro3mAnn = null, indpro3mDate = null;
    if (indproFullObs.length >= 4) {
      const sorted = [...indproFullObs].sort((a, b) => a.date.localeCompare(b.date));
      const cur = sorted[sorted.length - 1];
      const p3 = sorted[sorted.length - 4];
      if (p3.value > 0) {
        indpro3mAnn = Number((((cur.value / p3.value) ** 4 - 1) * 100).toFixed(2));
        indpro3mDate = cur.date;
      }
    }

    // 5) PERMIT YoY%
    let permitYoy = null, permitDate = null;
    if (permitObs.length >= 13) {
      const pYoy = calcStrictYoYSeries(permitObs);
      if (pYoy.length) {
        permitYoy = pYoy[pYoy.length - 1].value;
        permitDate = pYoy[pYoy.length - 1].date;
      }
    }

    // 6) BAA10Y 水準分位（以近 5 年樣本滾動）與 3M 走闊速度
    let baaVal = null, baaDate = null, baaDelta3m = null, baaPct = null;
    if (baaObs.length >= 65) {
      baaVal = Number(baaObs[0].value.toFixed(2));
      baaDate = baaObs[0].date;
      const baa3m = baaObs[Math.min(63, baaObs.length - 1)].value;
      baaDelta3m = Number((baaVal - baa3m).toFixed(2));
      const vals = baaObs.map(o => o.value);
      baaPct = Number(((vals.filter(v => v <= baaVal).length / vals.length) * 100).toFixed(1));
    }

    // 7) NFCI
    const nfciVal = nfciObs.length ? Number(nfciObs[0].value.toFixed(3)) : null;
    const nfciDate = nfciObs.length ? nfciObs[0].date : null;

    // 8) SPY 200 日均線趨勢閘門（±2% 緩衝帶 ＋ 連續 5 個交易日確認，避免盤整期來回洗盤）與因子主導
    let spyClose = null, spySma200 = null, spyGapPct = null, spyBelow200Days = 0, belowSma200Raw = false, belowSma200 = false;
    try {
      const spyHist = await fetchYahooAdjHistory('SPY');
      if (spyHist.length >= 200) {
        const sortedSpy = [...spyHist].sort((a, b) => a.date.localeCompare(b.date));
        spyClose = Number(sortedSpy[sortedSpy.length - 1].close.toFixed(2));
        const tail200 = sortedSpy.slice(-200).map(r => r.close);
        spySma200 = Number((tail200.reduce((a, b) => a + b, 0) / 200).toFixed(2));
        spyGapPct = Number((((spyClose / spySma200) - 1) * 100).toFixed(2));
        belowSma200Raw = spyClose < spySma200;
        for (let k = sortedSpy.length - 1; k >= Math.max(199, sortedSpy.length - 5); k--) {
          const win = sortedSpy.slice(k - 199, k + 1).map(r => r.close);
          const ma = win.reduce((a, b) => a + b, 0) / 200;
          if (sortedSpy[k].close < ma * 0.98) spyBelow200Days++;
          else break;
        }
        const prevConfirmed = Boolean(prev?.recessionRegime?.dimensions?.d4Factor?.trendGateMode === '200ma-2pct-5d' && prev?.recessionRegime?.dimensions?.d4Factor?.belowSma200);
        belowSma200 = prevConfirmed
          ? spyClose <= spySma200 * 1.02
          : spyBelow200Days >= 5;
      }
    } catch (err) {
      warnings.push(`recession:SPY200: ${err.message || err}`);
    }

    const factorLeader = cycleRotation?.macroClock?.factorLeader || null;
    const sofrBps = Number.isFinite(Number(liquidityRisk?.sofrIorb?.median5dBps))
      ? Number(liquidityRisk.sofrIorb.median5dBps)
      : null;

    recessionRegime = evaluateRecessionRegime({
      sahm: sahmVal, sahmDate,
      t10y3m: t10y3mVal, t10y3mDate, invMonths18,
      icsaNormYoy, icsaNormDate,
      indpro3mAnn, indpro3mDate,
      permitYoy, permitDate,
      baa10y: baaVal, baaDate, baaDelta3m, baaPct,
      nfci: nfciVal, nfciDate,
      hySpread: Number.isFinite(Number(hySpread?.value)) ? Number(hySpread.value) : null,
      stlfsi4: Number.isFinite(Number(indicators.stlfsi4?.value)) ? Number(indicators.stlfsi4.value) : null,
      sofrIorbBps: sofrBps,
      spyClose, spySma200, belowSma200, belowSma200Raw, spyGapPct, spyBelow200Days,
      trendGateMode: '200ma-2pct-5d',
      factorLeader,
      prevRegime: prev?.recessionRegime || null
    });
  } catch (err) {
    warnings.push(`recessionRegime: ${err.message || err}`);
  }

  const mainKeys = ['icsa', 'indpro', 'rsafs', 'unrate', 't10y2y', 'stlfsi4', 'vix', 'fwdpe'];
  const okCount = mainKeys.filter(k => indicators[k]?.status === 'ok').length;

  const output = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: 'github-actions',
    publicDataOnly: true,
    indicators,
    liquidityRisk,
    recessionRegime,
    cycleRotation,
    tacticalMonitor,
    fxUsdTwd,
    quotes,
    health: {
      okCount,
      totalCount: mainKeys.length,
      warnings
    }
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Done. ok=${okCount}/${mainKeys.length}, warnings=${warnings.length}`);
  if (warnings.length > 0) {
    for (const w of warnings) console.warn(`WARN: ${w}`);
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
