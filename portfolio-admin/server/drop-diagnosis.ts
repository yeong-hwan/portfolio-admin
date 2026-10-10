// 오늘 하락 진단 — 포트 낙폭의 원인(시장/환율/개별)을 분해하고 모으기/관망 판정
// 판단 순서: 내 낙폭 vs QQQ → 주가/환율 분해 → HY 스프레드·VIX 기간구조 신호등
import { getSnapshot } from './toss-api/index.js';
import { getHistoricalCandles } from './toss-api/market.js';
import { getFxCandles } from './fx-candles.js';
import { fetchFredSeries, type SeriesPoint } from './market-env.js';

// 토스 캔들 → SeriesPoint (Yahoo는 서버 fetch에 429가 잦아 토스 API 사용)
async function fetchCloseSeries(symbol: string): Promise<SeriesPoint[]> {
  const from = new Date(Date.now() - 20 * 86400000).toISOString().split('T')[0];
  const candles = await getHistoricalCandles(symbol, from);
  return candles.map((c) => ({ date: c.date, value: c.close }));
}

export interface DropDiagnosis {
  asOf: string;
  portfolioDailyPct: number; // 원화 기준 오늘 수익률
  priceDailyPct: number;     // 달러(주가) 기여
  fxDailyPct: number;        // 환율 기여
  qqqDailyPct: number | null;
  spyDailyPct: number | null;
  hyOas: { value: number; chg20d: number; stressed: boolean } | null;
  vixTerm: { vix: number; vix3m: number; backwardation: boolean } | null;
  cause: 'market' | 'fx' | 'idiosyncratic' | 'mixed' | 'none';
  action: 'accumulate' | 'hold' | 'inspect' | 'calm';
  headline: string;
  reasons: string[];
}

function lastDailyPct(series: SeriesPoint[]): number | null {
  if (series.length < 2) return null;
  const [prev, last] = series.slice(-2);
  return last.value / prev.value - 1;
}

export async function computeDropDiagnosis(): Promise<DropDiagnosis> {
  const [{ positions }, fxCandles, qqq, spy, hy, vix, vix3m] = await Promise.all([
    getSnapshot(),
    getFxCandles('1d').catch(() => []),
    fetchCloseSeries('QQQ').catch(() => [] as SeriesPoint[]),
    fetchCloseSeries('SPY').catch(() => [] as SeriesPoint[]),
    fetchFredSeries('BAMLH0A0HYM2', new Date(Date.now() - 365 * 86400000).toISOString().split('T')[0]).catch(() => [] as SeriesPoint[]),
    fetchFredSeries('VIXCLS', new Date(Date.now() - 60 * 86400000).toISOString().split('T')[0]).catch(() => [] as SeriesPoint[]),
    fetchFredSeries('VXVCLS', new Date(Date.now() - 60 * 86400000).toISOString().split('T')[0]).catch(() => [] as SeriesPoint[]),
  ]);

  // 주가 기여: 스냅샷의 달러 일간손익. 환율 기여: FX 일봉 (토스 일간손익은 달러손익×현재환율이라 분해 불가)
  let mvUsd = 0, plUsd = 0;
  for (const p of positions) {
    mvUsd += p.market_value_usd; plUsd += p.daily_profit_loss_usd;
  }
  const priceDailyPct = mvUsd - plUsd > 0 ? plUsd / (mvUsd - plUsd) : 0;
  const fxDailyPct = fxCandles.length >= 2
    ? fxCandles[fxCandles.length - 1].close / fxCandles[fxCandles.length - 2].close - 1
    : 0;
  const portfolioDailyPct = (1 + priceDailyPct) * (1 + fxDailyPct) - 1;

  const qqqDailyPct = lastDailyPct(qqq);
  const spyDailyPct = lastDailyPct(spy);

  const hyLast = hy[hy.length - 1];
  const hy20 = hy.length > 20 ? hy[hy.length - 21] : hy[0];
  const hyOas = hyLast
    ? { value: hyLast.value, chg20d: hyLast.value - hy20.value, stressed: hyLast.value - hy20.value >= 0.5 || hyLast.value >= 4.5 }
    : null;

  const vixLast = vix[vix.length - 1];
  const vix3mLast = vix3m[vix3m.length - 1];
  const vixTerm = vixLast && vix3mLast
    ? { vix: vixLast.value, vix3m: vix3mLast.value, backwardation: vixLast.value > vix3mLast.value }
    : null;

  const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
  const reasons: string[] = [];

  // 1) 하락 여부
  let cause: DropDiagnosis['cause'];
  let action: DropDiagnosis['action'];
  let headline: string;

  const marketDown = qqqDailyPct != null && qqqDailyPct <= -0.005;
  const fxDown = fxDailyPct <= -0.004;
  const priceDown = priceDailyPct <= -0.003;

  if (portfolioDailyPct >= -0.003) {
    cause = 'none';
    action = 'calm';
    headline = `오늘 유의미한 하락 없음 (${pct(portfolioDailyPct)})`;
  } else {
    // 2) 원인 분해
    if (priceDown && marketDown) cause = fxDown ? 'mixed' : 'market';
    else if (fxDown && !priceDown) cause = 'fx';
    else if (priceDown && !marketDown) cause = 'idiosyncratic';
    else cause = 'mixed';

    // 3) 행동 판정
    const stressed = (hyOas?.stressed ?? false) || (vixTerm?.backwardation ?? false);
    if (cause === 'idiosyncratic') {
      action = 'inspect';
      headline = '시장은 평온한데 내 종목만 하락 — 펀더멘털 모니터 점검';
    } else if (cause === 'fx') {
      action = 'accumulate';
      headline = '환율 하락분 — 주가는 멀쩡, 달러 자산 할인 구간';
    } else if (stressed) {
      action = 'hold';
      headline = '시장성 하락 + 크레딧/변동성 경보 — 일별 적립만 유지, 가속 금지';
    } else {
      action = 'accumulate';
      headline = '시장성 하락 + 크레딧 안정 — 모으기 유효 (래더 레벨 확인)';
    }
  }

  reasons.push(`내 포트 ${pct(portfolioDailyPct)} = 주가 ${pct(priceDailyPct)} × 환율 ${pct(fxDailyPct)}`);
  if (qqqDailyPct != null) reasons.push(`QQQ ${pct(qqqDailyPct)}${spyDailyPct != null ? ` · SPY ${pct(spyDailyPct)}` : ''}`);
  if (hyOas) reasons.push(`HY 스프레드 ${hyOas.value.toFixed(2)}%p (20일 ${hyOas.chg20d >= 0 ? '+' : ''}${hyOas.chg20d.toFixed(2)}) ${hyOas.stressed ? '경색' : '안정'}`);
  if (vixTerm) reasons.push(`VIX ${vixTerm.vix.toFixed(1)} ${vixTerm.backwardation ? '>' : '<'} 3M ${vixTerm.vix3m.toFixed(1)} ${vixTerm.backwardation ? '역전(패닉)' : '정상'}`);

  return {
    asOf: new Date().toISOString(),
    portfolioDailyPct, priceDailyPct, fxDailyPct,
    qqqDailyPct, spyDailyPct, hyOas, vixTerm,
    cause, action, headline, reasons,
  };
}
