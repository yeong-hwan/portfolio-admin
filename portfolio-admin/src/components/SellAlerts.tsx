import { memo, useEffect, useState } from "react";
import type { Position } from "../types";

type FundamentalStatus = "netDebtBurn" | "runwayAlert" | "runwayWatch" | "burnOk" | "compounder";

interface FundRow {
  symbol: string;
  netCash: number | null;
  runwayYears: number | null;
  status: FundamentalStatus;
}

interface Bucket {
  symbols: string[];
  sellPlanned?: "all" | string[];
}

interface DcaPlan {
  symbol: string;
  active: boolean;
  dailyKrw: number;
}

interface Alert {
  symbol: string;
  reason: string;
  weight: number;
  profitRate: number;
  sellPlanned: boolean;
  accumulating: boolean;
}

// 원칙 3장 편입 규칙 위반 — 순부채 번은 편입 금지, 런웨이 1.5년 미만은 증자 경보
const RULE_REASON: Partial<Record<FundamentalStatus, (r: FundRow) => string>> = {
  netDebtBurn: () => "순부채 + FCF 적자",
  runwayAlert: (r) => `런웨이 ${r.runwayYears?.toFixed(1)}년 < 1.5년`,
};

export const SellAlerts = memo(function SellAlerts({ positions }: { positions: Position[] }) {
  const [fund, setFund] = useState<FundRow[] | null>(null);
  const [buckets, setBuckets] = useState<Bucket[] | null>(null);
  const [plans, setPlans] = useState<DcaPlan[] | null>(null);
  const [open, setOpen] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/fundamentals").then((r) => r.json()).then((d) => setFund(d?.rows ?? [])).catch(() => setFund([]));
    fetch("/api/rebalance").then((r) => r.json()).then((d) => setBuckets(d?.buckets ?? [])).catch(() => setBuckets([]));
    fetch("/api/dca").then((r) => r.json()).then((d) => setPlans(d?.plans ?? [])).catch(() => setPlans([]));
  }, []);

  if (!fund || !buckets || !plans) return null;

  const total = positions.reduce((s, p) => s + p.market_value, 0);
  const planned = new Set(
    buckets.flatMap((b) => (b.sellPlanned === "all" ? b.symbols : b.sellPlanned ?? [])),
  );
  const active = new Set(plans.filter((p) => p.active).map((p) => p.symbol));
  const fundBy = new Map(fund.map((r) => [r.symbol, r]));

  const alerts: Alert[] = [];
  for (const p of positions) {
    const f = fundBy.get(p.symbol);
    const ruleReason = f && RULE_REASON[f.status]?.(f);
    const isPlanned = planned.has(p.symbol);
    const accumulating = active.has(p.symbol);
    const reason = ruleReason ?? (isPlanned && accumulating ? "매도 예정인데 적립 중" : null);
    if (!reason) continue;
    alerts.push({
      symbol: p.symbol,
      reason,
      weight: total > 0 ? (p.market_value / total) * 100 : 0,
      profitRate: p.profit_rate,
      sellPlanned: isPlanned,
      accumulating,
    });
  }
  if (alerts.length === 0) return null;
  alerts.sort((a, b) => Number(b.accumulating) - Number(a.accumulating) || b.weight - a.weight);

  const pending = alerts.filter((a) => a.accumulating || !a.sellPlanned).length;
  const totalWeight = alerts.reduce((s, a) => s + a.weight, 0);
  const isOpen = open ?? pending > 0;
  const now = new Date();
  const taxWindow = now.getMonth() === 0 ? "이번 달" : `${now.getFullYear() + 1}년 1월`;

  return (
    <div className={`rounded-xl border ${pending > 0 ? "bg-rose-500/[0.06] border-rose-500/25" : "bg-white/[0.04] border-white/[0.06]"}`}>
      <button
        onClick={() => setOpen(!isOpen)}
        className="w-full px-4 py-3 flex items-center justify-between gap-4 text-left"
      >
        <div className="flex items-center gap-2 text-sm">
          <span className={`h-2 w-2 rounded-full shrink-0 ${pending > 0 ? "bg-rose-400" : "bg-gray-500"}`} />
          <span className="text-gray-200 font-medium">정리 경보 {alerts.length}건</span>
          <span className="text-xs text-gray-500">
            비중 합계 {totalWeight.toFixed(1)}%
            {pending > 0 ? ` · 미조치 ${pending}건` : " · 전부 조치됨"}
          </span>
        </div>
        <span className="text-xs text-gray-500">{isOpen ? "접기" : "펼치기"}</span>
      </button>

      {isOpen && (
        <div className="px-4 pb-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9 gap-2">
            {alerts.map((a) => (
              <div key={a.symbol} className="rounded-lg bg-white/[0.03] border border-white/[0.06] px-3 py-2 text-xs">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm text-gray-200 font-medium">{a.symbol}</span>
                  <span className="tabular-nums">
                    <span className="text-gray-500">{a.weight.toFixed(1)}%</span>
                    <span className={`ml-1.5 ${a.profitRate >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {a.profitRate >= 0 ? "+" : ""}{(a.profitRate * 100).toFixed(0)}%
                    </span>
                  </span>
                </div>
                <p className="mt-0.5 text-gray-400 truncate" title={a.reason}>{a.reason}</p>
                <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
                  <span className={`px-1.5 py-0.5 rounded ${a.accumulating ? "text-rose-400 bg-rose-500/10" : "text-emerald-400 bg-emerald-500/10"}`}>
                    {a.accumulating ? "적립 중" : "적립 중단"}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded ${a.sellPlanned ? "text-gray-400 bg-white/[0.05]" : "text-amber-400 bg-amber-500/10"}`}>
                    {a.sellPlanned ? "매도 예정" : "미등록"}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-gray-600 leading-snug">
            조치 = 적립 중단 + 매도 예정 등록. 손실 종목 매도는 {taxWindow}에 같은 해 이익과 상계.
            적립 상태는 최근 7일 체결 기준이라 해지 후 일주일 안에 반영됩니다.
          </p>
        </div>
      )}
    </div>
  );
});
