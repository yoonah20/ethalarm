// HTML 렌더링 — 빈티지 오디오 리시버 페이스플레이트 컨셉
// 시그니처 요소는 VU 미터. 스케일은 의도적으로 반전되어 있다:
// 진짜 VU 미터는 위쪽이 레드존이지만 ETH/BTC는 아래쪽(낮은 비율)이 위험 구간이라
// 왼쪽(낮은 비율)에 레드존을 인쇄한다. 버그가 아니다. 되돌리지 말 것.

import { config, ZONE_META, ZONE_ORDER } from './config.js';
import {
  DEFINITIONS,
  TREND_PCT_THRESHOLD,
  boundaryCopy,
  durationCopy,
  fundamentalsCopy,
  fxCopy,
  trendCopy,
  triggerChecklist,
} from './copy.js';

const PALETTE = {
  panel: '#241F1B',
  panel2: '#2E2823',
  panel3: '#38312A',
  silk: '#DCD3C0',
  silkDim: '#8A8175',
  amber: '#D9A441',
  oxblood: '#A8412C',
  sage: '#7C9670',
};

const ZONE_COLOR = {
  sage: PALETTE.sage,
  amber: PALETTE.amber,
  oxblood: PALETTE.oxblood,
  dim: PALETTE.silkDim,
};

// ── VU 미터 기하 ────────────────────────────────────────────────
const VU = {
  min: 0.015,
  max: 0.05,
  sweepDeg: 58, // 바늘 스윕: -58° ~ +58°
  cx: 210,
  cy: 240,
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function angleFor(ratio) {
  const t = (clamp(ratio, VU.min, VU.max) - VU.min) / (VU.max - VU.min);
  return -VU.sweepDeg + t * 2 * VU.sweepDeg;
}

function polar(r, deg) {
  const rad = (deg * Math.PI) / 180;
  return [VU.cx + r * Math.sin(rad), VU.cy - r * Math.cos(rad)];
}

function arcPath(r, fromDeg, toDeg) {
  const [x0, y0] = polar(r, fromDeg);
  const [x1, y1] = polar(r, toDeg);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// ── 포맷터 ──────────────────────────────────────────────────────
const fmt = {
  ratio: (n) => (n == null ? '—' : n.toFixed(5)),
  usd: (n) => (n == null ? '—' : `$${Math.round(n).toLocaleString('en-US')}`),
  usdCompact: (n) =>
    n == null
      ? '—'
      : `$${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)}`,
  pct: (n) => (n == null ? '—' : `${n.toFixed(1)}%`),
  pp: (n) => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%p`),
  pp2: (n) => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`),
  qty: (n) => (n == null ? '—' : n.toLocaleString('en-US')),
  // 단가는 자릿수가 자산마다 크게 달라서(BTC 6만 / TAO 200) 소수 자리를 값에 맞춘다
  unit: (n) =>
    n == null
      ? '—'
      : `$${n.toLocaleString('en-US', {
          minimumFractionDigits: n >= 1000 ? 0 : n >= 1 ? 2 : 4,
          maximumFractionDigits: n >= 1000 ? 0 : n >= 1 ? 2 : 4,
        })}`,
  krwEok: (n) => (n == null || n <= 0 ? '—' : `${(n / 1e8).toFixed(1)}억 원`),
};

function renderVuMeter(report) {
  const zones = report.zones;
  const ratio = report.ratio;

  // 존 밴드 인쇄 — 왼쪽(낮은 비율)이 레드존인 반전 스케일
  const bands = [
    { from: VU.min, to: zones.capitulation, color: PALETTE.oxblood }, // 역방향
    { from: zones.capitulation, to: zones.breakdown, color: PALETTE.amber }, // 이탈경계
    { from: zones.breakdown, to: zones.revival, color: '#9A917F' }, // 관망(회색)
    { from: zones.revival, to: VU.max, color: PALETTE.sage }, // 부활
  ];
  const bandArcs = bands
    .filter((b) => b.to > b.from)
    .map(
      (b) =>
        `<path d="${arcPath(178, angleFor(b.from), angleFor(b.to))}" stroke="${b.color}" stroke-width="9" fill="none"/>`,
    )
    .join('\n      ');

  // 눈금: 0.005 간격
  const ticks = [];
  for (let v = VU.min; v <= VU.max + 1e-9; v += 0.005) {
    const a = angleFor(v);
    const [x1, y1] = polar(156, a);
    const [x2, y2] = polar(170, a);
    const [tx, ty] = polar(140, a);
    ticks.push(
      `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#4A3F33" stroke-width="1.6"/>`,
      `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" class="vu-tick-label">${v.toFixed(3)}</text>`,
    );
  }

  const needleAngle = ratio == null ? -VU.sweepDeg : angleFor(ratio);
  const noSignal =
    ratio == null
      ? `<text x="${VU.cx}" y="120" text-anchor="middle" class="vu-nosignal">NO SIGNAL</text>`
      : '';

  return `<svg viewBox="0 0 420 300" role="img" aria-label="ETH/BTC 비율 VU 미터. 현재 ${ratio == null ? '신호 없음' : ratio.toFixed(5)}. 왼쪽이 위험 구간인 반전 스케일.">
      <defs>
        <linearGradient id="vu-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#F2E8CF"/>
          <stop offset="1" stop-color="#DFD1AB"/>
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="408" height="288" rx="12" fill="#1B1714"/>
      <rect x="12" y="12" width="396" height="276" rx="8" fill="url(#vu-face)"/>
      ${bandArcs}
      <path d="${arcPath(170, -VU.sweepDeg, VU.sweepDeg)}" stroke="#4A3F33" stroke-width="1.6" fill="none"/>
      ${ticks.join('\n      ')}
      <text x="${VU.cx}" y="200" text-anchor="middle" class="vu-legend">ETH / BTC RATIO</text>
      <text x="66" y="278" text-anchor="start" class="vu-side" fill="${PALETTE.oxblood}">◀ CAPITULATION</text>
      <text x="354" y="278" text-anchor="end" class="vu-side" fill="${PALETTE.sage}">REVIVAL ▶</text>
      ${noSignal}
      <g class="vu-needle" style="--needle-angle:${needleAngle.toFixed(2)}deg">
        <line x1="${VU.cx}" y1="${VU.cy}" x2="${VU.cx}" y2="78" stroke="#31241E" stroke-width="3" stroke-linecap="round"/>
      </g>
      <circle cx="${VU.cx}" cy="${VU.cy}" r="11" fill="#241F1B" stroke="#4A3F33" stroke-width="2"/>
    </svg>`;
}

// ── 요약 스트립 (history.json만 사용, 새 API 호출 없음) ─────────
const fallbackCard = (label, text) => `<div class="strip" style="--edge:${PALETTE.silkDim}">
        <div class="strip-label legend">${esc(label)}</div>
        <div class="strip-value mono">—</div>
        <div class="strip-sub">${esc(text)}</div>
      </div>`;

function sparklineSvg(points, color) {
  const w = 150;
  const h = 38;
  const pad = 3;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min;
  const step = (w - 2 * pad) / (points.length - 1);
  const coords = points
    .map((v, i) => {
      const x = pad + i * step;
      const y = span === 0 ? h / 2 : h - pad - ((v - min) / span) * (h - 2 * pad);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" preserveAspectRatio="none" aria-hidden="true"><polyline points="${coords}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// 30일 내 비율 기록 + 현재 비율 → 스파크라인 점, 변화율, 하루 평균 변화 속도.
// 추세 카드와 경계 카드가 같이 쓴다 (경계 도달 추정에 속도가 필요하다).
function trendSeries(report, history) {
  const cutoff = Date.now() - 30 * 86_400_000;
  const rows = history
    .filter((h) => typeof h.ratio === 'number' && Date.parse(h.at) >= cutoff)
    .map((h) => ({ t: Date.parse(h.at), ratio: h.ratio }));
  if (report.ratio != null) rows.push({ t: Date.now(), ratio: report.ratio });
  // 점 2개(기록 1건 + 현재)로는 추세선을 긋지 않는다. 직전 샘플 하나와 이어봐야
  // 방향처럼 보일 뿐이라 카드는 "기록 축적 중"으로 남긴다.
  if (rows.length < 3) return null;

  const first = rows[0];
  const last = rows[rows.length - 1];
  const spanDays = (last.t - first.t) / 86_400_000;
  return {
    points: rows.map((r) => r.ratio),
    first: first.ratio,
    last: last.ratio,
    changePct: ((last.ratio - first.ratio) / first.ratio) * 100,
    ratioPerDay: spanDays > 0 ? (last.ratio - first.ratio) / spanDays : null,
  };
}

const noteHtml = (text) => (text ? `<p class="strip-note">${esc(text)}</p>` : '');

// 색 기준은 문구 기준(±3%)과 같아야 한다. 부호만 보고 칠하면 -0.1%/+0.1% 같은
// 노이즈에도 카드가 초록↔빨강으로 뒤집혀, 평소 조용해야 할 화면이 매번 경고색이
// 된다. 그러면 알림을 매일 보내는 것과 같은 효과가 나서 정작 진짜 하락이 찍힌 날
// 눈에 안 들어온다. 방향이 없으면 색을 입히지 않는다.
function trendColor(changePct) {
  if (changePct > TREND_PCT_THRESHOLD) return PALETTE.sage;
  if (changePct < -TREND_PCT_THRESHOLD) return PALETTE.oxblood;
  return null;
}

// 1. 30일 추세 — 비율 히스토리 스파크라인 + 시작값 대비 변화율
function renderTrendCard(series) {
  if (!series) return fallbackCard('30D Trend', '기록 축적 중');
  const { points, first, last, changePct } = series;
  const color = trendColor(changePct);
  const line = color ?? PALETTE.silkDim;
  return `<div class="strip" style="--edge:${line}">
        <div class="strip-label legend">30D Trend</div>
        <div class="strip-value mono"${color ? ` style="color:${color}"` : ''}>${fmt.pp2(changePct)}</div>
        ${sparklineSvg(points, line)}
        <div class="strip-sub">${first.toFixed(5)} → ${last.toFixed(5)} · 표본 ${points.length}건</div>
        ${noteHtml(trendCopy(changePct))}
      </div>`;
}

// 2. 다음 경계까지 거리 — 가장 가까운 존 경계까지의 % + 근접도 바 (5% 이내 amber)
function renderBoundaryCard(report, series) {
  if (report.ratio == null) return fallbackCard('Next Boundary', '가격 데이터 없음');
  const bounds = [
    { name: 'CAPITULATION', value: report.zones.capitulation },
    { name: 'BREAKDOWN', value: report.zones.breakdown },
    { name: 'REVIVAL', value: report.zones.revival },
  ];
  const nearest = bounds.reduce((a, b) =>
    Math.abs(report.ratio - b.value) < Math.abs(report.ratio - a.value) ? b : a,
  );
  const distPct = (Math.abs(report.ratio - nearest.value) / report.ratio) * 100;
  const near = distPct <= 5;
  const barColor = near ? PALETTE.amber : PALETTE.silkDim;
  // 근접도: 경계에서 20% 이상 떨어지면 0, 경계선상이면 100
  const fillPct = Math.max(0, Math.min(1, 1 - distPct / 20)) * 100;
  const direction =
    nearest.value > report.ratio ? '위로' : nearest.value < report.ratio ? '아래로' : '경계선상';
  return `<div class="strip" style="--edge:${barColor}">
        <div class="strip-label legend">Next Boundary</div>
        <div class="strip-value mono"${near ? ` style="color:${PALETTE.amber}"` : ''}>${distPct.toFixed(1)}%</div>
        <div class="prox-bar"><span style="width:${fillPct.toFixed(0)}%;background:${barColor}"></span></div>
        <div class="strip-sub">${esc(nearest.name)} 경계 ${nearest.value.toFixed(5)}까지 (${direction})</div>
        ${noteHtml(
          boundaryCopy({
            ratio: report.ratio,
            boundaryValue: nearest.value,
            distPct,
            ratioPerDay: series?.ratioPerDay ?? null,
          }),
        )}
      </div>`;
}

// 3. 현재 존 체류 일수 — history를 뒤에서부터 훑어 존 변경 시점을 찾는다
function renderDurationCard(report, history) {
  const zoned = history.filter((h) => h.zone && h.at);
  if (zoned.length === 0) return fallbackCard('Zone Duration', '기록 축적 중');

  const currentZone = report.zone ?? zoned[zoned.length - 1].zone;
  let i = zoned.length - 1;
  if (zoned[i].zone !== currentZone) {
    // 존이 방금 바뀌었고 아직 스냅샷 전 — 오늘 진입으로 본다
    return `<div class="strip" style="--edge:${ZONE_COLOR[ZONE_META[currentZone].color]}">
        <div class="strip-label legend">Zone Duration</div>
        <div class="strip-value mono">1일</div>
        <div class="strip-sub">${esc(currentZone)} 오늘 진입 · 직전 존 ${esc(zoned[i].zone)}</div>
        ${noteHtml(durationCopy(1))}
      </div>`;
  }
  while (i > 0 && zoned[i - 1].zone === currentZone) i -= 1;
  const prevZone = i > 0 ? zoned[i - 1].zone : null;
  const entered = Date.parse(zoned[i].at);
  const days = Math.max(1, Math.floor((Date.now() - entered) / 86_400_000) + 1);
  return `<div class="strip" style="--edge:${ZONE_COLOR[ZONE_META[currentZone].color]}">
        <div class="strip-label legend">Zone Duration</div>
        <div class="strip-value mono">${days}일</div>
        <div class="strip-sub">${esc(currentZone)} 체류 중 · 직전 존 ${prevZone ? esc(prevZone) : '기록 없음'}</div>
        ${noteHtml(durationCopy(days))}
      </div>`;
}

function renderSummary(report, history, series) {
  return `<section aria-label="요약 스트립">
      <div class="strips">
        ${renderTrendCard(series)}
        ${renderBoundaryCard(report, series)}
        ${renderDurationCard(report, history)}
      </div>
    </section>`;
}

// 마지막 성공 시세의 나이를 사람이 읽는 문구로
function staleAge(report) {
  const ms = report.pricesAgeMs;
  if (!report.pricesStale || !Number.isFinite(ms)) return null;
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `${mins}분 전 시세`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest === 0 ? `${hours}시간 전 시세` : `${hours}시간 ${rest}분 전 시세`;
}

function renderFailures(report) {
  const failures = report.failures;
  if (!failures?.length) return '';
  const SOURCE_LABEL = {
    prices: 'CoinGecko 가격',
    fees: 'DefiLlama 수수료',
    stables: 'DefiLlama 스테이블코인',
  };
  const items = failures
    .map((f) => `<li><strong>${esc(SOURCE_LABEL[f.name] ?? f.name)}</strong> — ${esc(f.error)}</li>`)
    .join('');
  const age = staleAge(report);
  const tail = age
    ? `<p><strong class="stale-strong">${esc(age)}</strong>로 화면을 채웠습니다. 존 판정과 알림은 이 값으로 하지 않습니다 — 시세가 복구되면 자동으로 갱신됩니다.</p>`
    : '<p>실패한 소스를 제외한 나머지 데이터로 리포트를 생성했습니다.</p>';
  return `<div class="failures" role="alert">
      <span class="legend">Signal Loss</span>
      <ul>${items}</ul>
      ${tail}
    </div>`;
}

function renderZoneList(report) {
  return ZONE_ORDER.map((z) => {
    const meta = ZONE_META[z];
    const active = report.zone === z;
    const color = ZONE_COLOR[meta.color];
    return `<div class="zone-item${active ? ' active' : ''}" style="--lamp:${color}">
        <span class="lamp" aria-hidden="true"></span>
        <span class="zone-name">${z}</span>
        <span class="zone-kr">${esc(meta.label)}</span>
      </div>`;
  }).join('');
}

function renderReadout(report) {
  const updated = new Date(report.generatedAt).toLocaleString('ko-KR', {
    timeZone: config.tz,
  });
  const priceRows = report.prices
    ? `<div class="price-row mono">BTC ${fmt.usd(report.prices.BTC.usd)} · ETH ${fmt.usd(report.prices.ETH.usd)}</div>`
    : '<div class="price-row mono">가격 데이터 없음</div>';
  const advice = report.zoneMeta
    ? `<p class="advice">${esc(report.zoneMeta.advice)}</p>`
    : '<p class="advice">가격 소스 실패로 존 판정을 할 수 없습니다.</p>';
  const age = staleAge(report);
  const staleBadge = age
    ? `<div class="stale-badge legend">⚠ ${esc(age)} · 갱신 대기 중</div>`
    : '';

  return `<div class="readout">
      <div class="legend">Zone Selector</div>
      <div class="zone-list">${renderZoneList(report)}</div>
      <div class="ratio-big mono${age ? ' stale' : ''}">${fmt.ratio(report.ratio)}</div>
      ${staleBadge}
      ${priceRows}
      ${advice}
      <div class="updated legend">Last Update · <span class="mono">${esc(updated)}</span></div>
    </div>`;
}

const edgeColor = (score) =>
  score === 1 ? PALETTE.sage : score === -1 ? PALETTE.oxblood : PALETTE.silkDim;

function renderStrips(report) {
  const f = report.fundamentals;
  const fees = report.fees;
  const stables = report.stables;

  const feeShare = f.components.feeShare;
  const stableShare = f.components.stableShare;

  const strips = [
    {
      label: 'L1 Fee Share (24h)',
      value: fees ? fmt.pct(fees.ethSharePct24h) : '—',
      sub: feeShare
        ? `30일 평균 대비 ${fmt.pp(feeShare.diffPp)}`
        : '소스 실패로 데이터 없음',
      edge: edgeColor(feeShare?.score ?? 0),
    },
    {
      label: 'L1 Fees 24h',
      value: fees ? fmt.usdCompact(fees.ethTotal24h) : '—',
      sub: '이더리움 L1 24시간 수수료 (소각량의 근사 프록시)',
      edge: PALETTE.silkDim,
    },
    {
      label: 'Stablecoin Share',
      value: stables ? fmt.pct(stables.ethSharePct) : '—',
      sub: stableShare
        ? stableShare.deltaPp == null
          ? stableShare.text
          : `직전 기록 대비 ${fmt.pp(stableShare.deltaPp)}`
        : '소스 실패로 데이터 없음',
      edge: edgeColor(stableShare?.score ?? 0),
    },
  ];

  const cells = strips
    .map(
      (s) => `<div class="strip" style="--edge:${s.edge}">
        <div class="strip-label legend">${esc(s.label)}</div>
        <div class="strip-value mono">${esc(s.value)}</div>
        <div class="strip-sub">${esc(s.sub)}</div>
      </div>`,
    )
    .join('');
  return `<section aria-label="펀더멘털 지표">
      <h2 class="legend section-title">Fundamentals</h2>
      <div class="strips">${cells}</div>
    </section>`;
}

function renderVerdict(report, series) {
  const f = report.fundamentals;
  const color = f.score > 0 ? PALETTE.sage : f.score < 0 ? PALETTE.oxblood : PALETTE.silkDim;
  const sign = f.score > 0 ? `+${f.score}` : `${f.score}`;
  const items = [...f.reasons, ...f.notes].map((r) => `<li>${esc(r)}</li>`).join('');
  return `<section class="verdict" style="--edge:${color}" aria-label="펀더멘털 판정">
      <h2 class="legend section-title">Fundamental Verdict</h2>
      <div class="verdict-word">${esc(f.verdict)} <span class="mono verdict-score">score ${sign}</span></div>
      <ul class="reasons">${items || '<li>판정에 사용할 수 있는 데이터가 없습니다.</li>'}</ul>
      ${noteHtml(fundamentalsCopy(f.verdict, series?.changePct ?? null))}
    </section>`;
}

// ── 3단계 설명 레이어 ───────────────────────────────────────────
// 2단계(정의)는 기본 접힘을 유지한다. 매번 읽을 내용이 아니다.
// 3단계(체크리스트)는 존이 위험 구간일 때만 기본 펼침으로 나온다.
function renderExplainLayers(report) {
  const defs = DEFINITIONS.map(
    (d) => `<div class="def">
          <dt>${esc(d.term)}</dt>
          <dd>${esc(d.desc)}</dd>
        </div>`,
  ).join('');

  const checklist = triggerChecklist(report.zone);
  const checklistHtml = checklist
    ? `<details class="layer layer-3"${checklist.defaultOpen ? ' open' : ''}>
        <summary><span class="layer-tag legend">Step 3</span>${esc(checklist.title)}</summary>
        <ol class="checklist">${checklist.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ol>
      </details>`
    : '';

  return `<section class="layers" aria-label="설명 레이어">
      <details class="layer layer-2">
        <summary><span class="layer-tag legend">Step 2</span>지표 정의 — 이 숫자들이 무엇인가</summary>
        <dl class="defs">${defs}</dl>
      </details>
      ${checklistHtml}
    </section>`;
}

// 원화 평가액 변화를 코인분과 환율분으로 나눈다.
// 보유 수량을 중간에 바꿔도 비교가 흔들리지 않도록, 과거 시점도 현재 수량으로
// 평가한다 (수량 변화가 "코인이 올랐다"로 둔갑하면 안 된다).
function fxBreakdown(report, history) {
  const fxNow = report.usdKrw;
  const holdings = report.holdings;
  if (!fxNow || !report.prices || !holdings) return null;

  const cutoff = Date.now() - 30 * 86_400_000;
  const assets = Object.keys(holdings);
  const past = history.find(
    (h) =>
      Date.parse(h.at) >= cutoff &&
      typeof h.usdKrw === 'number' &&
      h.usdKrw > 0 &&
      h.usd &&
      assets.every((a) => typeof h.usd[a] === 'number'),
  );
  if (!past) return null;

  const valueOf = (usdByAsset) =>
    assets.reduce((acc, a) => acc + holdings[a] * (usdByAsset[a] ?? 0), 0);
  const usdThen = valueOf(past.usd);
  const usdNow = valueOf(
    Object.fromEntries(assets.map((a) => [a, report.prices[a]?.usd ?? 0])),
  );
  if (!(usdThen > 0) || !(usdNow > 0)) return null;

  const coinPct = (usdNow / usdThen - 1) * 100;
  const fxPct = (fxNow / past.usdKrw - 1) * 100;
  return {
    days: Math.max(1, Math.round((Date.now() - Date.parse(past.at)) / 86_400_000)),
    coinPct,
    fxPct,
    // 원화 평가액은 두 변화가 곱해진 결과다 (단순 합이 아니다)
    krwPct: ((1 + coinPct / 100) * (1 + fxPct / 100) - 1) * 100,
  };
}

function renderFxRow(report, history) {
  if (!report.usdKrw) return '';
  const rate = `<span class="mono">${Math.round(report.usdKrw).toLocaleString('en-US')}원</span> / USD`;
  const b = fxBreakdown(report, history);
  if (!b) {
    return `<div class="fx-row">USD/KRW ${rate}<span class="fx-pending">기여분 분해는 기록 축적 중</span></div>`;
  }
  const sign = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
  return `<div class="fx-row">USD/KRW ${rate}
        <span class="fx-split">최근 ${b.days}일 원화 <strong>${sign(b.krwPct)}</strong>
          — 코인 <span class="mono">${sign(b.coinPct)}</span> · 환율 <span class="mono">${sign(b.fxPct)}</span></span>
      </div>
      ${noteHtml(fxCopy(b))}`;
}

const NOTICE = {
  1: ['ok', '수량을 저장했습니다.'],
  invalid: ['bad', '수량이 올바르지 않아 저장하지 않았습니다. 0 이상의 숫자를 넣어주세요.'],
  forbidden: ['bad', '수정 토큰이 올바르지 않아 저장하지 않았습니다.'],
};

// 수량은 폼으로 직접 고칠 수 있다. 값은 DATA_DIR/holdings.json에 저장되고
// 환경변수 HOLD_* 는 파일이 없을 때의 기본값으로만 쓰인다.
function renderPortfolio(report, notice, history = []) {
  const p = report.portfolio;
  const holdings = report.holdings ?? {};
  const note = NOTICE[notice];
  const noticeHtml = note
    ? `<p class="save-notice ${note[0]}">${esc(note[1])}</p>`
    : '';

  if (!p) {
    // 가격이 없어도 수량은 고칠 수 있어야 한다.
    const inputs = Object.entries(holdings)
      .map(
        ([asset, qty]) => `<tr>
          <td>${esc(asset)}</td>
          <td class="num"><input class="qty mono" type="number" name="${esc(asset)}" value="${esc(qty)}" step="any" min="0" inputmode="decimal" aria-label="${esc(asset)} 수량"></td>
          <td class="mono num">—</td>
          <td class="mono num">—</td>
          <td class="mono num">—</td>
        </tr>`,
      )
      .join('');
    return `<div class="card">
        <h2 class="legend section-title">Portfolio</h2>
        <p class="advice">가격 소스 실패로 평가액을 계산할 수 없습니다. 수량은 저장할 수 있습니다.</p>
        ${noticeHtml}
        <form method="post" action="/api/holdings">
          <div class="table-wrap"><table>
            <thead><tr><th>자산</th><th class="num">수량</th><th class="num">단가 (USD)</th><th class="num">평가액 (USD)</th><th class="num">비중</th></tr></thead>
            <tbody>${inputs}</tbody>
          </table></div>
          ${renderEditControls()}
        </form>
      </div>`;
  }

  const rows = p.rows
    .map(
      (r) => `<tr>
        <td>${esc(r.asset)}</td>
        <td class="num"><input class="qty mono" type="number" name="${esc(r.asset)}" value="${esc(r.qty)}" step="any" min="0" inputmode="decimal" aria-label="${esc(r.asset)} 수량"></td>
        <td class="mono num">${fmt.unit(r.priceUsd)}</td>
        <td class="mono num">${fmt.usd(r.valueUsd)}</td>
        <td class="mono num">${fmt.pct(r.weightPct)}</td>
      </tr>`,
    )
    .join('');
  return `<div class="card">
      <h2 class="legend section-title">Portfolio</h2>
      ${noticeHtml}
      <form method="post" action="/api/holdings">
        <div class="table-wrap"><table>
          <thead>
            <tr><th>자산</th><th class="num">수량</th><th class="num">단가 (USD)</th><th class="num">평가액 (USD)</th><th class="num">비중</th></tr>
          </thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr>
              <td>합계</td>
              <td></td>
              <td></td>
              <td class="mono num">${fmt.usd(p.totalUsd)}</td>
              <td class="mono num">${fmt.krwEok(p.totalKrw)}</td>
            </tr>
          </tfoot>
        </table></div>
        ${renderEditControls()}
      </form>
      ${renderFxRow(report, history)}
    </div>`;
}

function renderEditControls() {
  const tokenField = config.editToken
    ? `<input class="qty mono token" type="password" name="token" placeholder="수정 토큰" aria-label="수정 토큰" autocomplete="off">`
    : '';
  return `<div class="edit-row">
        ${tokenField}
        <button type="submit" class="btn btn-save">수량 저장</button>
        <span class="hint">환경변수는 기본값이고, 여기서 고친 값이 우선합니다.</span>
      </div>`;
}

function renderDday(report) {
  const d = report.taxDday;
  return `<div class="card dday">
      <h2 class="legend section-title">Tax-Free Window</h2>
      <div class="dday-num mono">${d == null ? '—' : d >= 0 ? `D-${d}` : `D+${Math.abs(d)}`}</div>
      <div class="dday-date mono">${esc(report.taxDeadline)}</div>
      <p class="hint">비과세 창구 마감까지 남은 날짜</p>
    </div>`;
}

function renderLinks() {
  const links = [
    ['ultrasound.money', 'https://ultrasound.money'],
    ['growthepie.xyz', 'https://www.growthepie.xyz'],
    ['farside ETF', 'https://farside.co.uk/eth/'],
    ['defillama fees', 'https://defillama.com/fees'],
    ['/api/status', '/api/status'],
  ];
  const btns = links
    .map(
      ([label, href]) =>
        `<a class="btn" href="${esc(href)}"${href.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(label)}</a>`,
    )
    .join('');
  return `<footer class="links" aria-label="외부 링크">${btns}</footer>`;
}

export function renderDashboard(report, history = [], { notice } = {}) {
  // 추세는 요약 스트립과 펀더멘털 해설이 같이 쓴다. 펀더멘털 문장이 비율 방향을
  // 확인하지 않고 단정하면 "구조적 이탈"과 "매크로발 노이즈"를 뒤집어 읽게 된다.
  const series = trendSeries(report, history);
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ETHALARM — ETH/BTC Ratio Monitor</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;500&family=IBM+Plex+Mono:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">
<style>
:root {
  --panel:${PALETTE.panel}; --panel-2:${PALETTE.panel2}; --panel-3:${PALETTE.panel3};
  --silk:${PALETTE.silk}; --silk-dim:${PALETTE.silkDim};
  --amber:${PALETTE.amber}; --oxblood:${PALETTE.oxblood}; --sage:${PALETTE.sage};
}
* { box-sizing: border-box; }
body {
  margin: 0; padding: 28px 16px 56px;
  background: var(--panel); color: var(--silk);
  font-family: Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif;
  line-height: 1.5;
}
.mono { font-family: 'IBM Plex Mono', ui-monospace, SFMono-Regular, monospace; }
.legend {
  font-family: Oswald, 'Arial Narrow', sans-serif;
  text-transform: uppercase; letter-spacing: .24em;
  font-size: 11px; color: var(--silk-dim);
}
a:focus-visible, button:focus-visible {
  outline: 2px solid var(--amber); outline-offset: 2px;
}
.faceplate {
  max-width: 1020px; margin: 0 auto;
  background: linear-gradient(180deg, var(--panel-2), var(--panel));
  border: 1px solid #4B4137; border-radius: 12px;
  padding: 26px 32px 30px;
  box-shadow: 0 20px 44px rgba(0,0,0,.55), inset 0 1px 0 rgba(220,211,192,.08);
}
.brand-row {
  display: flex; align-items: baseline; justify-content: space-between; gap: 16px;
  border-bottom: 1px solid #4B4137; padding-bottom: 16px; margin-bottom: 22px;
}
.brand {
  font-family: Oswald, 'Arial Narrow', sans-serif;
  font-size: 27px; letter-spacing: .34em; color: var(--silk); font-weight: 500;
}
.failures {
  border: 1px solid var(--oxblood); border-left: 4px solid var(--oxblood);
  border-radius: 6px; background: var(--panel-2);
  padding: 12px 16px; margin-bottom: 20px; color: var(--amber);
}
.failures ul { margin: 6px 0; padding-left: 18px; }
.failures p { margin: 4px 0 0; color: var(--silk-dim); font-size: 13px; }
.meter-row {
  display: grid; grid-template-columns: 1.15fr 1fr; gap: 26px;
  align-items: center; margin-bottom: 26px;
}
.vu-wrap svg { width: 100%; height: auto; display: block; }
.vu-tick-label {
  font-family: 'IBM Plex Mono', monospace; font-size: 9.5px; fill: #4A3F33;
}
.vu-legend {
  font-family: Oswald, 'Arial Narrow', sans-serif; font-size: 13px;
  letter-spacing: .3em; fill: #4A3F33;
}
.vu-side { font-family: Oswald, 'Arial Narrow', sans-serif; font-size: 9.5px; letter-spacing: .14em; }
.vu-nosignal {
  font-family: Oswald, 'Arial Narrow', sans-serif; font-size: 18px;
  letter-spacing: .3em; fill: var(--oxblood);
}
/* 바늘: 로드 시 한 번만 오버슈트 후 정착 (~1.1s). 다른 요소에는 애니메이션 없음. */
.vu-needle {
  transform-origin: ${VU.cx}px ${VU.cy}px;
  transform: rotate(var(--needle-angle));
  animation: needle-settle 1.1s cubic-bezier(.3,.75,.4,1) both;
}
@keyframes needle-settle {
  0%   { transform: rotate(-${VU.sweepDeg}deg); }
  58%  { transform: rotate(calc(var(--needle-angle) + 4deg)); }
  80%  { transform: rotate(calc(var(--needle-angle) - 1.5deg)); }
  100% { transform: rotate(var(--needle-angle)); }
}
@media (prefers-reduced-motion: reduce) {
  .vu-needle { animation: none; }
}
.readout { display: flex; flex-direction: column; gap: 10px; }
.zone-list { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
.zone-item {
  display: flex; align-items: center; gap: 10px;
  padding: 5px 10px; border-radius: 4px; color: var(--silk-dim);
}
.zone-item.active { background: var(--panel-3); color: var(--silk); }
.zone-item .lamp {
  width: 9px; height: 9px; border-radius: 50%;
  background: rgba(138,129,117,.35); flex: none;
}
.zone-item.active .lamp {
  background: var(--lamp);
  box-shadow: 0 0 8px 1px var(--lamp);
}
.zone-name {
  font-family: Oswald, 'Arial Narrow', sans-serif; letter-spacing: .18em;
  font-size: 12px; min-width: 118px;
}
.zone-kr { font-size: 13px; }
.ratio-big { font-size: 38px; font-weight: 600; letter-spacing: .04em; margin-top: 6px; }
.ratio-big.stale { color: var(--silk-dim); }
.stale-badge { color: var(--amber); letter-spacing: .14em; margin: 2px 0 4px; }
.stale-strong { color: var(--amber); }
.price-row { color: var(--silk-dim); font-size: 14px; }
.advice { margin: 4px 0 0; font-size: 14px; color: var(--silk); }
.updated { margin-top: 6px; }
.section-title { margin: 0 0 12px; font-weight: 400; }
section { margin-bottom: 26px; }
.strips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.strip {
  background: var(--panel-3); border-left: 4px solid var(--edge);
  border-radius: 4px; padding: 12px 14px;
}
.strip-value { font-size: 24px; font-weight: 600; margin: 4px 0 2px; }
.strip-sub { font-size: 12.5px; color: var(--silk-dim); }
.strip-note {
  font-size: 13px; color: var(--silk-dim); line-height: 1.6;
  margin: 8px 0 0; padding-top: 8px;
  border-top: 1px solid rgba(138,129,117,.22);
}
.spark { width: 100%; height: 38px; display: block; margin: 6px 0 4px; }
.prox-bar {
  height: 6px; border-radius: 3px; overflow: hidden;
  background: rgba(138,129,117,.25); margin: 10px 0 8px;
}
.prox-bar span { display: block; height: 100%; border-radius: 3px; }
.verdict {
  background: var(--panel-2); border: 1px solid #4B4137;
  border-left: 4px solid var(--edge); border-radius: 6px; padding: 16px 18px;
}
.verdict-word { font-size: 22px; font-weight: 700; }
.verdict-score { font-size: 13px; color: var(--silk-dim); font-weight: 400; margin-left: 8px; }
.reasons { margin: 10px 0 0; padding-left: 20px; font-size: 14px; }
.reasons li { margin: 3px 0; }
.layers { display: flex; flex-direction: column; gap: 10px; }
.layer {
  background: var(--panel-2); border: 1px solid #4B4137; border-radius: 6px;
}
.layer > summary {
  cursor: pointer; list-style: none; padding: 13px 16px;
  display: flex; align-items: center; gap: 10px;
  font-size: 14px; color: var(--silk);
}
.layer > summary::-webkit-details-marker { display: none; }
.layer > summary::after {
  content: '+'; margin-left: auto;
  font-family: 'IBM Plex Mono', monospace; color: var(--silk-dim);
}
.layer[open] > summary::after { content: '−'; }
.layer > summary:focus-visible { outline: 2px solid var(--amber); outline-offset: -2px; }
.layer-tag {
  border: 1px solid #4B4137; border-radius: 3px;
  padding: 2px 7px; color: var(--silk-dim); flex: none;
}
.layer-3 { border-left: 3px solid var(--amber); }
.defs, .checklist { margin: 0; padding: 0 18px 16px 18px; }
.def { padding: 10px 0; border-top: 1px solid rgba(75,65,55,.55); }
.def dt {
  font-family: Oswald, 'Arial Narrow', sans-serif; letter-spacing: .1em;
  font-size: 13px; color: var(--silk); margin-bottom: 4px;
}
.def dd { margin: 0; font-size: 13px; color: var(--silk-dim); line-height: 1.6; }
.checklist { padding-left: 38px; }
.checklist li {
  font-size: 13px; color: var(--silk-dim); line-height: 1.6;
  padding: 5px 0; border-top: 1px solid rgba(75,65,55,.55);
}
.checklist li::marker { color: var(--amber); font-family: 'IBM Plex Mono', monospace; }
.grid2 { display: grid; grid-template-columns: 1.5fr 1fr; gap: 14px; }
.card {
  background: var(--panel-2); border: 1px solid #4B4137;
  border-radius: 6px; padding: 16px 18px;
}
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th {
  font-family: Oswald, 'Arial Narrow', sans-serif; font-weight: 400;
  letter-spacing: .1em; font-size: 12px; color: var(--silk-dim);
  text-align: left; padding: 6px 8px; border-bottom: 1px solid #4B4137;
}
td { padding: 7px 8px; border-bottom: 1px solid rgba(75,65,55,.5); }
tfoot td { border-bottom: none; border-top: 1px solid #4B4137; font-weight: 600; }
.num { text-align: right; }
.table-wrap { overflow-x: auto; }
.qty {
  width: 92px; padding: 5px 8px; text-align: right;
  background: var(--panel); color: var(--silk);
  border: 1px solid #4B4137; border-radius: 3px;
  font-size: 13px; font-family: 'IBM Plex Mono', monospace;
}
.qty:focus-visible { outline: 2px solid var(--amber); outline-offset: 1px; }
.qty.token { width: 128px; text-align: left; }
.edit-row {
  display: flex; align-items: center; flex-wrap: wrap; gap: 10px;
  margin-top: 12px; padding-top: 12px; border-top: 1px solid #4B4137;
}
.btn-save {
  cursor: pointer; font-family: Oswald, 'Arial Narrow', sans-serif;
  text-transform: uppercase; letter-spacing: .14em; font-size: 12px;
  color: var(--silk); background: var(--panel-3);
  border: 1px solid #4B4137; border-radius: 4px; padding: 8px 14px;
  box-shadow: inset 0 1px 0 rgba(220,211,192,.1), 0 2px 3px rgba(0,0,0,.35);
}
.btn-save:hover { border-color: var(--silk-dim); }
.edit-row .hint { margin: 0; flex: 1 1 200px; }
.save-notice {
  margin: 0 0 12px; padding: 8px 12px; border-radius: 4px;
  font-size: 13px; border-left: 3px solid;
}
.fx-row {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px;
  margin-top: 12px; padding-top: 12px; border-top: 1px solid #4B4137;
  font-size: 13px; color: var(--silk-dim);
}
.fx-row strong { color: var(--silk); font-weight: 600; }
.fx-split { flex: 1 1 260px; }
.fx-pending { color: var(--silk-dim); opacity: .75; }
.save-notice.ok { border-color: var(--sage); color: var(--sage); background: rgba(124,150,112,.1); }
.save-notice.bad { border-color: var(--oxblood); color: var(--amber); background: rgba(168,65,44,.12); }
.dday { text-align: center; display: flex; flex-direction: column; justify-content: center; }
.dday-num { font-size: 44px; font-weight: 600; color: var(--amber); }
.dday-date { color: var(--silk-dim); margin-top: 2px; }
.hint { font-size: 12.5px; color: var(--silk-dim); margin: 8px 0 0; }
.links { display: flex; flex-wrap: wrap; gap: 10px; border-top: 1px solid #4B4137; padding-top: 20px; }
.btn {
  font-family: Oswald, 'Arial Narrow', sans-serif; text-transform: uppercase;
  letter-spacing: .14em; font-size: 12px;
  color: var(--silk); text-decoration: none;
  background: var(--panel-3); border: 1px solid #4B4137; border-radius: 4px;
  padding: 8px 14px;
  box-shadow: inset 0 1px 0 rgba(220,211,192,.1), 0 2px 3px rgba(0,0,0,.35);
}
.btn:hover { border-color: var(--silk-dim); }
@media (max-width: 820px) {
  .meter-row, .strips, .grid2 { grid-template-columns: 1fr; }
  .faceplate { padding: 20px 18px 24px; }
  .brand { font-size: 22px; letter-spacing: .24em; }
}
/* 좁은 화면에서 포트폴리오 표가 뷰포트를 넘어 잘리지 않도록 조인다.
   표는 여전히 .table-wrap 안에서 가로 스크롤되지만(overflow-x:auto),
   기본 폭 안에 다 들어오게 해서 "짤림"을 없앤다. */
@media (max-width: 560px) {
  body { padding: 20px 10px 44px; }
  .faceplate { padding: 18px 12px 22px; }
  .card { padding: 14px 12px; }
  .brand-row { flex-wrap: wrap; gap: 6px; }
  table { font-size: 13px; }
  th { padding: 6px 5px; font-size: 11px; letter-spacing: .06em; }
  td { padding: 6px 5px; }
  .qty { width: 68px; padding: 5px 6px; }
  .qty.token { width: 100%; }
}
</style>
</head>
<body>
<main class="faceplate">
  <header class="brand-row">
    <div class="brand">ETHALARM</div>
    <div class="legend">Ratio Rebalancing Monitor · Model EB-2026</div>
  </header>
  ${renderFailures(report)}
  ${renderSummary(report, history, series)}
  <section class="meter-row" aria-label="VU 미터와 존 판정">
    <div class="vu-wrap">${renderVuMeter(report)}</div>
    ${renderReadout(report)}
  </section>
  ${renderStrips(report)}
  ${renderVerdict(report, series)}
  ${renderExplainLayers(report)}
  <section class="grid2" aria-label="포트폴리오와 비과세 창구">
    ${renderPortfolio(report, notice, history)}
    ${renderDday(report)}
  </section>
  ${renderLinks()}
</main>
</body>
</html>`;
}
