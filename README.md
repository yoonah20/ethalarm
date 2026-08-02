# ETHALARM

ETH/BTC 비율 리밸런싱 트리거 감시 서비스.

BTC/ETH 비중을 언제 조정할지 감으로 판단하지 않기 위해, ETH/BTC 비율이 미리 정한
구간(존)을 넘을 때만 알림을 보낸다. 평소엔 잊고 살다가 알림이 오면 그때 판단한다.
**자동매매는 하지 않는다** — 판단과 실행은 사람이 한다.

- 매일 cron으로 체크하되 **알림은 존이 바뀔 때만** 발송 (알림 피로 방지, 의도적 설계)
- 펀더멘털(L1 수수료 점유율, 스테이블코인 체인 점유율)로 같은 비율이라도
  구조적 신호인지 매크로발 노이즈인지 해석
- 빈티지 오디오 리시버 페이스플레이트 컨셉의 대시보드 (반전 스케일 VU 미터)
- 외부 API 키 불필요 (CoinGecko + DefiLlama 무료 엔드포인트)

## 존 정의 (환경변수로 오버라이드 가능)

| 존 | 조건 (기본) | 의미 |
|---|---|---|
| REVIVAL | ratio ≥ 0.035 | 논지 부활 — ETH 홀드 유지/비중 확대 검토 |
| NEUTRAL | 0.025 < ratio < 0.035 | 관망 — 트리거 대기 |
| BREAKDOWN | ratio ≤ 0.025 | 구조적 이탈 경계 — ETH→BTC 트랜치 검토 |
| CAPITULATION | ratio ≤ 0.022 | 역방향 존 — 던지지 말 것 |

## 로컬 실행

```bash
npm install
cp .env.example .env    # 필요한 값 채우기 (전부 선택)
node src/index.js --once   # 한 번 체크하고 종료 (테스트용)
npm start                  # 서버 + cron 시작
```

- `GET /` 대시보드
- `GET /api/status` 현재 리포트 JSON
- `GET /api/history` 누적 기록
- `POST /api/holdings` 보유 수량 저장 (대시보드 폼에서 사용)
- `POST /api/refresh` 캐시 무시하고 즉시 갱신
- `GET /healthz` 헬스체크

### 보유 수량 수정

대시보드 Portfolio 표에서 수량을 직접 고치고 "수량 저장"을 누르면 된다.
값은 `DATA_DIR/holdings.json`에 저장되므로 **볼륨이 마운트돼 있어야 재배포 후에도
남는다.** `HOLD_*` 환경변수는 이 파일이 없을 때의 초기값으로만 쓰인다.

저장해도 시세를 다시 받지 않는다 — 캐시된 가격으로 평가액만 다시 계산하므로
CoinGecko 레이트리밋에 영향이 없다.

공개 URL로 띄웠다면 `EDIT_TOKEN`을 설정하는 걸 권장한다. 설정하면 저장할 때
토큰 입력란이 표시되고, 값이 맞아야 저장된다.

## Railway 배포

1. 이 저장소를 GitHub에 올리고 Railway에서 **New Project → Deploy from GitHub repo**.
   `railway.json`이 있어서 NIXPACKS 빌더, `npm start`, `/healthz` 헬스체크,
   실패 시 재시작이 자동 적용된다.

2. **⚠️ `TZ=Asia/Seoul` 환경변수 필수.**
   Railway 컨테이너는 UTC로 돈다. 이 값을 안 넣으면 `0 9 * * *` cron이
   한국 시각 **저녁 6시**에 뜬다. Variables 탭에서 반드시 설정할 것.

3. **⚠️ Volume 마운트 필수.**
   Service → Settings → **Volume을 `/data`에 마운트**하고 환경변수
   `DATA_DIR=/data`를 설정한다. 안 하면 **재배포할 때마다 기록(history.json)이
   전부 소실**되고, 직전 존 비교가 리셋되어 첫 체크 때 알림이 다시 나간다.

4. 알림 채널 설정 (선택, 둘 다 비우면 콘솔 출력만):
   - 텔레그램: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`
   - 디스코드: `DISCORD_WEBHOOK_URL`

5. 나머지 환경변수는 `.env.example` 참고 (존 경계, 보유 수량, cron 시각 등).

## 환경변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `TZ` | `Asia/Seoul` | 타임존 (Railway에서 필수 설정) |
| `CRON_SCHEDULE` | `0 9 * * *` | 일일 체크 cron |
| `ZONE_REVIVAL` | `0.035` | REVIVAL 경계 |
| `ZONE_BREAKDOWN` | `0.025` | BREAKDOWN 경계 |
| `ZONE_CAPITULATION` | `0.022` | CAPITULATION 경계 |
| `HOLD_BTC` / `HOLD_ETH` / `HOLD_AAVE` / `HOLD_TAO` | `10` / `200` / `200` / `50` | 보유 수량 초기값 (대시보드에서 고치면 그 값이 우선) |
| `EDIT_TOKEN` | — | 설정하면 대시보드 수량 수정 시 토큰 요구 |
| `TAX_DEADLINE` | `2026-12-31` | 비과세 창구 마감일 |
| `DATA_DIR` | `./data` | 기록 저장 경로 (Railway에선 `/data`) |
| `PORT` | `3000` | 서버 포트 |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | — | 텔레그램 알림 |
| `DISCORD_WEBHOOK_URL` | — | 디스코드 알림 |

## 데이터 소스에 대한 주의

DefiLlama의 수수료 수치는 이더리움 소각량의 **근사 프록시**일 뿐 정확한 수치가
아니다. 방향성 판단용으로만 쓴다. 각 소스는 개별적으로 격리되어 있어 하나가
실패해도 나머지 리포트는 정상 생성되며, 실패한 소스는 대시보드 상단에 표시된다.
