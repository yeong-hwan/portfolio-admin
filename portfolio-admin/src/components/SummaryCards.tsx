import { memo } from "react";
import type { AccountSummary } from "../types";
import type { ExchangeRate } from "../hooks/usePortfolio";
import { isMasked, useMasked, MASK } from "../lib/privacy";

function fmt(n: number | undefined | null): string {
  if (isMasked()) return MASK;
  if (n == null || isNaN(n)) return "0";
  return n.toLocaleString("ko-KR", { maximumFractionDigits: 0 });
}

function pct(n: number | undefined | null): string {
  if (n == null || isNaN(n)) return "0.00%";
  return (n * 100).toFixed(2) + "%";
}

interface Props {
  summary: AccountSummary;
  exchangeRate: ExchangeRate | null;
}

export const SummaryCards = memo(function SummaryCards({ summary, exchangeRate }: Props) {
  useMasked(); // 마스킹 토글 시 리렌더 구독
  const profit = summary.evaluated_profit_amount;
  const profitPositive = profit >= 0;
  const profitColor = profitPositive ? "text-emerald-400" : "text-rose-400";
  const profitSign = profitPositive ? "+" : "";
  const rate = exchangeRate?.rate ?? null;
  const cashKrw = summary.orderable_amount_krw;
  const cashUsd = summary.orderable_amount_usd;
  const cashUsdKrw = cashUsd * (rate ?? 0); // 달러 현금의 원화 가치
  const cashTotal = cashKrw + cashUsdKrw;
  const totalWithCash = summary.total_asset_amount + cashTotal;

  return (
    <div className="flex gap-4">
      {/* 메인 블록: 총자산(포지션+현금) + 포지션 + 현금 + 평가손익 — 환율은 목표 행의 ExchangeRateCard로 분리 */}
      <div className="flex-1 min-w-0 bg-white/[0.05] backdrop-blur border border-white/[0.08] rounded-2xl py-4 flex items-stretch divide-x divide-white/[0.08] max-sm:grid max-sm:grid-cols-2 max-sm:gap-y-4 max-sm:divide-x-0">
        <div className="flex-1 min-w-0 px-5 flex flex-col justify-center max-sm:px-4">
          <p className="text-xs text-gray-400 uppercase tracking-widest mb-1.5">총 자산</p>
          <p className="text-sm sm:text-base lg:text-lg font-bold text-white truncate">
            ₩ {fmt(totalWithCash)}
          </p>
        </div>
        <div className="flex-1 min-w-0 px-5 flex flex-col justify-center max-sm:px-4">
          <p className="text-xs text-gray-400 uppercase tracking-widest mb-1.5">포지션</p>
          <p className="text-sm sm:text-base lg:text-lg font-bold text-white truncate">
            ₩ {fmt(summary.total_asset_amount)}
          </p>
        </div>
        <div className="flex-1 min-w-0 px-5 flex flex-col justify-center max-sm:px-4">
          <p className="text-xs text-gray-400 uppercase tracking-widest mb-1.5">현금</p>
          <p className="text-sm sm:text-base lg:text-lg font-bold text-white truncate">
            ₩ {fmt(cashTotal)}
          </p>
          <p className="text-xs font-medium text-gray-500 mt-0.5 truncate">
            $ {fmt(cashUsd)} (₩ {fmt(cashUsdKrw)})
          </p>
        </div>
        <div className="flex-1 min-w-0 px-5 flex flex-col justify-center max-sm:px-4">
          <p className="text-xs text-gray-400 uppercase tracking-widest mb-1.5">평가 손익</p>
          <p className={`text-sm sm:text-base lg:text-lg font-bold truncate ${profitColor}`}>
            {profitSign}₩ {fmt(profit)}
          </p>
          <p className={`text-xs font-medium mt-0.5 ${profitColor}`}>
            {profitSign}{pct(summary.profit_rate)}
          </p>
        </div>
      </div>
    </div>
  );
});

// 환율 카드 — 목표 카드 옆에 배치
export const ExchangeRateCard = memo(function ExchangeRateCard({ exchangeRate }: { exchangeRate: ExchangeRate | null }) {
  const rate = exchangeRate?.rate ?? null;
  return (
    <div className="w-36 shrink-0 bg-white/[0.03] backdrop-blur border border-white/[0.06] rounded-2xl px-5 py-4 flex flex-col justify-center gap-1 max-sm:w-auto max-sm:flex-row max-sm:items-baseline max-sm:gap-3 max-sm:py-3">
      <p className="text-[10px] text-gray-600 uppercase tracking-widest">USD/KRW</p>
      <p className="text-base font-semibold text-gray-400 whitespace-nowrap">
        {rate ? `₩ ${rate.toFixed(2)}` : "—"}
      </p>
      <p className="text-[10px] text-gray-600">
        {exchangeRate?.timestamp
          ? new Date(exchangeRate.timestamp).toLocaleDateString("ko-KR")
          : "로딩 중"}
      </p>
    </div>
  );
});
