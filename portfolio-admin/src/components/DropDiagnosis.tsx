import { memo, useEffect, useState } from "react";

interface Diagnosis {
  portfolioDailyPct: number;
  priceDailyPct: number;
  fxDailyPct: number;
  qqqDailyPct: number | null;
  spyDailyPct: number | null;
  hyOas: { value: number; chg20d: number; stressed: boolean } | null;
  vixTerm: { vix: number; vix3m: number; backwardation: boolean } | null;
  cause: "market" | "fx" | "idiosyncratic" | "mixed" | "none";
  action: "accumulate" | "hold" | "inspect" | "calm";
  headline: string;
}

const ACTION_META: Record<Diagnosis["action"], { label: string; cls: string }> = {
  accumulate: { label: "모으기 유효", cls: "text-emerald-400 bg-emerald-500/10" },
  hold: { label: "관망 — 적립만", cls: "text-rose-400 bg-rose-500/10" },
  inspect: { label: "개별 점검", cls: "text-amber-400 bg-amber-500/10" },
  calm: { label: "평온", cls: "text-gray-400 bg-white/[0.06]" },
};

function pct(v: number | null | undefined): string {
  if (v == null) return "—";
  return `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;
}

function Dot({ bad }: { bad: boolean }) {
  return <span className={`inline-block w-1.5 h-1.5 rounded-full ${bad ? "bg-rose-400" : "bg-emerald-400"}`} />;
}

// 가로 한 줄 스트립 — 오늘 낙폭의 원인 분해(시장/환율/개별)와 모으기/관망 판정
export const DropDiagnosis = memo(function DropDiagnosis() {
  const [diag, setDiag] = useState<Diagnosis | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/drop-diagnosis")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => (d?.action ? setDiag(d) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  if (failed) {
    return (
      <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl px-5 py-3">
        <span className="text-sm text-gray-500">오늘 하락 진단 — 데이터를 불러오지 못했습니다</span>
      </div>
    );
  }
  if (!diag) {
    return (
      <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl px-5 py-3">
        <span className="text-sm text-gray-500">오늘 하락 진단 — 로딩 중...</span>
      </div>
    );
  }

  const meta = ACTION_META[diag.action];
  const sep = <span className="hidden xl:block w-px h-4 bg-white/[0.08]" />;

  return (
    <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl px-5 py-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
      <div className="flex items-center gap-2.5 shrink-0">
        <h2 className="text-sm font-semibold text-white">오늘 하락 진단</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${meta.cls}`}>{meta.label}</span>
      </div>
      <p className="text-[13px] text-gray-300 min-w-0">{diag.headline}</p>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 xl:ml-auto text-xs text-gray-500 tabular-nums">
        <span>
          내 포트 <span className={diag.portfolioDailyPct < 0 ? "text-rose-400" : "text-emerald-400"}>{pct(diag.portfolioDailyPct)}</span>
          {" = 주가 "}{pct(diag.priceDailyPct)}{" × 환율 "}{pct(diag.fxDailyPct)}
        </span>
        {sep}
        <span>QQQ {pct(diag.qqqDailyPct)} · SPY {pct(diag.spyDailyPct)}</span>
        {diag.hyOas && (
          <>
            {sep}
            <span className="flex items-center gap-1.5">
              <Dot bad={diag.hyOas.stressed} /> HY {diag.hyOas.value.toFixed(2)}%p ({diag.hyOas.chg20d >= 0 ? "+" : ""}{diag.hyOas.chg20d.toFixed(2)}/20일)
            </span>
          </>
        )}
        {diag.vixTerm && (
          <>
            {sep}
            <span className="flex items-center gap-1.5">
              <Dot bad={diag.vixTerm.backwardation} /> VIX {diag.vixTerm.vix.toFixed(1)} {diag.vixTerm.backwardation ? ">" : "<"} 3M {diag.vixTerm.vix3m.toFixed(1)}
            </span>
          </>
        )}
      </div>
    </div>
  );
});
