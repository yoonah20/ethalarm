// Express + cron + 캐시
// 알림 정책: cron은 매일 돌지만 알림은 존이 바뀔 때만 나간다. 의도적 설계다.

import express from 'express';
import cron from 'node-cron';
import { config } from './config.js';
import { fetchAllSources } from './sources.js';
import { buildReport, computePortfolio, toSnapshot } from './triggers.js';
import { lastSnapshot, loadHistory, appendSnapshot } from './store.js';
import { loadHoldings, parseHoldings, saveHoldings } from './holdings.js';
import { composeMessage, sendNotifications } from './notify.js';
import { renderDashboard } from './dashboard.js';

const CACHE_TTL_MS = 3 * 60 * 1000; // CoinGecko 무료 티어 레이트리밋 보호

let cache = null; // { report, fetchedAt }
let inFlight = null; // 동시 요청이 외부 API를 중복 호출하지 않게 잠근다

async function generateReport() {
  const [prev, holdings] = await Promise.all([lastSnapshot(), loadHoldings()]);
  const sources = await fetchAllSources();
  return buildReport(sources, prev, new Date(), holdings);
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

  if (!report.zone) {
    console.log(`[check:${reason}] 가격 소스 실패 — 존 판정 불가. 기록/알림 건너뜀.`);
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

app.listen(config.port, () => {
  console.log(`[server] http://localhost:${config.port} (tz=${config.tz})`);
});

cron.schedule(config.cronSchedule, () => {
  runCheck('cron').catch((err) => console.error('[cron] 체크 실패:', err));
}, { timezone: config.tz });
console.log(`[cron] "${config.cronSchedule}" (${config.tz}) 등록됨`);

// 부팅 시 캐시 예열 — 알림/기록 없이 리포트만 준비해 둔다.
getReport().catch((err) => console.error('[warmup] 실패:', err));
