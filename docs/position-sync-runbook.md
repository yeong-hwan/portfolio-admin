# 포지션 갱신 러닝북 — 수동 매수·매도 후 대시보드/문서 동기화

> **트리거**: "종목 정리했어, 목록 다시 받아서 갱신해줘" 류의 요청.
> 수동으로 매수·매도한 뒤 대시보드와 원칙 문서를 현재 보유 상태에 맞추는 절차.

## 한눈에 보기

```
① 현재 보유 조회 → ② 주문 이력 재동기화 → ③ 변경 종목 확인
→ ④ 레이어 버킷 수정 → ⑤ 서버 재시작 + 검증 → ⑥ 원칙 문서 갱신 → ⑦ 커밋(승인 후)
```

---

## ① 현재 보유 조회

```bash
curl -s http://localhost:3001/api/snapshot
```

- `positions[].symbol / market_value`로 전체 목록·비중 출력.
- 서버가 안 떠 있으면: `cd portfolio-admin && { nohup npm run dev > /tmp/portfolio-dev.log 2>&1 & }` (3001/5173).

## ② 주문 이력 재동기화 (핵심 — 함정 3개)

주문 캐시(`data/orders-cache.json`)는 `fetchedUntil >= 어제`면 재수집을 건너뛰므로, 당일 체결은 강제로 당겨와야 한다.

1. **computed 캐시 삭제** — 주문 의존 결과물 전부:
   ```bash
   cd portfolio-admin/data/computed
   rm -f portfolio-candles.json cashflow.json performance-metrics.json \
         tax.json dividends.json fundamentals.json correlation.json \
         quant.json tqqq.json macro-sensitivity.json
   ```
2. **fetchedUntil 되돌리기** — `data/orders-cache.json`의 `fetchedUntil`을 며칠 전 날짜로 수정.
3. **서버 재시작** — `makeCached`는 메모리에도 캐시를 들고 있어서 파일만 지우면 이전 값이 그대로 응답됨.
4. **`/api/portfolio-candles` 호출** — 주문 동기화(`getOrders`)는 이 경로만 수행한다. `/api/cashflow` 등은 캐시 파일을 읽기만 함.

> ⚠️ 함정 요약: (1) 디스크 캐시만 지우면 메모리 캐시가 응답 (2) cashflow 호출로는 재동기화 안 됨 (3) 서버는 watch 모드가 아니라 코드 수정도 재시작 필요.

**검증**: `orders-cache.json`의 `fetchedUntil`이 오늘이고, 최근 체결에 이번 매매가 보이면 성공.

## ③ 변경 종목 확인

- 주문 전체를 시간순 리플레이(BUY +qty / SELL −qty, 0 이하 삭제) → 보유 목록 산출.
- **리플레이 결과 == ①의 스냅샷**이어야 정상. 차이가 나면 분할 이벤트나 누락 주문 의심.
- 산출물: **청산된 종목** / **신규 편입 종목** 리스트.

## ④ 레이어 버킷 수정 — `server/index.ts`의 `DEFAULT_REBALANCE`

- 청산 종목은 해당 버킷 `symbols`에서 제거.
- 신규 종목은 테제 레이어 판단 후 배정 — **애매하면 임의 배정하지 말고 사용자에게 물어볼 것** (과거 재분류는 전부 사용자 승인 거침).
- 예외: **TQQQ는 청산돼도 L5에 유지** (QQQ 드로다운 래더 전용 재진입 수단).
- ⚠️ `data/rebalance.json`이 존재하면 그 파일이 `DEFAULT_REBALANCE`보다 우선 — 있으면 json 쪽을 수정.

## ⑤ 서버 재시작 + 검증

```bash
pkill -f "portfolio-admin"; sleep 2
cd portfolio-admin && { nohup npm run dev > /tmp/portfolio-dev.log 2>&1 & }
```

체크리스트 (상태코드만 보지 말고 내용까지 — 메모리 원칙):

- [ ] `/api/rebalance` — 버킷에서 청산 종목 사라짐
- [ ] `/api/fundamentals` — 청산 종목 제외 + 신규 종목 포함, `failed: []`
      (심볼 목록은 주문 리플레이 기반이라 ②가 선행돼야 반영됨)
- [ ] `/api/snapshot` `/api/performance-metrics` `/api/tax` `/api/cashflow` `/api/dividends` 전부 200
- [ ] `/api/tax`의 `currentYear` — 이번 매도 손익이 실현익/공제 잔여에 반영됐는지
- [ ] 프런트 위젯에 종목명이 **하드코딩**된 곳이 없는지 — 과거 사례: LimitsMonitor 설명줄에 TQQQ가 고정 문자열로 남음 (2026-10-07 동적 나열로 수정). 새 위젯 추가 시 종목 나열은 반드시 positions에서 생성

## ⑥ 원칙 문서 갱신 — `docs/investment-principles.md` (gitignore 유지)

갱신 위치 (매도/편입이 건드리는 곳):

| 위치 | 내용 |
|---|---|
| 2장 레이어별 현황 | 해당 레이어 비중·종목 나열 갱신, 매도는 "YYYY-MM 매도 완료"로 기록 (행 삭제보다 기록 선호) |
| 3장 편입 원칙 | 종목 수(상한 25), 2% 미만 종목 수 괄호 갱신 |
| 8장 FCF 스코어카드 | 청산 종목 행·한줄평가 제거, 컴파운더/번 합계·종목 수 재계산, 경보 목록 갱신 |
| 10장 적립 플랜 | 매수 중단 사유에서 청산 종목 제거 |
| 11장 1월 실행 플랜 | 선행 실행된 항목에 "YYYY-MM-DD 선행 매도 완료" 표시, 세금 공제 현황(실현익/잔여) 숫자 갱신 |
| 12장 진단 요약 | 정리 완료 종목 반영 |

레이어별 현재 비중은 ①의 스냅샷으로 재계산해서 쓴다 (버킷 합산).

## ⑦ 마무리

- 변경 요약 보고: 청산/신규 종목, 레이어별 비중 vs 목표, 세금 공제 변화.
- **커밋은 사용자 승인 후** (`server/index.ts` 등 코드 변경분만 — 원칙 문서는 gitignore).

---

*최초 작성 2026-10-07 (FIG·NVO·BMNR·TQQQ 정리 때 확립). 절차가 바뀌면 이 문서를 갱신할 것.*
