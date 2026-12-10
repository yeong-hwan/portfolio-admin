import { useCallback, useEffect, useState } from "react";

interface AuthStatus {
  ok: boolean;
  error?: string;
}

interface Props {
  onReconnected?: () => void;
}

export function TossAuthCard({ onReconnected }: Props) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/auth/status");
      setStatus((await res.json()) as AuthStatus);
    } catch (e) {
      setStatus({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/auth/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, clientSecret }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; kind?: string };
      if (res.ok) {
        setResult({ ok: true, message: "재연동 성공 — 새 키로 API 호출이 확인됐습니다" });
        setClientId("");
        setClientSecret("");
        onReconnected?.();
      } else {
        const hint =
          data.kind === "ip"
            ? " · 키는 저장됐지만 이 서버 IP가 토스 허용 목록에 없는 것으로 보입니다"
            : data.kind === "credentials"
              ? " · 발급받은 키 값을 다시 확인해주세요"
              : "";
        setResult({ ok: false, message: `검증 실패: ${data.error ?? "알 수 없는 오류"}${hint}` });
      }
      void check();
    } catch (err) {
      setResult({ ok: false, message: `요청 실패: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="px-4 py-3 rounded-xl border bg-white/[0.04] border-white/[0.06] text-gray-400">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm">
          <span
            className={`h-2 w-2 rounded-full flex-shrink-0 ${
              status === null ? "bg-gray-600" : status.ok ? "bg-emerald-400" : "bg-rose-400"
            }`}
          />
          <span className="text-gray-300 font-medium">토스 Open API 연동</span>
          <span className="text-xs">
            {status === null
              ? "확인 중..."
              : status.ok
                ? "정상"
                : status.error ?? "연동 실패"}
          </span>
        </div>
        <button
          onClick={() => void check()}
          disabled={checking}
          className="px-3 py-1.5 bg-gray-700/50 hover:bg-gray-600/50 disabled:opacity-50 text-gray-300 text-sm font-medium rounded-lg transition-all active:scale-95 whitespace-nowrap"
        >
          {checking ? "확인 중" : "재검증"}
        </button>
      </div>

      <form onSubmit={submit} className="mt-3 flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder="새 Client ID"
          autoComplete="off"
          className="flex-1 min-w-0 px-3 py-1.5 bg-gray-900/60 border border-white/[0.08] rounded-lg text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500/50"
        />
        <input
          type="password"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
          placeholder="새 Client Secret"
          autoComplete="off"
          className="flex-1 min-w-0 px-3 py-1.5 bg-gray-900/60 border border-white/[0.08] rounded-lg text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500/50"
        />
        <button
          type="submit"
          disabled={submitting || !clientId.trim() || !clientSecret.trim()}
          className="px-3 py-1.5 bg-blue-600/80 hover:bg-blue-600 disabled:bg-gray-700/50 disabled:text-gray-500 text-white text-sm font-medium rounded-lg transition-all active:scale-95 whitespace-nowrap"
        >
          {submitting ? "검증 중..." : "키 교체"}
        </button>
      </form>

      {result && (
        <p className={`mt-2 text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
