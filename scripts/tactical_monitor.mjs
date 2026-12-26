/**
 * Daily S&P 500 技術指標加碼策略、台美大盤估值 (含 YYYYMMDD 更新日) 與雙景氣月 K 線資料計算模組
 * 純 Node.js 20+ 零外部套件，嚴格僅處理公開市場數據，抓不到時誠實回傳 null，絕不自填假數字。
 */
import zlib from 'node:zlib';

export const TACTICAL_PARAMS = {
  minDrawdownPct: 8.0,
  drawdownHighWindow: 30,
  drawdownHighAltWindow: 60,
  vixPanicThreshold: 30.0,
  vixLookbackDays: 15,
  vixCoolingDropPct: 15.0,
  rsiOversoldThreshold: 30.0,
  rsiReboundThreshold: 38.0,
  rsiLookbackDays: 60,
  rsiSignalValidityDays: 25,
  minCooldownDays: 45
};

const HTTP_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
};

async function fetchBufWithTimeout(url, timeoutMs = 15000, extraHeaders = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { ...HTTP_HEADERS, ...extraHeaders }, signal: ctrl.signal });
    const ab = await res.arrayBuffer();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(ab);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url, timeoutMs = 15000, extraHeaders = {}) {
  const buf = await fetchBufWithTimeout(url, timeoutMs, extraHeaders);
  return buf.toString('utf8');
}

async function fetchJson(url, timeoutMs = 15000, extraHeaders = {}) {
  return JSON.parse(await fetchText(url, timeoutMs, extraHeaders));
}

// ===== 1. S&P 500 & VIX 技術指標加碼策略（與 sp500_monitor.py 口徑 100% 一致） =====
export function calcRollingMaxDrawdown(highs, closes, window) {
  const n = closes.length;
  const out = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - window + 1);
    let peak = -Infinity;
    let maxDd = -Infinity;
    let valid = false;
    for (let j = start; j <= i; j++) {
      const h = highs[j];
      const c = closes[j];
      if (!Number.isFinite(h) || !Number.isFinite(c) || h <= 0) continue;
      valid = true;
      if (h > peak) peak = h;
      const dd = ((peak - c) / peak) * 100.0;
      if (dd > maxDd) maxDd = dd;
    }
    out[i] = valid && Number.isFinite(maxDd) ? maxDd : null;
  }
  return out;
}

export function calcSma(values, window) {
  const n = values.length;
  const out = new Array(n).fill(null);
  let sum = 0;
  let validCnt = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (Number.isFinite(v)) { sum += v; validCnt++; }
    if (i >= window) {
      const old = values[i - window];
      if (Number.isFinite(old)) { sum -= old; validCnt--; }
    }
    if (i >= window - 1 && validCnt === window) {
      out[i] = sum / window;
    }
  }
  return out;
}

export function calcSimpleRsi14(closes, window = 14) {
  // 比照 sp500_monitor.py：gain/loss 採用 14 日簡單移動平均
  const n = closes.length;
  const gains = new Array(n).fill(0);
  const losses = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains[i] = diff;
    else if (diff < 0) losses[i] = -diff;
  }
  const out = new Array(n).fill(null);
  for (let i = window; i < n; i++) {
    let gSum = 0;
    let lSum = 0;
    for (let j = i - window + 1; j <= i; j++) {
      gSum += gains[j];
      lSum += losses[j];
    }
    const avgG = gSum / window;
    const avgL = lSum / window;
    if (avgL === 0) out[i] = avgG === 0 ? 50 : 100;
    else {
      const rs = avgG / avgL;
      out[i] = 100 - (100 / (1 + rs));
    }
  }
  return out;
}

export function calcDaysSinceOversold(rsiArr, threshold = TACTICAL_PARAMS.rsiOversoldThreshold) {
  const n = rsiArr.length;
  const out = new Array(n).fill(null);
  let lastIdx = null;
  for (let i = 0; i < n; i++) {
    const v = rsiArr[i];
    if (Number.isFinite(v) && v <= threshold) lastIdx = i;
    out[i] = lastIdx !== null ? (i - lastIdx) : null;
  }
  return out;
}

export function evaluateTacticalStrategy(gspcRowsAsc, vixRowsAsc) {
  if (!Array.isArray(gspcRowsAsc) || gspcRowsAsc.length < 60) {
    throw new Error('S&P 500 歷史資料不足');
  }
  const p = TACTICAL_PARAMS;
  const rows = [...gspcRowsAsc].sort((a, b) => a.date.localeCompare(b.date));
  const vixSorted = [...(vixRowsAsc || [])].sort((a, b) => a.date.localeCompare(b.date));
  const n = rows.length;

  // VIX 對齊（ffill）
  const vixClose = new Array(n).fill(null);
  const vixHigh = new Array(n).fill(null);
  let vi = 0;
  let lastVix = null;
  for (let i = 0; i < n; i++) {
    const dt = rows[i].date;
    while (vi < vixSorted.length && vixSorted[vi].date <= dt) {
      lastVix = vixSorted[vi];
      vi++;
    }
    if (lastVix) {
      vixClose[i] = lastVix.close;
      vixHigh[i] = Number.isFinite(lastVix.high) ? lastVix.high : lastVix.close;
    }
  }

  const closes = rows.map(r => r.close);
  const highs = rows.map(r => r.high);
  const ma20 = calcSma(closes, 20);
  const ma50 = calcSma(closes, 50);
  const ma200 = calcSma(closes, 200);
  const rsi = calcSimpleRsi14(closes, 14);
  const daysSinceOs = calcDaysSinceOversold(rsi, p.rsiOversoldThreshold);
  const maxDd30 = calcRollingMaxDrawdown(highs, closes, p.drawdownHighWindow);
  const maxDd60 = calcRollingMaxDrawdown(highs, closes, p.drawdownHighAltWindow);

  // 當前高點回撤
  const curDd30 = new Array(n).fill(null);
  const curDd60 = new Array(n).fill(null);
  const rsiMin60 = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    let h30 = -Infinity;
    for (let j = Math.max(0, i - p.drawdownHighWindow + 1); j <= i; j++) h30 = Math.max(h30, highs[j]);
    curDd30[i] = h30 > 0 ? ((h30 - closes[i]) / h30) * 100.0 : null;

    let h60 = -Infinity;
    for (let j = Math.max(0, i - p.drawdownHighAltWindow + 1); j <= i; j++) h60 = Math.max(h60, highs[j]);
    curDd60[i] = h60 > 0 ? ((h60 - closes[i]) / h60) * 100.0 : null;

    let rMin = Infinity;
    for (let j = Math.max(0, i - p.rsiLookbackDays + 1); j <= i; j++) {
      if (Number.isFinite(rsi[j]) && rsi[j] < rMin) rMin = rsi[j];
    }
    rsiMin60[i] = Number.isFinite(rMin) ? rMin : null;
  }

  // VIX MA5 & 15日高點 & Cooling 判定（於自身 VIX 序列計算再 ffill）
  const vixN = vixSorted.length;
  const vixRawC = vixSorted.map(r => r.close);
  const vixRawH = vixSorted.map(r => Number.isFinite(r.high) ? r.high : r.close);
  const vixMa5Raw = calcSma(vixRawC, 5);
  const vixComputed = vixSorted.map((r, i) => {
    let h15 = -Infinity;
    for (let j = Math.max(0, i - p.vixLookbackDays + 1); j <= i; j++) {
      if (Number.isFinite(vixRawH[j]) && vixRawH[j] > h15) h15 = vixRawH[j];
    }
    const dropPct = h15 > 0 ? ((h15 - r.close) / h15) * 100.0 : 0;
    const wasHigh = h15 >= p.vixPanicThreshold;
    const ma5v = vixMa5Raw[i];
    const cooling = wasHigh && dropPct >= p.vixCoolingDropPct && ((Number.isFinite(ma5v) && r.close < ma5v) || r.close <= 28.5);
    return { date: r.date, close: r.close, high15: h15, dropPct, cooling };
  });

  const vixHigh15 = new Array(n).fill(null);
  const vixDropPct = new Array(n).fill(null);
  const vixCooling = new Array(n).fill(false);
  let vci = 0;
  let lastVc = null;
  for (let i = 0; i < n; i++) {
    const dt = rows[i].date;
    while (vci < vixComputed.length && vixComputed[vci].date <= dt) {
      lastVc = vixComputed[vci];
      vci++;
    }
    if (lastVc) {
      vixHigh15[i] = lastVc.high15;
      vixDropPct[i] = lastVc.dropPct;
      vixCooling[i] = lastVc.cooling;
    }
  }

  // 兩波四批年度資金狀態機
  const signals = new Array(n).fill(0);
  const batchCnArr = new Array(n).fill('');
  const batchEnArr = new Array(n).fill('');
  let currentYear = null;
  let usedCapitalPct = 0;
  let lastWaveIdx = -999;
  let triggerHistory = [];
  const allTradesHistory = [];

  for (let i = 0; i < n; i++) {
    const dt = rows[i].date;
    const yr = Number(dt.slice(0, 4));
    if (yr !== currentYear) {
      currentYear = yr;
      usedCapitalPct = 0;
      lastWaveIdx = -999;
      triggerHistory = [];
    }
    if (usedCapitalPct >= 100) continue;

    const c1 = Number.isFinite(maxDd30[i]) && maxDd30[i] >= p.minDrawdownPct;
    const c2 = Boolean(vixCooling[i]);
    const c3 = Number.isFinite(ma20[i]) && closes[i] > ma20[i];
    const dOs = daysSinceOs[i];
    const c4 = Number.isFinite(dOs) && dOs <= p.rsiSignalValidityDays && Number.isFinite(rsi[i]) && rsi[i] >= p.rsiReboundThreshold;
    const met = Number(c1) + Number(c2) + Number(c3) + Number(c4);
    const dtSlash = dt.replaceAll('-', '/');

    let rec = null;
    if (usedCapitalPct === 0 && met >= 3 && c1) {
      rec = { batchCn: '第1波【先鋒加碼 25%】', batchEn: 'W1 Probe (25%)', date: dtSlash, sig: 1, idx: i };
    } else if (usedCapitalPct === 25 && met === 4) {
      rec = { batchCn: '第1波【確認加碼 25%】', batchEn: 'W1 Confirm (25%)', date: dtSlash, sig: 2, idx: i };
    } else if (usedCapitalPct === 50 && (i - lastWaveIdx >= p.minCooldownDays) && met >= 3 && c1) {
      rec = { batchCn: '第2波【先鋒加碼 25%】', batchEn: 'W2 Probe (25%)', date: dtSlash, sig: 3, idx: i };
    } else if (usedCapitalPct === 75 && met === 4) {
      rec = { batchCn: '第2波【確認加碼 25%】', batchEn: 'W2 Confirm (25%)', date: dtSlash, sig: 4, idx: i };
    }
    if (rec) {
      signals[i] = rec.sig;
      batchCnArr[i] = rec.batchCn;
      batchEnArr[i] = rec.batchEn;
      usedCapitalPct += 25;
      lastWaveIdx = i;
      triggerHistory.push({ batchCn: rec.batchCn, batchEn: rec.batchEn, date: rec.date, sig: rec.sig, idx: i });
      allTradesHistory.push(rec);
    }
  }

  const cooldownRemaining = lastWaveIdx >= 0 ? Math.max(0, p.minCooldownDays - (n - 1 - lastWaveIdx)) : 0;

  // 近 5 次加碼實戰績效與 DCA 超額報酬
  const recentPerf = [...allTradesHistory].slice(-5).reverse().map(tr => {
    const idx = tr.idx;
    const entryPx = closes[idx];
    const horizonRet = (days) => {
      const tgt = idx + days;
      if (tgt < n) {
        const ret = ((closes[tgt] / entryPx) - 1.0) * 100.0;
        return `${ret >= 0 ? '+' : ''}${ret.toFixed(2)}%`;
      }
      const elapsed = n - 1 - idx;
      if (elapsed > 0) {
        const curRet = ((closes[n - 1] / entryPx) - 1.0) * 100.0;
        return `未滿(${elapsed}日 ${curRet >= 0 ? '+' : ''}${curRet.toFixed(1)}%)`;
      }
      return '當日進場';
    };
    let minLow = Infinity;
    for (let j = idx; j < n; j++) minLow = Math.min(minLow, rows[j].low);
    const postMaxDd = Math.min(0.0, ((minLow / entryPx) - 1.0) * 100.0);

    const dcaIdx = [];
    for (let j = idx; j < n; j += 20) dcaIdx.push(j);
    const latestPx = closes[n - 1];
    const lumpRet = ((latestPx / entryPx) - 1.0) * 100.0;
    let alphaStr = '0.00% (同日)';
    if (dcaIdx.length > 1) {
      const invSum = dcaIdx.reduce((s, j) => s + (1.0 / closes[j]), 0);
      const dcaAvgCost = dcaIdx.length / invSum;
      const dcaRet = ((latestPx / dcaAvgCost) - 1.0) * 100.0;
      const alpha = lumpRet - dcaRet;
      alphaStr = `${alpha >= 0 ? '+' : ''}${alpha.toFixed(2)}%`;
    }
    return {
      date: tr.date,
      batchCn: tr.batchCn,
      entryPx: Number(entryPx.toFixed(2)),
      r50: horizonRet(50),
      r100: horizonRet(100),
      r250: horizonRet(250),
      postMaxDd: Number(postMaxDd.toFixed(2)),
      alphaStr
    };
  });

  const last = n - 1;
  const c1Met = Number.isFinite(maxDd30[last]) && maxDd30[last] >= p.minDrawdownPct;
  const c2Met = Boolean(vixCooling[last]);
  const c3Met = Number.isFinite(ma20[last]) && closes[last] > ma20[last];
  const lastOs = daysSinceOs[last];
  const c4Met = Number.isFinite(lastOs) && lastOs <= p.rsiSignalValidityDays && Number.isFinite(rsi[last]) && rsi[last] >= p.rsiReboundThreshold;
  const marketMetCount = Number(c1Met) + Number(c2Met) + Number(c3Met) + Number(c4Met);

  const remainingQuotaPct = 100 - usedCapitalPct;
  const quotaOk = remainingQuotaPct > 0;
  const needCooldownCheck = usedCapitalPct === 50;
  const cooldownOk = !needCooldownCheck || cooldownRemaining === 0;
  const capitalGatePass = quotaOk && cooldownOk;

  const waveStageMap = {
    0: ['第1波先鋒尚未執行（待命）', '未執行先鋒'],
    25: ['第1波先鋒已執行（等待確認加碼）', '已執行先鋒'],
    50: ['第2波先鋒尚未執行（待命）', '未執行先鋒'],
    75: ['第2波先鋒已執行（等待確認加碼）', '已執行先鋒'],
    100: ['本年度第1、2波皆已打滿', '已執行確認加碼']
  };
  const [waveStageDesc, waveStatusLabel] = waveStageMap[usedCapitalPct] || ['狀態追蹤中', '進行中'];

  let guidanceType = 'neutral';
  let guidanceTitle = '今日實戰決策指引';
  let guidanceText = `市場訊號達成 ${marketMetCount} / 4 項，資金許可：${capitalGatePass ? '通過' : '未通過'}。未達加碼門檻，維持定期資產配置即可。`;
  if (signals[last] > 0) {
    guidanceType = 'buy';
    guidanceTitle = '今日實戰決策指引（觸發加碼）';
    guidanceText = `市場訊號（${marketMetCount}/4）與資金許可皆通過，觸發 ${batchCnArr[last]}！右側動能轉強確立，建議依規劃動用預備額度進場。`;
  } else if (usedCapitalPct === 75 && marketMetCount === 3 && !c3Met && capitalGatePass) {
    guidanceType = 'watch';
    guidanceTitle = '今日實戰決策指引（關鍵觀察）';
    guidanceText = `市場訊號達成 3 / 4 項（資金許可：通過，尚餘 ${remainingQuotaPct}%）。距離全年度最後一筆【第2波確認加碼 25%】僅差「收盤站回 20 日均線（${Number(ma20[last]).toFixed(2)} 點）」。`;
  } else if (marketMetCount >= 3 && !capitalGatePass) {
    guidanceType = 'blocked';
    guidanceTitle = '今日實戰決策指引（風控攔截）';
    guidanceText = `市場訊號已達 ${marketMetCount} / 4 項，但資金許可未通過（剩餘配額 ${remainingQuotaPct}%、冷卻剩餘 ${cooldownRemaining} 天），依風控紀律今日不執行加碼。`;
  }

  const r2 = v => (Number.isFinite(v) ? Number(v.toFixed(2)) : null);
  const candles120 = rows.slice(-120).map((r, offset) => {
    const idx = Math.max(0, n - 120) + offset;
    return {
      d: r.date,
      o: r2(r.open),
      h: r2(r.high),
      l: r2(r.low),
      c: r2(r.close),
      ma20: r2(ma20[idx]),
      ma50: r2(ma50[idx]),
      ma200: r2(ma200[idx]),
      dd30: r2(curDd30[idx]),
      maxDd30: r2(maxDd30[idx]),
      vix: r2(vixClose[idx]),
      rsi: r2(rsi[idx]),
      sig: signals[idx] || 0,
      batchEn: batchEnArr[idx] || ''
    };
  });

  return {
    dataDate: rows[last].date,
    today: {
      close: r2(closes[last]),
      ma20: r2(ma20[last]),
      ma50: r2(ma50[last]),
      ma200: r2(ma200[last]),
      maxDd30: r2(maxDd30[last]),
      curDd30: r2(curDd30[last]),
      maxDd60: r2(maxDd60[last]),
      curDd60: r2(curDd60[last]),
      vixClose: r2(vixClose[last]),
      vixHigh15: r2(vixHigh15[last]),
      vixDropPct: r2(vixDropPct[last]),
      vixCooling: c2Met,
      rsi: r2(rsi[last]),
      rsiMin60: r2(rsiMin60[last]),
      daysSinceOs: Number.isFinite(lastOs) ? lastOs : null
    },
    checks: {
      c1Met, c2Met, c3Met, c4Met,
      marketMetCount,
      usedCapitalPct,
      remainingQuotaPct,
      quotaOk,
      needCooldownCheck,
      cooldownRemaining,
      cooldownOk,
      capitalGatePass,
      waveStageDesc,
      waveStatusLabel,
      todaySignal: signals[last],
      todayBatchCn: batchCnArr[last],
      guidance: { type: guidanceType, title: guidanceTitle, text: guidanceText }
    },
    triggerHistory: triggerHistory.map(({ batchCn, batchEn, date, sig }) => ({ batchCn, batchEn, date, sig })),
    recentPerf,
    candles120
  };
}

// ===== 2. 台美大盤估值與 20 年歷史位階（含真實 YYYYMMDD 日期，抓不到不自填） =====
export function parseStatementDogTaiexPe(html) {
  if (typeof html !== 'string' || !html) return null;
  const mPe = html.match(/pe:\s*(\[\[.*?\]\])/s);
  const mDt = html.match(/date:\s*(\[\[.*?\]\])/s);
  if (mPe && mDt) {
    try {
      const peArr = JSON.parse(mPe[1]);
      const dtArr = JSON.parse(mDt[1]);
      if (Array.isArray(peArr) && Array.isArray(dtArr) && peArr.length && dtArr.length) {
        const lastPe = Number(peArr[peArr.length - 1][1]);
        const parts = String(dtArr[dtArr.length - 1][1] || '').trim().split('/');
        if (parts.length === 3 && Number.isFinite(lastPe) && lastPe > 5 && lastPe < 60) {
          const yr = Number(parts[0]);
          const yyyy = yr < 100 ? yr + 2000 : yr;
          const updateDate = `${String(yyyy).padStart(4, '0')}${String(Number(parts[1])).padStart(2, '0')}${String(Number(parts[2])).padStart(2, '0')}`;
          return { value: Number(lastPe.toFixed(2)), updateDate, source: '財報狗(加權大盤PE)' };
        }
      }
    } catch {}
  }
  const mVal = html.match(/台股本益比[\s\S]*?market-summary-item-value">\s*(\d+(?:\.\d+)?)\s*倍/);
  const mUpd = html.match(/最後更新[：:]\s*(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (mVal) {
    const pe = Number(mVal[1]);
    if (Number.isFinite(pe) && pe > 5 && pe < 60) {
      const updateDate = mUpd ? `${mUpd[1]}${mUpd[2].padStart(2, '0')}${mUpd[3].padStart(2, '0')}` : null;
      return { value: Number(pe.toFixed(2)), updateDate, source: '財報狗(加權大盤PE)' };
    }
  }
  return null;
}

export function parseTwseBwibbuMedian(json) {
  const rows = json?.data;
  if (!Array.isArray(rows)) return null;
  const pes = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const v = Number.parseFloat(String(r[5]).replaceAll(',', '').trim());
    if (Number.isFinite(v) && v > 1 && v < 200) pes.push(v);
  }
  if (pes.length < 50) return null;
  pes.sort((a, b) => a - b);
  const mid = pes.length % 2 === 1 ? pes[(pes.length - 1) / 2] : (pes[pes.length / 2 - 1] + pes[pes.length / 2]) / 2;
  const dtDigits = String(json?.date || '').replace(/\D/g, '').slice(0, 8);
  return { value: Number(mid.toFixed(2)), updateDate: dtDigits.length === 8 ? dtDigits : null, source: 'TWSE上市中位數' };
}

function valuationTier(pct) {
  if (!Number.isFinite(pct)) return { label: '⚠️ 暫無法取得', color: '#64748b' };
  if (pct >= 75) return { label: '🔥 熱絡 (偏高)', color: '#ef4444' };
  if (pct <= 25) return { label: '💎 較低 (便宜)', color: '#10b981' };
  return { label: '⚖️ 合理 (常態)', color: '#3b82f6' };
}

function empiricalPct(val, hist) {
  if (!Number.isFinite(val) || !Array.isArray(hist) || hist.length === 0) return null;
  const le = hist.filter(x => x <= val).length;
  return Math.min(99, Math.max(1, Math.round((le / hist.length) * 100)));
}

function rangePct(val, lo, hi) {
  if (!Number.isFinite(val) || hi <= lo) return null;
  return Math.min(99, Math.max(1, Math.round(((val - lo) / (hi - lo)) * 100)));
}

export async function fetchAllValuationMetrics(warnings = []) {
  // 1. S&P 500 預期本益比 (HistoryOfMarket 20 年序列)
  let usFwd = { label: '美股 S&P 500 預期本益比', value: null, updateDate: null, avg20y: null, pct: null, avgPct: null, avgLabel: '20年均', avgPctLabel: '20年均位階', source: '資料來源異常', tier: valuationTier(null) };
  try {
    const cutoff = new Date(Date.now() - (20 * 365 + 30) * 86400000).toISOString().slice(0, 10);
    const data = await fetchJson('https://historyofmarket.com/api/sp500/forward-pe.json');
    const merged = new Map();
    for (const key of ['forward', 'forwardOwn']) {
      for (const row of (data?.[key] || [])) {
        const dt = String(row?.date || '').slice(0, 10);
        const v = Number(row?.value);
        if (dt >= cutoff && Number.isFinite(v) && v > 5 && v < 80) merged.set(dt, v);
      }
    }
    let curVal = Number(data?.current?.forwardOwn ?? data?.current?.forward);
    try {
      const latest = await fetchJson('https://historyofmarket.com/api/_latest.json', 8000);
      const item = latest?.items?.['forward-pe'];
      if (item && Number.isFinite(Number(item.value)) && item.date) {
        const vLat = Number(item.value);
        const dtLat = String(item.date).slice(0, 10);
        if (vLat > 5 && vLat < 80) { merged.set(dtLat, vLat); curVal = vLat; }
      }
    } catch {}
    const dates = Array.from(merged.keys()).sort();
    const vals = dates.map(d => merged.get(d));
    if (vals.length > 0) {
      const val = Number((Number.isFinite(curVal) ? curVal : vals[vals.length - 1]).toFixed(2));
      const avg = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
      const pct = empiricalPct(val, vals);
      const avgPct = empiricalPct(avg, vals);
      usFwd = {
        ...usFwd,
        value: val,
        updateDate: dates[dates.length - 1].replaceAll('-', ''),
        avg20y: avg,
        pct,
        avgPct,
        source: 'HistoryOfMarket',
        tier: valuationTier(pct)
      };
    }
  } catch (err) {
    warnings.push(`tactical usFwdPe: ${err.message}`);
  }

  // 2. S&P 500 席勒本益比 CAPE (HistoryOfMarket 20 年序列)
  let usCape = { label: '美股 S&P 500 席勒本益比(CAPE)', value: null, updateDate: null, avg20y: null, pct: null, avgPct: null, avgLabel: '20年均', avgPctLabel: '20年均位階', source: '資料來源異常', tier: valuationTier(null) };
  try {
    const cutoff = new Date(Date.now() - (20 * 365 + 30) * 86400000).toISOString().slice(0, 10);
    const data = await fetchJson('https://historyofmarket.com/api/sp500/pe.json');
    const vals = [];
    let lastDt = '';
    for (const row of (data?.cape || [])) {
      const dt = String(row?.date || '').slice(0, 10);
      const v = Number(row?.value);
      if (dt >= cutoff && Number.isFinite(v) && v > 5 && v < 80) {
        vals.push(v);
        lastDt = dt;
      }
    }
    if (vals.length > 0) {
      const val = Number(vals[vals.length - 1].toFixed(2));
      const avg = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
      const pct = empiricalPct(val, vals);
      const avgPct = empiricalPct(avg, vals);
      usCape = {
        ...usCape,
        value: val,
        updateDate: lastDt.replaceAll('-', ''),
        avg20y: avg,
        pct,
        avgPct,
        source: 'HistoryOfMarket',
        tier: valuationTier(pct)
      };
    }
  } catch (err) {
    warnings.push(`tactical usCape: ${err.message}`);
  }

  // 3. 台股加權指數大盤本益比（財報狗加權大盤為主＋證交所 BWIBBU_d 中位數備援，失敗時不自填假值）
  const TW_AVG_REF = 16.50;
  let twPe = { label: '台股加權指數 大盤本益比', value: null, updateDate: null, avg20y: TW_AVG_REF, pct: null, avgPct: rangePct(TW_AVG_REF, 10.0, 28.0), avgLabel: '長期均參考', avgPctLabel: '參考區間位階', source: '資料來源異常', tier: valuationTier(null) };
  try {
    let parsed = null;
    try {
      const html = await fetchText('https://statementdog.com/taiex');
      parsed = parseStatementDogTaiexPe(html);
    } catch {}
    if (!parsed) {
      const json = await fetchJson('https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?response=json&selectType=ALL');
      parsed = parseTwseBwibbuMedian(json);
    }
    if (parsed) {
      const pct = rangePct(parsed.value, 10.0, 28.0);
      twPe = {
        ...twPe,
        value: parsed.value,
        updateDate: parsed.updateDate,
        pct,
        source: parsed.source,
        tier: valuationTier(pct)
      };
    } else {
      warnings.push('tactical twPe: 財報狗與 TWSE 均未取得有效大盤本益比');
    }
  } catch (err) {
    warnings.push(`tactical twPe: ${err.message}`);
  }

  return { items: [usFwd, usCape, twPe] };
}

// ===== 3. 台灣國發會 ZIP 官方解析 ＋ 美國五燈總經 ＋ 月 K 線 =====
export function extractFilesFromZip(zipBuf) {
  // 搜尋 End of Central Directory (EOCD signature: 0x06054b50)
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65558); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) { eocdOffset = i; break; }
  }
  if (eocdOffset < 0) throw new Error('無效 ZIP 檔案');
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const entryCount = zipBuf.readUInt16LE(eocdOffset + 10);
  const files = [];
  let pos = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) break;
    const compMethod = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOffset = zipBuf.readUInt32LE(pos + 42);
    const fileName = zipBuf.slice(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (zipBuf.readUInt32LE(localOffset) === 0x04034b50) {
      const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
      const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const compData = zipBuf.slice(dataStart, dataStart + compSize);
      let content = null;
      if (compMethod === 0) content = compData;
      else if (compMethod === 8) content = zlib.inflateRawSync(compData);
      if (content) files.push({ name: fileName, content });
    }
  }
  return files;
}

export function scoreToLight(score) {
  if (score >= 38) return { name: '紅燈', color: '#ef4444', desc: '熱絡擴張（留意過熱與估值風險）' };
  if (score >= 32) return { name: '黃紅燈', color: '#f59e0b', desc: '景氣轉熱（動能強勁）' };
  if (score >= 23) return { name: '綠燈', color: '#22c55e', desc: '穩定擴張（常態健康區間）' };
  if (score >= 17) return { name: '黃藍燈', color: '#38bdf8', desc: '景氣趨緩（留意下行風險）' };
  return { name: '藍燈', color: '#2563eb', desc: '景氣低迷（收縮／築底期）' };
}

function subLight(pts) {
  if (pts >= 8) return { emoji: '🔴', color: '#ef4444' };
  if (pts >= 6) return { emoji: '🟡', color: '#f59e0b' };
  if (pts >= 4) return { emoji: '🟢', color: '#22c55e' };
  if (pts >= 3) return { emoji: '🩵', color: '#38bdf8' };
  return { emoji: '🔵', color: '#2563eb' };
}

function scoreLinear(val, lo, hi, invert = false) {
  let r = hi !== lo ? (val - lo) / (hi - lo) : 0.5;
  r = Math.max(0, Math.min(1, r));
  if (invert) r = 1 - r;
  return Math.round(1 + r * 8);
}

export function aggregateMonthlyCandles(dailyRowsAsc, maxMonths = 13) {
  const byYm = new Map();
  for (const r of (dailyRowsAsc || [])) {
    if (!r?.date || !Number.isFinite(r.close)) continue;
    const ym = r.date.slice(0, 7).replace('-', '/');
    const cur = byYm.get(ym);
    const o = Number.isFinite(r.open) ? r.open : r.close;
    const h = Number.isFinite(r.high) ? r.high : r.close;
    const l = Number.isFinite(r.low) ? r.low : r.close;
    if (!cur) {
      byYm.set(ym, { ym, o, h, l, c: r.close });
    } else {
      cur.h = Math.max(cur.h, h);
      cur.l = Math.min(cur.l, l);
      cur.c = r.close;
    }
  }
  const r2 = v => Number(v.toFixed(2));
  return Array.from(byYm.values())
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .slice(-maxMonths)
    .map(m => ({ ym: m.ym, o: r2(m.o), h: r2(m.h), l: r2(m.l), c: r2(m.c) }));
}

export async function fetchYahooDailyOhlcv(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
  const json = await fetchJson(url);
  const res0 = json?.chart?.result?.[0];
  const ts = res0?.timestamp;
  const q = res0?.indicators?.quote?.[0];
  const adj = res0?.indicators?.adjclose?.[0]?.adjclose;
  if (!Array.isArray(ts) || !q) throw new Error(`Yahoo ${symbol} 無歷史行情`);
  const byDate = new Map();
  for (let i = 0; i < ts.length; i++) {
    const rawC = Number(q.close?.[i]);
    const adjC = Number(adj?.[i]);
    const close = Number.isFinite(adjC) && adjC > 0 ? adjC : rawC;
    if (!Number.isFinite(close) || close <= 0) continue;
    const ratio = (Number.isFinite(rawC) && rawC > 0) ? (close / rawC) : 1;
    const open = Number.isFinite(Number(q.open?.[i])) ? Number(q.open[i]) * ratio : close;
    const high = Number.isFinite(Number(q.high?.[i])) ? Number(q.high[i]) * ratio : close;
    const low = Number.isFinite(Number(q.low?.[i])) ? Number(q.low[i]) * ratio : close;
    const dt = new Date(ts[i] * 1000).toISOString().slice(0, 10);
    byDate.set(dt, { date: dt, open, high, low, close });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchNdcHistory(monthsCount = 13) {
  // 1) 政府資料開放平台 dataset 6099 ZIP
  try {
    const meta = await fetchJson('https://data.gov.tw/api/v2/rest/dataset/6099');
    const dists = meta?.result?.distribution || [];
    const dlUrl = dists.find(d => d?.resourceDownloadUrl)?.resourceDownloadUrl;
    if (dlUrl) {
      const zipBuf = await fetchBufWithTimeout(dlUrl, 20000);
      const files = extractFilesFromZip(zipBuf);
      for (const f of files) {
        if (!f.name.toLowerCase().endsWith('.csv') || pathBase(f.name).startsWith('schema-')) continue;
        const txt = f.content.toString('utf8').replace(/^\uFEFF/, '');
        const lines = txt.split(/\r?\n/).filter(l => l.trim());
        if (!lines.length || !lines[0].includes('景氣對策信號綜合分數')) continue;
        const headers = lines[0].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
        const idxDate = headers.findIndex(h => h.toLowerCase() === 'date');
        const idxScore = headers.findIndex(h => h.includes('景氣對策信號綜合分數'));
        if (idxDate >= 0 && idxScore >= 0) {
          const recs = [];
          for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
            const dDigits = String(cols[idxDate] || '').replace(/\D/g, '');
            const sVal = Number.parseFloat(cols[idxScore]);
            if (dDigits.length >= 6 && Number.isFinite(sVal)) {
              recs.push({ ym: `${dDigits.slice(0, 4)}/${dDigits.slice(4, 6)}`, score: Math.round(sVal) });
            }
          }
          if (recs.length) {
            recs.sort((a, b) => a.ym.localeCompare(b.ym));
            return { records: recs.slice(-monthsCount), source: 'data.gov.tw' };
          }
        }
      }
    }
  } catch {}

  // 2) 備援：國發會官網端點
  const res = await fetch('https://index.ndc.gov.tw/n/json/lightscore', {
    method: 'POST',
    headers: { ...HTTP_HEADERS, Referer: 'https://index.ndc.gov.tw/n/zh_tw' }
  });
  if (!res.ok) throw new Error(`NDC HTTP ${res.status}`);
  const payload = await res.json();
  const arr = Array.isArray(payload) ? payload : (payload?.line || []);
  const recs = [];
  for (const it of arr) {
    const digits = String(it?.x || '').replace(/\D/g, '');
    const v = Number(it?.y);
    if (digits.length >= 6 && Number.isFinite(v)) {
      recs.push({ ym: `${digits.slice(0, 4)}/${digits.slice(4, 6)}`, score: Math.round(v) });
    }
  }
  if (!recs.length) throw new Error('NDC 序列為空');
  recs.sort((a, b) => a.ym.localeCompare(b.ym));
  return { records: recs.slice(-monthsCount), source: 'index.ndc.gov.tw' };
}

function pathBase(name) {
  const parts = String(name).split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

export function buildUsMacroFromIndicators(indicators) {
  const defs = [
    { key: 'indpro', name: '工業生產年增率 (INDPRO)', fmt: v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, pts: v => scoreLinear(v, -3.0, 5.0) },
    { key: 'rsafs',  name: '零售銷售年增率 (RSAFS)', fmt: v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, pts: v => scoreLinear(v, -2.0, 8.0) },
    { key: 'unrate', name: '美國失業率 (UNRATE)',    fmt: v => `${v.toFixed(1)}%`, pts: v => scoreLinear(v, 3.4, 6.0, true) },
    { key: 't10y2y', name: '10Y-2Y 殖利率利差 (T10Y2Y)', fmt: v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, pts: v => scoreLinear(v, -1.0, 1.5) },
    { key: 'icsa',   name: '初領失業金最新 (ICSA)', fmt: v => `${(v / 1000).toFixed(0)}K`, pts: v => scoreLinear(v / 1000, 190.0, 350.0, true) }
  ];

  const items = [];
  const maps = {};
  const dates = [];
  for (const d of defs) {
    const ind = indicators?.[d.key];
    const hasVal = ind && Number.isFinite(Number(ind.value));
    const p = hasVal ? d.pts(Number(ind.value)) : null;
    const sl = p !== null ? subLight(p) : { emoji: '⚪', color: '#94a3b8' };
    const dt = ind?.date ? String(ind.date).slice(0, 10) : '—';
    if (ind?.date) dates.push(String(ind.date).slice(0, 7));
    items.push({
      name: d.name,
      val: hasVal ? d.fmt(Number(ind.value)) : '暫無資料',
      date: dt,
      pts: p,
      emoji: sl.emoji,
      color: sl.color
    });
    const m = new Map();
    for (const h of (ind?.history || [])) {
      if (h?.date && Number.isFinite(Number(h.value))) {
        m.set(String(h.date).replace('-', '/').slice(0, 7), Number(h.value));
      }
    }
    maps[d.key] = m;
  }

  const validPts = items.filter(it => Number.isFinite(it.pts));
  const totalScore = validPts.length === 5 ? Math.max(9, Math.min(45, validPts.reduce((s, it) => s + it.pts, 0))) : null;
  const light = totalScore !== null ? scoreToLight(totalScore) : { name: '資料不完整', color: '#64748b', desc: '部分總經指標尚未取得' };
  const dateStr = dates.length ? dates.sort()[dates.length - 1] : '—';

  // 歷史 13 個月分數序列
  const allMaps = defs.map(d => maps[d.key]);
  const commonYms = allMaps.every(m => m.size > 0)
    ? Array.from(allMaps[0].keys()).filter(ym => allMaps.every(m => m.has(ym))).sort().slice(-13)
    : [];
  const history = commonYms.map(ym => {
    const score = Math.max(9, Math.min(45, defs.reduce((s, d) => s + d.pts(maps[d.key].get(ym)), 0)));
    return { ym, score };
  });

  return { score: totalScore, dateStr, light, items, history };
}

export async function buildTacticalMonitor(indicators, warnings = [], prevTactical = null) {
  let gspcRows = [];
  let vixRows = [];
  let twiiRows = [];
  try { gspcRows = await fetchYahooDailyOhlcv('^GSPC'); } catch (e) { warnings.push(`tactical ^GSPC: ${e.message}`); }
  try { vixRows = await fetchYahooDailyOhlcv('^VIX'); } catch (e) { warnings.push(`tactical ^VIX: ${e.message}`); }
  try { twiiRows = await fetchYahooDailyOhlcv('^TWII'); } catch (e) { warnings.push(`tactical ^TWII: ${e.message}`); }

  let strategy = prevTactical?.strategy || null;
  if (gspcRows.length >= 60 && vixRows.length >= 20) {
    strategy = evaluateTacticalStrategy(gspcRows, vixRows);
  } else {
    warnings.push('tactical strategy: ^GSPC 或 ^VIX 歷史資料不足');
  }

  const valuation = await fetchAllValuationMetrics(warnings);
  const usMacro = buildUsMacroFromIndicators(indicators);
  const spMonthly = aggregateMonthlyCandles(gspcRows, 18);
  const twMonthly = aggregateMonthlyCandles(twiiRows, 18);

  let ndc = prevTactical?.ndc || { latest: null, history: [], source: 'error' };
  try {
    const ndcRes = await fetchNdcHistory(13);
    const recs = ndcRes.records;
    const latestRec = recs[recs.length - 1];
    const [yyyy, mm] = latestRec.ym.split('/');
    const light = scoreToLight(latestRec.score);
    ndc = {
      latest: {
        score: latestRec.score,
        dateStr: `${yyyy}年${Number(mm)}月`,
        nextDate: '每月27日 16:00 (依國發會公告)',
        light
      },
      history: recs,
      source: ndcRes.source
    };
  } catch (e) {
    warnings.push(`tactical NDC: ${e.message}`);
  }

  return {
    params: TACTICAL_PARAMS,
    strategy,
    valuation,
    usMacro: {
      ...usMacro,
      monthlyCandles: spMonthly
    },
    ndc: {
      ...ndc,
      monthlyCandles: twMonthly
    }
  };
}
