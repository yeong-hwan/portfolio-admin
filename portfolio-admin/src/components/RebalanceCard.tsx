import { memo, useEffect, useMemo, useState } from "react";
import type { Position } from "../types";
import { isMasked, useMasked, MASK } from "../lib/privacy";

interface Bucket {
  name: string;
  target: number; // %
  band: number;   // 상대 밴드 (0.25 = ±25%)
  symbols: string[];
  /** 매도 예정: "all" = 버킷 전 종목, 배열 = 해당 심볼만 */
  sellPlanned?: "all" | string[];
}

interface RebalanceConfig {
  buckets: Bucket[];
}

interface Props {
  positions: Position[];
  totalAsset: number;
  cashKrw?: number;
  monthlySavingKrw?: number;
}

// 현금(L0) 동적 목표: QQQ 고점 대비 낙폭 계단 — 상승장에 비축, 하락장에 래더 투입
// 게이지 스케일 0~16%, 각 티어 존을 서로 다른 색으로 그린다
const CASH_GAUGE_MAX = 16;
const CASH_TIERS = [
  { floor: -0.03, target: 12, ddLabel: "0~−3%", phase: "상승 지속", zoneFrom: 10, zoneTo: 16,
    zone: "bg-emerald-400/15", zoneActive: "bg-emerald-400/50", text: "text-emerald-400", chip: "bg-emerald-500/10", chipActive: "bg-emerald-500/25" },
  { floor: -0.10, target: 8, ddLabel: "−3~−10%", phase: "조정", zoneFrom: 6.5, zoneTo: 10,
    zone: "bg-sky-400/15", zoneActive: "bg-sky-400/50", text: "text-sky-400", chip: "bg-sky-500/10", chipActive: "bg-sky-500/25" },
  { floor: -0.20, target: 5, ddLabel: "−10~−20%", phase: "하락장", zoneFrom: 3.5, zoneTo: 6.5,
    zone: "bg-amber-400/15", zoneActive: "bg-amber-400/50", text: "text-amber-400", chip: "bg-amber-500/10", chipActive: "bg-amber-500/25" },
  { floor: -Infinity, target: 2, ddLabel: "−20%+", phase: "약세장", zoneFrom: 0, zoneTo: 3.5,
    zone: "bg-rose-400/15", zoneActive: "bg-rose-400/50", text: "text-rose-400", chip: "bg-rose-500/10", chipActive: "bg-rose-500/25" },
];
// 변동성 게이트: QQQ 20일 실현 변동성이 이 값을 넘는 동안은 낙폭과 무관하게 최상단 티어(12%) 유지
const VOL_GATE = 0.30;

function fmtMan(n: number): string {
  if (isMasked()) return MASK;
  const man = Math.round(n / 10000);
  return (man < 0 ? "-" : "") + Math.abs(man).toLocaleString("ko-KR") + "만";
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-2 space-y-0.5">
      {items.map((b) => (
        <li key={b} className="text-xs text-gray-600 leading-snug flex gap-1.5">
          <span className="text-gray-700 shrink-0">•</span>
          <span>{b}</span>
        </li>
      ))}
    </ul>
  );
}

// 현금(L0) 레이어 행 — 버킷 테이블 위에 별도 표시 (목표가 동적이라 편집·100% 합산에서 제외)
function CashLayerRow({ cashKrw, totalAsset }: { cashKrw: number; totalAsset: number }) {
  const [dd, setDd] = useState<number | null>(null);
  const [vol, setVol] = useState<number | null>(null);
  const [stressed, setStressed] = useState(false);

  useEffect(() => {
    fetch("/api/qqq-drawdown")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.drawdown === "number") setDd(d.drawdown);
        if (typeof d?.realizedVol20 === "number") setVol(d.realizedVol20);
      })
      .catch(() => {});
    fetch("/api/drop-diagnosis")
      .then((r) => r.json())
      .then((d) => setStressed((d?.hyOas?.stressed ?? false) || (d?.vixTerm?.backwardation ?? false)))
      .catch(() => {});
  }, []);

  const totalWithCash = totalAsset + cashKrw;
  if (dd == null || totalWithCash <= 0) return null;

  const volGated = vol != null && vol > VOL_GATE;
  const tier = volGated
    ? CASH_TIERS[0]
    : CASH_TIERS.find((t) => dd > t.floor) ?? CASH_TIERS[CASH_TIERS.length - 1];
  const holdDeploy = stressed || volGated;
  const current = (cashKrw / totalWithCash) * 100;
  const threshold = Math.min(5, tier.target * 0.25);
  const drift = current - tier.target;
  const status: "over" | "under" | "ok" =
    drift > threshold ? "over" : drift < -threshold ? "under" : "ok";
  const adjustKrw = (drift / 100) * totalWithCash;
  const pos = (Math.min(Math.max(current, 0), CASH_GAUGE_MAX) / CASH_GAUGE_MAX) * 100;

  return (
    <div className="border-b border-white/[0.08] bg-white/[0.015]">
      <div className="px-5 py-2.5 flex items-center gap-4 max-sm:px-4 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-2">
        <div className="w-40 shrink-0 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0">
          <p className="text-sm text-gray-300">현금 (L0)</p>
          <p className="text-xs text-gray-600">
            QQQ {(dd * 100).toFixed(1)}%
            {vol != null && <span className={volGated ? "text-amber-400" : ""}> · 변동성 {(vol * 100).toFixed(0)}%</span>}
            {" · "}{fmtMan(cashKrw)}
          </p>
        </div>
        {/* 4-티어 밴드 게이지: 0~16% 스케일, 티어별 색상 존 */}
        <div className="flex-1 relative h-4 bg-white/[0.04] rounded-full overflow-hidden max-sm:order-last max-sm:basis-full max-sm:flex-none">
          {CASH_TIERS.map((t) => (
            <div
              key={t.target}
              className={`absolute inset-y-0 ${t === tier ? t.zoneActive : t.zone}`}
              style={{
                left: `${(t.zoneFrom / CASH_GAUGE_MAX) * 100}%`,
                width: `${((t.zoneTo - t.zoneFrom) / CASH_GAUGE_MAX) * 100}%`,
              }}
            />
          ))}
          <div className="absolute inset-y-0 w-px bg-gray-300" style={{ left: `${(tier.target / CASH_GAUGE_MAX) * 100}%` }} />
          <div className="absolute inset-y-0.5 w-2 rounded-full bg-white/90" style={{ left: `calc(${pos}% - 4px)` }} />
        </div>
        <div className="w-40 shrink-0 text-right text-[13px] tabular-nums max-sm:w-auto">
          <span className="text-white font-semibold">{current.toFixed(1)}%</span>
          <span className="text-gray-600"> / {tier.target}%</span>
          <span className="text-gray-600 max-sm:hidden"> (±{threshold.toFixed(1)})</span>
        </div>
        <span className={`shrink-0 w-28 text-center text-xs px-2 py-1 rounded-full max-sm:w-auto ${
          status === "over" ? "text-rose-400 bg-rose-500/10"
          : status === "under" ? "text-blue-400 bg-blue-500/10"
          : "text-emerald-400 bg-emerald-500/10"
        }`}>
          {status === "over"
            ? (holdDeploy ? "초과 — 투입 보류" : `초과 ${fmtMan(adjustKrw)}`)
            : status === "under" ? `비축 ${fmtMan(-adjustKrw)}` : "밴드 내"}
        </span>
      </div>
      {/* 티어 범례 + 상태 */}
      <div className="px-5 pb-2.5 -mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        {/* 게이지와 동일한 좌→우(빨·주·파·초) 순서 */}
        {[...CASH_TIERS].reverse().map((t) => (
          <span
            key={t.target}
            className={`px-1.5 py-0.5 rounded ${t.text} ${
              t === tier ? `${t.chipActive} ring-1 ring-current font-semibold` : `${t.chip} opacity-50`
            }`}
          >
            QQQ {t.ddLabel} → {t.target}%
          </span>
        ))}
        <span className="text-gray-600 ml-1">
          {volGated
            ? `변동성 게이트 — QQQ 20일 변동성 ${VOL_GATE * 100}% 초과, 낙폭 무관 12% 유지 (진정 후 계단대로 투입)`
            : stressed
            ? "HY/VIX 경보 — 현금 하향(매수 투입) 보류, 적립만 유지"
            : status === "over" ? "초과분은 래더 레벨 도달 시 투입" : status === "under" ? "밴드 상단 매도 대금은 재투자 대신 현금 비축" : "현재 티어 목표 부합"}
        </span>
      </div>
    </div>
  );
}

export const RebalanceCard = memo(function RebalanceCard({ positions, totalAsset, cashKrw = 0 }: Props) {
  useMasked(); // 마스킹 토글 시 리렌더 구독
  const [config, setConfig] = useState<RebalanceConfig | null>(null);
  const [monthlySaving, setMonthlySaving] = useState(4_000_000);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Bucket[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const toggleExpand = (name: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  useEffect(() => {
    fetch("/api/rebalance").then((r) => r.json()).then(setConfig).catch(() => {});
    fetch("/api/goal").then((r) => r.json()).then((g) => g?.monthlySavingKrw && setMonthlySaving(g.monthlySavingKrw)).catch(() => {});
  }, []);

  const valueBySymbol = useMemo(
    () => Object.fromEntries(positions.map((p) => [p.symbol, p.market_value])),
    [positions]
  );

  const analysis = useMemo(() => {
    if (!config || totalAsset <= 0) return null;
    const assigned = new Set(config.buckets.flatMap((b) => b.symbols));
    const unassigned = positions.filter((p) => !assigned.has(p.symbol));

    const rows = config.buckets.map((b) => {
      const valueKrw = b.symbols.reduce((s, sym) => s + (valueBySymbol[sym] ?? 0), 0);
      const current = (valueKrw / totalAsset) * 100;
      const t = b.target;
      // 5/25 규칙: 절대 5%p 또는 상대 밴드 중 먼저 걸리는 쪽 (버킷별 상대 밴드 조정 가능)
      const threshold = Math.min(5, t * b.band);
      const drift = current - t;
      const status: "over" | "under" | "ok" =
        drift > threshold ? "over" : drift < -threshold ? "under" : "ok";
      return {
        ...b,
        valueKrw,
        current,
        drift,
        threshold,
        lower: t - threshold,
        upper: t + threshold,
        status,
        adjustKrw: (drift / 100) * totalAsset, // 양수 = 초과분(매도 필요액), 음수 = 부족분
      };
    });

    // 적립금 배분 제안: 언더웨이트 버킷에 부족분 비례 배분
    const under = rows.filter((r) => r.drift < 0);
    const totalGap = under.reduce((s, r) => s + -r.adjustKrw, 0);
    const allocation = under
      .map((r) => ({
        name: r.name,
        amountKrw: totalGap > 0 ? Math.min(-r.adjustKrw, (monthlySaving * -r.adjustKrw) / totalGap) : 0,
      }))
      .filter((a) => a.amountKrw > 10000)
      .sort((a, b) => b.amountKrw - a.amountKrw);

    // 밴드 초과 버킷의 손실 종목 = 절세 매도 후보
    const overBuckets = rows.filter((r) => r.status === "over");
    const sellCandidates = overBuckets.flatMap((r) =>
      r.symbols
        .map((sym) => positions.find((p) => p.symbol === sym))
        .filter((p): p is Position => !!p && p.unrealized_pnl < 0)
        .map((p) => ({ bucket: r.name, symbol: p.symbol, pnl: p.unrealized_pnl, valueKrw: p.market_value }))
    ).sort((a, b) => a.pnl - b.pnl).slice(0, 5);

    return { rows, unassigned, allocation, sellCandidates, overBuckets };
  }, [config, positions, totalAsset, valueBySymbol, monthlySaving]);

  if (!config || !analysis) {
    return (
      <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl p-5">
        <p className="text-sm text-gray-500">리밸런싱 설정 로딩 중...</p>
      </div>
    );
  }

  async function saveDraft() {
    const total = draft.reduce((s, b) => s + b.target, 0);
    if (Math.abs(total - 100) > 0.5) {
      alert(`목표 비중 합이 ${total.toFixed(1)}%입니다. 100%에 맞춰주세요.`);
      return;
    }
    const res = await fetch("/api/rebalance", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ buckets: draft }),
    });
    if (res.ok) setConfig(await res.json());
    setEditing(false);
  }

  async function assignSymbol(symbol: string, bucketName: string) {
    if (!config) return;
    const buckets = config.buckets.map((b) => ({
      ...b,
      symbols: b.name === bucketName ? [...b.symbols, symbol] : b.symbols.filter((s) => s !== symbol),
    }));
    const res = await fetch("/api/rebalance", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ buckets }),
    });
    if (res.ok) setConfig(await res.json());
  }

  const anyBreach = analysis.rows.some((r) => r.status !== "ok");

  return (
    <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl overflow-hidden h-full">
      <div className="px-5 pt-4 pb-3 flex items-baseline justify-between max-sm:px-4">
        <h2 className="text-base font-semibold text-white max-sm:shrink-0">레이어 배분</h2>
        <div className="flex items-baseline gap-3">
          <span className="text-xs text-gray-600 max-sm:hidden">테제 레이어별 비중 · 밴드(5/25) 이탈 시에만 행동</span>
          <button
            onClick={() => {
              setDraft(config.buckets.map((b) => ({ ...b })));
              setEditing((e) => !e);
            }}
            className="text-xs text-gray-600 hover:text-gray-300 transition-colors"
          >
            {editing ? "닫기" : "편집"}
          </button>
        </div>
      </div>

      {/* 버킷 테이블 */}
      <div className="border-y border-white/[0.08]">
        {!editing && <CashLayerRow cashKrw={cashKrw} totalAsset={totalAsset} />}
        {analysis.rows.map((r, i) => {
          const barColor = r.status === "over" ? "bg-rose-500/70" : r.status === "under" ? "bg-blue-500/70" : "bg-emerald-500/60";
          const pos = Math.min(Math.max(r.current, 0), 50) / 50 * 100;
          const lo = r.lower / 50 * 100, hi = Math.min(r.upper, 50) / 50 * 100;
          const isOpen = expanded.has(r.name);
          // 보유 중인 종목만, 평가액 내림차순
          const holdings = r.symbols
            .map((sym) => positions.find((p) => p.symbol === sym))
            .filter((p): p is Position => !!p)
            .sort((a, b) => b.market_value - a.market_value);
          return (
            <div key={r.name} className="border-b border-white/[0.05] last:border-0">
            <div
              className={`px-5 py-2.5 flex items-center gap-4 max-sm:px-4 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-2 ${!editing ? "cursor-pointer hover:bg-white/[0.02] transition-colors" : ""}`}
              onClick={() => !editing && toggleExpand(r.name)}
            >
              <div className="w-40 shrink-0 flex items-center gap-1.5 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0">
                {!editing && (
                  <svg
                    className={`h-3 w-3 shrink-0 text-gray-600 transition-transform ${isOpen ? "rotate-90" : ""}`}
                    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                  >
                    <polyline points="9 6 15 12 9 18" />
                  </svg>
                )}
                <div className="min-w-0">
                  <p className="text-sm text-gray-300 truncate">{r.name}</p>
                  <p className="text-xs text-gray-600">{holdings.length}종목 · {fmtMan(r.valueKrw)}</p>
                </div>
              </div>
              {editing ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-gray-500">목표</span>
                  <input
                    value={draft[i]?.target ?? r.target}
                    onChange={(e) => {
                      const d = [...draft];
                      d[i] = { ...d[i], target: parseFloat(e.target.value) || 0 };
                      setDraft(d);
                    }}
                    className="w-14 bg-gray-900/60 border border-white/[0.08] rounded-lg px-2 py-1 text-white text-right focus:outline-none focus:border-blue-500/50"
                  />
                  <span className="text-gray-500">% · 밴드 ±</span>
                  <input
                    value={Math.round((draft[i]?.band ?? r.band) * 100)}
                    onChange={(e) => {
                      const d = [...draft];
                      d[i] = { ...d[i], band: (parseFloat(e.target.value) || 0) / 100 };
                      setDraft(d);
                    }}
                    className="w-12 bg-gray-900/60 border border-white/[0.08] rounded-lg px-2 py-1 text-white text-right focus:outline-none focus:border-blue-500/50"
                  />
                  <span className="text-gray-500">%</span>
                </div>
              ) : (
                <>
                  {/* 밴드 게이지: 0~50% 스케일 */}
                  <div className="flex-1 relative h-4 bg-white/[0.04] rounded-full overflow-hidden max-sm:order-last max-sm:basis-full max-sm:flex-none">
                    <div className="absolute inset-y-0 bg-white/[0.07]" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
                    <div className="absolute inset-y-0 w-px bg-gray-400" style={{ left: `${r.target / 50 * 100}%` }} />
                    <div className={`absolute inset-y-0.5 w-2 rounded-full ${barColor}`} style={{ left: `calc(${pos}% - 4px)` }} />
                  </div>
                  <div className="w-40 shrink-0 text-right text-[13px] tabular-nums max-sm:w-auto">
                    <span className="text-white font-semibold">{r.current.toFixed(1)}%</span>
                    <span className="text-gray-600"> / {r.target}%</span>
                    <span className="text-gray-600 max-sm:hidden"> (±{r.threshold.toFixed(1)})</span>
                  </div>
                  <span className={`shrink-0 w-28 text-center text-xs px-2 py-1 rounded-full max-sm:w-auto ${
                    r.status === "over" ? "text-rose-400 bg-rose-500/10"
                    : r.status === "under" ? "text-blue-400 bg-blue-500/10"
                    : "text-emerald-400 bg-emerald-500/10"
                  }`}>
                    {r.status === "over" ? `초과 ${fmtMan(r.adjustKrw)}` : r.status === "under" ? `부족 ${fmtMan(-r.adjustKrw)}` : "밴드 내"}
                  </span>
                </>
              )}
            </div>

            {/* 레이어 내 종목 상세 */}
            {isOpen && !editing && (
              <div className="px-5 pb-3 pt-0.5">
                <div className="ml-[18px] max-sm:ml-0 rounded-xl bg-white/[0.02] border border-white/[0.05] divide-y divide-white/[0.04]">
                  {holdings.map((p) => {
                    const w = (p.market_value / totalAsset) * 100;
                    const inBucket = r.valueKrw > 0 ? (p.market_value / r.valueKrw) * 100 : 0;
                    const sellPlanned = r.sellPlanned === "all" || (Array.isArray(r.sellPlanned) && r.sellPlanned.includes(p.symbol));
                    return (
                      <div key={p.symbol} className="px-4 py-2 flex items-center gap-3">
                        <span className="w-14 shrink-0 text-[13px] font-medium text-gray-300">{p.symbol}</span>
                        <span className="w-32 shrink-0 text-xs text-gray-600 truncate max-sm:hidden">{p.name}</span>
                        {sellPlanned && (
                          <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">
                            매도 예정
                          </span>
                        )}
                        {/* 버킷 내 비중 바 */}
                        <div className="flex-1 h-2 bg-white/[0.04] rounded-full overflow-hidden">
                          <div className="h-full rounded-full bg-blue-500/50" style={{ width: `${Math.max(inBucket, 1)}%` }} />
                        </div>
                        <span className="w-24 shrink-0 text-right text-xs text-gray-500 tabular-nums max-sm:hidden">
                          버킷 내 {inBucket.toFixed(0)}%
                        </span>
                        <span className="w-16 shrink-0 text-right text-[13px] font-semibold text-white tabular-nums">
                          {w.toFixed(1)}%
                        </span>
                        <span className="w-20 shrink-0 text-right text-xs text-gray-500 tabular-nums">
                          {fmtMan(p.market_value)}
                        </span>
                        <span className={`w-14 shrink-0 text-right text-xs tabular-nums ${p.profit_rate >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                          {(p.profit_rate >= 0 ? "+" : "") + (p.profit_rate * 100).toFixed(0)}%
                        </span>
                      </div>
                    );
                  })}
                  {!holdings.length && (
                    <p className="px-4 py-2 text-xs text-gray-600">보유 종목 없음</p>
                  )}
                </div>
              </div>
            )}
            </div>
          );
        })}
        {editing && (
          <div className="px-5 py-3 flex items-center gap-3">
            <button onClick={saveDraft} className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 rounded-lg text-sm text-white transition-colors">
              저장
            </button>
            <span className="text-xs text-gray-600">
              목표 합 {draft.reduce((s, b) => s + (b.target || 0), 0).toFixed(0)}% (100% 필요) · 밴드는 상대값 — 5/25 규칙상 절대 5%p와 비교해 좁은 쪽 적용
            </span>
          </div>
        )}
      </div>

      {/* 실행 제안 */}
      <div className="px-5 py-4 grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div>
          <p className="text-sm text-gray-400 mb-2">이번 달 적립금 배분 제안 ({fmtMan(monthlySaving)})</p>
          {analysis.allocation.length ? (
            <div className="space-y-1">
              {analysis.allocation.map((a) => (
                <div key={a.name} className="flex items-center justify-between text-[13px]">
                  <span className="text-gray-400">{a.name}</span>
                  <span className="text-blue-400 font-medium tabular-nums">+{fmtMan(a.amountKrw)} 매수</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-gray-600">언더웨이트 버킷 없음 — 목표 비중대로 분산 매수</p>
          )}
          <Bullets items={["매도 없이 신규 자금으로 비중 수렴 (무세금 리밸런싱)", "부족분에 비례해 배분"]} />
        </div>
        <div>
          <p className="text-sm text-gray-400 mb-2">
            {analysis.overBuckets.length ? "매도 필요 시 — 절세(손실) 후보 우선" : "매도 불필요"}
          </p>
          {analysis.sellCandidates.length ? (
            <div className="space-y-1">
              {analysis.sellCandidates.map((c) => (
                <div key={c.symbol} className="flex items-center justify-between text-[13px]">
                  <span className="text-gray-400">{c.symbol} <span className="text-gray-600">({c.bucket})</span></span>
                  <span className="text-rose-400 tabular-nums">평가손 {fmtMan(c.pnl)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-gray-600">
              {analysis.overBuckets.length ? "초과 버킷에 손실 종목 없음 — 이익 매도는 연초(공제 리셋 후) 권장" : "모든 버킷이 밴드 안입니다."}
            </p>
          )}
          {analysis.overBuckets.length > 0 && (
            <Bullets items={[
              "올해 양도세 공제 소진 시 이익 실현엔 22% 과세",
              "손실 종목 매도 = 리밸런싱 + 절세 동시 달성",
              "매도 전 세금 시뮬레이터로 확인",
            ]} />
          )}
        </div>
      </div>

      {/* 미분류 종목 */}
      {analysis.unassigned.length > 0 && (
        <div className="px-5 pb-4">
          <p className="text-xs text-gray-600 mb-1.5">미분류 종목 — 버킷을 지정하면 계산에 포함됩니다</p>
          <div className="flex flex-wrap gap-2">
            {analysis.unassigned.map((p) => (
              <div key={p.symbol} className="flex items-center gap-1.5 text-[13px] bg-white/[0.03] rounded-lg px-2 py-1">
                <span className="text-gray-400">{p.symbol}</span>
                <select
                  defaultValue=""
                  onChange={(e) => e.target.value && assignSymbol(p.symbol, e.target.value)}
                  className="bg-gray-900/60 border border-white/[0.08] rounded px-1 py-0.5 text-xs text-gray-300 focus:outline-none"
                >
                  <option value="">버킷 선택</option>
                  {config.buckets.map((b) => (
                    <option key={b.name} value={b.name}>{b.name}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {!anyBreach && !editing && (
        <div className="px-5 pb-4 -mt-1">
          <Bullets items={["모든 버킷이 밴드 안 — 지금은 아무것도 하지 않는 것이 규칙", "월급일에 다시 확인"]} />
        </div>
      )}
    </div>
  );
});
