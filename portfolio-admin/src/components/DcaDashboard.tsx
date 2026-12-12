import { useEffect, useState } from "react";
import { isMasked, useMasked, MASK } from "../lib/privacy";

interface DcaSegment {
  dailyKrw: number;
  from: string;
  to: string;
  days: number;
  investedKrw: number;
}

interface DcaPlan {
  symbol: string;
  currency: "KRW" | "USD";
  active: boolean;
  dailyKrw: number;
  since: string;
  lastDate: string;
  days: number;
  investedKrw: number;
  quantity: number;
  avgCostKrw: number;
  segments: DcaSegment[];
}

interface DcaData {
  asOf: string;
  dailyTotalKrw: number;
  activeCount: number;
  totalInvestedKrw: number;
  totalDays: number;
  plans: DcaPlan[];
  monthly: Array<{ month: string; investedKrw: number }>;
}

interface PositionLite {
  symbol: string;
  name: string;
  current_price: number;
}

function fmtKrw(v: number) {
  if (isMasked()) return MASK;
  return "₩" + Math.round(v).toLocaleString("ko-KR");
}

function fmtMan(v: number) {
  if (isMasked()) return MASK;
  const man = v / 10000;
  return (man >= 100 ? Math.round(man).toLocaleString("ko-KR") : man.toFixed(1)) + "만";
}

function pct(v: number) {
  return (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + "%";
}

function StatCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: "green" | "red" }) {
  const textColor = color === "green" ? "text-green-400" : color === "red" ? "text-red-400" : "text-white";
  return (
    <div className="bg-white/[0.04] rounded-xl p-4 flex flex-col gap-1">
      <span className="text-xs text-gray-500 uppercase tracking-wide">{label}</span>
      <span className={`text-xl font-bold ${textColor}`}>{value}</span>
      {sub && <span className="text-xs text-gray-500">{sub}</span>}
    </div>
  );
}

export function DcaDashboard({ positions }: { positions: PositionLite[] }) {
  useMasked();
  const [data, setData] = useState<DcaData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/dca")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => { setData(d); setLoading(false); })
      .catch((e) => { setError(e.message); setLoading(false); });
  }, []);

  if (loading) {
    return <div className="text-gray-500 text-sm text-center py-16">적립식 매수 내역 분석 중...</div>;
  }
  if (error || !data) {
    return <div className="text-rose-400 text-sm text-center py-16">{error ?? "데이터 없음"}</div>;
  }

  const priceBySymbol = new Map(positions.map((p) => [p.symbol, p]));

  // 평가: 현재 보유 중인 종목만 (매도한 종목의 모으기 수량은 평가 불가)
  let evalInvested = 0, evalValue = 0;
  const rows = data.plans.map((p) => {
    const pos = priceBySymbol.get(p.symbol);
    const valueKrw = pos ? p.quantity * pos.current_price : null;
    if (valueKrw != null) {
      evalInvested += p.investedKrw;
      evalValue += valueKrw;
    }
    return { ...p, pos, valueKrw, pnlPct: valueKrw != null ? valueKrw / p.investedKrw - 1 : null };
  });
  const evalPnl = evalValue - evalInvested;

  const months = data.monthly.slice(-8);
  const maxMonth = Math.max(...months.map((m) => m.investedKrw), 1);

  return (
    <main className="max-w-[1600px] mx-auto px-6 py-6 space-y-6 max-sm:px-3 max-sm:py-4 max-sm:space-y-4">
      {/* 요약 카드 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="일일 적립액 (활성)"
          value={fmtKrw(data.dailyTotalKrw)}
          sub={`월 환산 약 ${fmtMan(data.dailyTotalKrw * 21)} (21거래일)`}
        />
        <StatCard label="활성 플랜" value={`${data.activeCount}종목`} sub={`전체 ${data.plans.length}종목 · 적립 ${data.totalDays}일째`} />
        <StatCard label="누적 적립액" value={fmtMan(data.totalInvestedKrw)} sub={`기준일 ${data.asOf}`} />
        <StatCard
          label="적립분 평가손익"
          value={pct(evalInvested > 0 ? evalPnl / evalInvested : 0)}
          sub={`${fmtMan(evalInvested)} → ${fmtMan(evalValue)} (보유 종목만)`}
          color={evalPnl >= 0 ? "green" : "red"}
        />
      </div>

      {/* 월별 적립 추이 */}
      <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl p-5">
        <p className="text-xs text-gray-500 uppercase tracking-wide mb-3 max-sm:mb-6">월별 적립액</p>
        <div className="flex items-end gap-2 h-24">
          {months.map((m) => (
            <div key={m.month} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <span className="text-[10px] text-gray-400 max-sm:whitespace-nowrap max-sm:text-[9px]">{fmtMan(m.investedKrw)}</span>
              <div
                className="w-full rounded-t bg-blue-500/60"
                style={{ height: `${Math.max(4, (m.investedKrw / maxMonth) * 70)}px` }}
              />
              <span className="text-[10px] text-gray-500">{m.month.slice(2).replace("-", ".")}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 플랜 테이블 */}
      <div className="bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl p-5 max-sm:p-4">
        <div className="flex items-center justify-between mb-3 max-sm:flex-col max-sm:items-start max-sm:gap-1">
          <p className="text-xs text-gray-500 uppercase tracking-wide">종목별 모으기 플랜</p>
          <p className="text-[11px] text-gray-600">체결 원화 금액 1천원 반올림 · 3일 이상 반복 시 플랜으로 인식</p>
        </div>
        <div className="max-sm:overflow-x-auto max-sm:-mx-2 max-sm:px-2">
        <table className="w-full text-sm max-sm:whitespace-nowrap">
          <thead>
            <tr className="text-xs text-gray-500 border-b border-white/[0.08]">
              <th className="text-left py-2 font-medium">종목</th>
              <th className="text-right py-2 font-medium">일일 금액</th>
              <th className="text-left py-2 font-medium pl-4">금액 이력</th>
              <th className="text-right py-2 font-medium">시작일</th>
              <th className="text-right py-2 font-medium">매수일</th>
              <th className="text-right py-2 font-medium">누적 적립</th>
              <th className="text-right py-2 font-medium">평단가</th>
              <th className="text-right py-2 font-medium">수익률</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.symbol} className={`border-b border-white/[0.04] ${p.active ? "" : "opacity-45"}`}>
                <td className="py-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-white">{p.symbol}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                        p.active ? "bg-emerald-500/15 text-emerald-300" : "bg-gray-500/15 text-gray-400"
                      }`}
                    >
                      {p.active ? "진행 중" : `중단 ${p.lastDate.slice(5).replace("-", ".")}`}
                    </span>
                  </div>
                  {p.pos && <div className="text-[11px] text-gray-500 truncate max-w-[180px]">{p.pos.name}</div>}
                </td>
                <td className="text-right py-2 font-semibold text-white">{fmtKrw(p.dailyKrw)}</td>
                <td className="py-2 pl-4 text-xs text-gray-400">
                  {p.segments.map((s, i) => (
                    <span key={i}>
                      {i > 0 && <span className="text-gray-600"> → </span>}
                      {isMasked() ? MASK : (s.dailyKrw / 10000).toLocaleString("ko-KR") + "만"}
                    </span>
                  ))}
                </td>
                <td className="text-right py-2 text-gray-400">{p.since.slice(2)}</td>
                <td className="text-right py-2 text-gray-400">{p.days}일</td>
                <td className="text-right py-2 text-gray-300">{fmtMan(p.investedKrw)}</td>
                <td className="text-right py-2 text-gray-400">{fmtKrw(p.avgCostKrw)}</td>
                <td className={`text-right py-2 font-medium ${p.pnlPct == null ? "text-gray-600" : p.pnlPct >= 0 ? "text-green-400" : "text-red-400"}`}>
                  {p.pnlPct == null ? "—" : pct(p.pnlPct)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="text-[11px] text-gray-600 mt-3">
          수익률은 모으기로 매수한 수량 × 현재가 기준 (보유 종목만 · 분할 조정 반영). 수동 일시 매수는 집계에서 제외.
        </p>
      </div>
    </main>
  );
}
