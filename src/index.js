// Express + cron + 캐시
// 알림 정책: cron은 매일 돌지만 알림은 존이 바뀔 때만 나간다. 의도적 설계다.

import express from 'express';
import cron from 'node-cron';
import { config } from './config.js';
import { fetchAllSources } from './sources.js';
import { buildReport, computePortfolio, toSnapshot } from './triggers.js';
import {
  lastSnapshot,
  loadHistory,
  appendSnapshot,
  loadLastPrices,
  saveLastPrices,
} from './store.js';
import { loadHoldings, parseHoldings, saveHoldings } from './holdings.js';
import { composeMessage, sendNotifications } from './notify.js';
import { renderDashboard } from './dashboard.js';

// CoinGecko 무료 티어 레이트리밋 보호. 짧게 잡으면 대시보드를 새로고침할 때마다
// 외부 호출이 나가 429를 자초한다.
const CACHE_TTL_MS = 10 * 60 * 1000;

// cron이 시세를 못 받았을 때 다시 시도하는 간격. 하루 한 번뿐인 체크라
// 429 한 번에 그날 알림을 통째로 놓치면 안 된다.
const CHECK_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let cache = null; // { report, fetchedAt }
let inFlight = null; // 동시 요청이 외부 API를 중복 호출하지 않게 잠근다

async function generateReport() {
  const [prev, holdings, lastPrices] = await Promise.all([
    lastSnapshot(),
    loadHoldings(),
    loadLastPrices(),
  ]);
  const sources = await fetchAllSources();
  if (sources.prices?.ok) await saveLastPrices(sources.prices.data);
  return buildReport(sources, prev, new Date(), holdings, lastPrices);
}

function getReport({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return Promise.resolve(cache.report);
  }
  if (inFlight) return inFlight;
  inFlight = generateReport()
    .then((report) => {
      cache = { report, fetchedAt: Date.now() };
      return report;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

// 일일 체크: 존 판정 → 직전 기록과 비교 → 바뀌었을 때만 발송 → 스냅샷 기록
async function runCheck(reason) {
  const prev = await lastSnapshot();
  const report = await getReport({ force: true });

  // 마지막 성공 시세로 화면은 채우지만, 기록과 발송은 신선한 시세로만 한다.
  // 오래된 값으로 트리거가 울리거나 존 유지로 오판하면 안 된다.
  if (!report.zone || report.pricesStale) {
    const why = report.pricesStale ? '시세가 오래됨(폴백 표시 중)' : '가격 소스 실패';
    console.log(`[check:${reason}] ${why} — 존 판정 보류. 기록/알림 건너뜀.`);
    return report;
  }

  if (report.zone !== prev?.zone) {
    console.log(
      `[check:${reason}] 존 변경 ${prev?.zone ?? '(첫 기록)'} → ${report.zone} — 알림 발송`,
    );
    await sendNotifications(composeMessage(report, prev?.zone ?? null));
  } else {
    // 존 유지 시 발송하지 않는 건 의도적 정책이다. 매일 발송으로 "고치지" 말 것.
    console.log(
      `[check:${reason}] 존 유지 (${report.zone}, ratio=${report.ratio.toFixed(5)}) — 알림 없음`,
    );
  }

  await appendSnapshot(toSnapshot(report));
  return report;
}

// cron 전용. 시세를 못 받으면 간격을 늘려가며 다시 시도한다.
async function runCheckWithRetry(reason) {
  for (let attempt = 0; ; attempt += 1) {
    const report = await runCheck(reason);
    if (report.zone && !report.pricesStale) return report;
    if (attempt >= CHECK_RETRY_DELAYS_MS.length) {
      console.error(`[check:${reason}] 재시도 모두 실패 — 오늘 체크를 건너뜁니다.`);
      return report;
    }
    const wait = CHECK_RETRY_DELAYS_MS[attempt];
    console.log(`[check:${reason}] ${wait / 1000}초 후 재시도 (${attempt + 1}/${CHECK_RETRY_DELAYS_MS.length})`);
    await sleep(wait);
  }
}

// ── --once: 한 번만 돌고 종료 (로컬 테스트용) ───────────────────
if (process.argv.includes('--once')) {
  const report = await runCheck('once');
  console.log(JSON.stringify(toSnapshot(report), null, 2));
  process.exit(0);
}

// ── 서버 ────────────────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false }));

app.get('/', async (req, res) => {
  try {
    const [report, history] = await Promise.all([getReport(), loadHistory()]);
    res.type('html').send(renderDashboard(report, history, { notice: req.query.saved }));
  } catch (err) {
    console.error('[dashboard] 렌더링 실패:', err);
    res.status(500).type('text/plain').send(`dashboard error: ${err?.message ?? err}`);
  }
});

app.get('/api/status', async (_req, res) => {
  try {
    res.json(await getReport());
  } catch (err) {
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

app.get('/api/history', async (_req, res) => {
  res.json(await loadHistory());
});

// 보유 수량 수정. 시세를 다시 받지 않고 캐시된 가격으로 평가액만 다시 계산한다
// (CoinGecko 레이트리밋 보호). 저장 자체는 DATA_DIR/holdings.json.
app.post('/api/holdings', async (req, res) => {
  const wantsJson = req.get('accept')?.includes('application/json');
  const fail = (status, message) => {
    if (wantsJson) return res.status(status).json({ error: message });
    return res.redirect(303, `/?saved=${status === 403 ? 'forbidden' : 'invalid'}`);
  };

  if (config.editToken && req.body?.token !== config.editToken) {
    return fail(403, '수정 토큰이 올바르지 않습니다');
  }

  let next;
  try {
    next = parseHoldings(req.body);
  } catch (err) {
    return fail(400, err?.message ?? '입력이 올바르지 않습니다');
  }

  try {
    await saveHoldings(next);
  } catch (err) {
    console.error('[holdings] 저장 실패:', err?.message ?? err);
    return fail(500, '저장에 실패했습니다 (볼륨 마운트를 확인하세요)');
  }

  if (cache?.report) {
    cache.report.holdings = next;
    cache.report.portfolio = computePortfolio(
      cache.report.prices ? { ok: true, data: cache.report.prices } : { ok: false },
      next,
    );
  }
  console.log('[holdings] 수량 갱신:', JSON.stringify(next));

  if (wantsJson) return res.json({ ok: true, holdings: next });
  return res.redirect(303, '/?saved=1');
});

app.post('/api/refresh', async (_req, res) => {
  try {
    res.json(await getReport({ force: true }));
  } catch (err) {
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

const server = app.listen(config.port, () => {
  console.log(`[server] http://localhost:${config.port} (tz=${config.tz})`);
});

const cronTask = cron.schedule(config.cronSchedule, () => {
  runCheckWithRetry('cron').catch((err) => console.error('[cron] 체크 실패:', err));
}, { timezone: config.tz });
console.log(`[cron] "${config.cronSchedule}" (${config.tz}) 등록됨`);

// 재배포 시 Railway는 기존 컨테이너에 SIGTERM을 보낸다. 핸들러가 없으면 Node가
// 종료 코드 143(비정상)으로 죽어 배포가 "crashed"로 잡힌다. 정상 종료(exit 0)로
// 마무리해 재배포마다 크래시 알람이 뜨지 않게 한다.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} 수신 — 정상 종료합니다.`);
  cronTask.stop();
  server.close(() => process.exit(0));
  // 열린 커넥션이 남아 close 콜백이 지연돼도 배포가 막히지 않도록 상한을 둔다.
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// 외부 API 일시 오류 같은 처리되지 않은 거부가 프로세스를 통째로 죽이지 않게 한다.
// 이 서비스의 철학과 같다 — 소스 하나가 실패해도 서비스는 살아 있어야 한다.
process.on('unhandledRejection', (reason) => {
  console.error('[process] 처리되지 않은 거부:', reason);
});

// 부팅 시 캐시 예열 — 알림/기록 없이 리포트만 준비해 둔다.
getReport().catch((err) => console.error('[warmup] 실패:', err));
