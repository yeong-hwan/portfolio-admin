import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import type { FilledOrder } from './toss-api/orders.js';
import { loadSplits, adjustOrdersForSplits } from './splits.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../data');

// 주식모으기(일일 자동매수) 탐지:
// 모으기 설정 금액은 1천원 단위라, 체결 원화 금액을 1천원 반올림했을 때
// 오차 3% 이내인 매수 주문을 후보로 보고, 같은 (종목, 반올림 금액)이
// 3일 이상 반복되면 모으기 플랜으로 인정한다 (일회성 수동 매수 배제).
const ROUND_UNIT = 1000;
const MAX_REL_ERR = 0.03;
const MIN_REPEAT_DAYS = 3;
// 전체 최신 체결일 기준 3일 내 체결이 있으면 활성 플랜 — 휴장엔 최신 체결일도 함께 멈추므로 짧아도 되고,
// 자정 직전(23:5x) 체결 종목은 하루 앞 날짜로 잡히므로 최소 2일은 필요
const ACTIVE_WINDOW_DAYS = 3;

export interface DcaSegment {
  dailyKrw: number;
  from: string;
  to: string;
  days: number;
  investedKrw: number;
}

export interface DcaPlan {
  symbol: string;
  currency: 'KRW' | 'USD';
  active: boolean;
  /** 활성 세그먼트 합산 일일 적립액 (비활성이면 마지막 세그먼트 금액) */
  dailyKrw: number;
  since: string;
  lastDate: string;
  days: number;
  investedKrw: number;
  quantity: number;
  /** 모은 주식 1주당 평균 매입가 (KRW 환산) */
  avgCostKrw: number;
  segments: DcaSegment[];
}

export interface DcaResult {
  asOf: string;
  dailyTotalKrw: number;
  activeCount: number;
  totalInvestedKrw: number;
  totalDays: number;
  plans: DcaPlan[];
  monthly: Array<{ month: string; investedKrw: number }>;
}

export async function computeDca(): Promise<DcaResult | null> {
  let ordersRaw: { orders: FilledOrder[] };
  try {
    ordersRaw = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'orders-cache.json'), 'utf-8'));
  } catch {
    return null;
  }
  let fxRates: Record<string, number> = {};
  try {
    fxRates = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'fx-rates.json'), 'utf-8')).rates ?? {};
  } catch {
    // 환율 캐시 없으면 폴백 환율 사용
  }

  // 분할 조정 수량 기준 (현재가와 곱해 평가하기 위함)
  const orders = adjustOrdersForSplits(ordersRaw.orders, await loadSplits());
  if (!orders.length) return null;

  // 현재 보유 종목: 전량 매도한 종목은 최근 체결이 있어도 모으기 중단으로 처리
  let heldSymbols: Set<string> | null = null;
  try {
    const snap = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'last-snapshot.json'), 'utf-8'));
    const positions = snap.positions ?? snap.snapshot?.positions;
    if (Array.isArray(positions)) heldSymbols = new Set(positions.map((p: any) => p.symbol));
  } catch {
    // 스냅샷 없으면 체결 최근성만으로 판정
  }

  const fxDates = Object.keys(fxRates).sort();
  function rateFor(date: string): number {
    let lo = 0, hi = fxDates.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (fxDates[mid] <= date) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return idx >= 0 ? fxRates[fxDates[idx]] : 1380;
  }

  const maxDate = orders.reduce((m, o) => {
    const d = o.filledAt.split('T')[0];
    return d > m ? d : m;
  }, '');
  const activeCutoff = new Date(Date.parse(maxDate) - ACTIVE_WINDOW_DAYS * 86400_000)
    .toISOString().split('T')[0];

  interface Group {
    symbol: string;
    currency: 'KRW' | 'USD';
    rounded: number;
    dates: Set<string>;
    investedKrw: number;
    quantity: number;
    from: string;
    to: string;
  }
  const groups = new Map<string, Group>();

  for (const o of orders) {
    if (o.side !== 'BUY') continue;
    const date = o.filledAt.split('T')[0];
    const gross = o.filledAmount ?? o.filledQuantity * o.averageFilledPrice;
    const krw = gross * (o.currency === 'USD' ? rateFor(date) : 1);
    const rounded = Math.round(krw / ROUND_UNIT) * ROUND_UNIT;
    if (rounded <= 0 || Math.abs(krw - rounded) / rounded > MAX_REL_ERR) continue;

    const key = `${o.symbol}|${rounded}`;
    let g = groups.get(key);
    if (!g) {
      g = { symbol: o.symbol, currency: o.currency, rounded, dates: new Set(), investedKrw: 0, quantity: 0, from: date, to: date };
      groups.set(key, g);
    }
    g.dates.add(date);
    g.investedKrw += krw;
    g.quantity += o.filledQuantity;
    if (date < g.from) g.from = date;
    if (date > g.to) g.to = date;
  }

  const bySymbol = new Map<string, Group[]>();
  for (const g of groups.values()) {
    if (g.dates.size < MIN_REPEAT_DAYS) continue;
    const arr = bySymbol.get(g.symbol) ?? [];
    arr.push(g);
    bySymbol.set(g.symbol, arr);
  }
  if (!bySymbol.size) return null;

  const plans: DcaPlan[] = [];
  const globalDates = new Set<string>();
  for (const [symbol, segs] of bySymbol) {
    segs.sort((a, b) => a.from.localeCompare(b.from));
    const activeSegs = segs.filter(s => s.to >= activeCutoff);
    const active = activeSegs.length > 0 && (heldSymbols ? heldSymbols.has(symbol) : true);
    // 금액 변경 직후엔 이전 금액 세그먼트도 활성 구간에 남으므로, 마지막 체결일의 세그먼트만 현재 금액으로 본다
    const lastDate = segs.reduce((m, g) => (g.to > m ? g.to : m), '');
    const currentSegs = activeSegs.filter(g => g.to === lastDate);
    const investedKrw = segs.reduce((s, g) => s + g.investedKrw, 0);
    const quantity = segs.reduce((s, g) => s + g.quantity, 0);
    const allDates = new Set<string>();
    for (const g of segs) {
      for (const d of g.dates) {
        allDates.add(d);
        globalDates.add(d);
      }
    }
    plans.push({
      symbol,
      currency: segs[0].currency,
      active,
      dailyKrw: active
        ? currentSegs.reduce((s, g) => s + g.rounded, 0)
        : segs[segs.length - 1].rounded,
      since: segs[0].from,
      lastDate,
      days: allDates.size,
      investedKrw,
      quantity,
      avgCostKrw: quantity > 0 ? investedKrw / quantity : 0,
      segments: segs.map(g => ({
        dailyKrw: g.rounded,
        from: g.from,
        to: g.to,
        days: g.dates.size,
        investedKrw: g.investedKrw,
      })),
    });
  }

  // 월별 적립액: 인정된 그룹의 체결만 날짜별 평균 체결액으로 배분해 집계
  const monthlyMap = new Map<string, number>();
  for (const segs of bySymbol.values()) {
    for (const g of segs) {
      for (const d of g.dates) {
        const month = d.slice(0, 7);
        monthlyMap.set(month, (monthlyMap.get(month) ?? 0) + g.investedKrw / g.dates.size);
      }
    }
  }
  const monthly = [...monthlyMap.entries()]
    .map(([month, investedKrw]) => ({ month, investedKrw }))
    .sort((a, b) => a.month.localeCompare(b.month));

  plans.sort((a, b) =>
    a.active !== b.active ? (a.active ? -1 : 1) : b.dailyKrw - a.dailyKrw || a.symbol.localeCompare(b.symbol),
  );

  const activePlans = plans.filter(p => p.active);
  return {
    asOf: maxDate,
    dailyTotalKrw: activePlans.reduce((s, p) => s + p.dailyKrw, 0),
    activeCount: activePlans.length,
    totalInvestedKrw: plans.reduce((s, p) => s + p.investedKrw, 0),
    totalDays: globalDates.size,
    plans,
    monthly,
  };
}
