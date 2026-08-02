// 존 판정, 펀더멘털 해석, 포트폴리오 계산, 리포트 조립

import { config, ZONE_META } from './config.js';

// 판정 순서 주의: REVIVAL → CAPITULATION → BREAKDOWN → NEUTRAL.
// CAPITULATION(≤0.022)이 BREAKDOWN(≤0.025)의 부분집합이라 이 순서가 아니면 경계가 겹친다.
export function classifyZone(ratio, zones = config.zones) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return null;
  if (ratio >= zones.revival) return 'REVIVAL';
  if (ratio <= zones.capitulation) return 'CAPITULATION';
  if (ratio <= zones.breakdown) return 'BREAKDOWN';
  return 'NEUTRAL';
}

const FEE_DIFF_THRESHOLD_PP = 3; // L1 수수료 점유율: 30일 평균 대비 ±3%p
const STABLE_DELTA_THRESHOLD_PP = 0.5; // 스테이블코인 점유율: 직전 기록 대비 ±0.5%p

// 같은 0.025라도 팔 자리인지 살 자리인지는 펀더멘털이 갈라준다.
// 비율과 펀더멘털이 같이 무너지면 구조적 신호, 펀더멘털이 버티면 매크로발 노이즈.
export function assessFundamentals({ fees, stables }, prevSnapshot = null) {
  let score = 0;
  const reasons = [];
  const notes = [];
  const components = { feeShare: null, stableShare: null };

  if (fees?.ok && fees.data.ethSharePct24h != null && fees.data.ethSharePct30d != null) {
    const diffPp = fees.data.ethSharePct24h - fees.data.ethSharePct30d;
    let s = 0;
    let text;
    if (diffPp > FEE_DIFF_THRESHOLD_PP) {
      s = 1;
      text = 'L1 수수료 점유율이 30일 평균 대비 회복 중';
    } else if (diffPp < -FEE_DIFF_THRESHOLD_PP) {
      s = -1;
      text = 'L1 수수료 점유율이 30일 평균 아래로 이탈 — L2 유출 지속';
    } else {
      text = 'L1 수수료 점유율 횡보';
    }
    score += s;
    reasons.push(text);
    components.feeShare = { score: s, diffPp, text };
  }

  if (stables?.ok && stables.data.ethSharePct != null) {
    const prevPct = prevSnapshot?.stableEthSharePct;
    if (typeof prevPct !== 'number') {
      // 직전 기록이 없으면 이 비교 항목은 건너뛴다.
      const text = '비교할 이전 기록이 아직 없습니다';
      notes.push(`스테이블코인 점유율: ${text}`);
      components.stableShare = { score: null, deltaPp: null, text };
    } else {
      const deltaPp = stables.data.ethSharePct - prevPct;
      let s = 0;
      let text;
      if (deltaPp > STABLE_DELTA_THRESHOLD_PP) {
        s = 1;
        text = '스테이블코인 이더리움 점유율이 직전 기록 대비 상승';
      } else if (deltaPp < -STABLE_DELTA_THRESHOLD_PP) {
        s = -1;
        text = '스테이블코인 이더리움 점유율이 직전 기록 대비 하락';
      } else {
        text = '스테이블코인 이더리움 점유율 횡보';
      }
      score += s;
      reasons.push(text);
      components.stableShare = { score: s, deltaPp, text };
    }
  }

  const verdict = score > 0 ? '개선' : score < 0 ? '악화' : '중립';
  return { score, verdict, reasons, notes, components };
}

export function computePortfolio(prices, holdings = config.holdings) {
  if (!prices?.ok) return null;
  const rows = Object.entries(holdings).map(([asset, qty]) => {
    const p = prices.data[asset];
    const valueUsd = p ? qty * p.usd : null;
    const valueKrw = p?.krw != null ? qty * p.krw : null;
    return { asset, qty, priceUsd: p?.usd ?? null, valueUsd, valueKrw, weightPct: null };
  });
  const totalUsd = rows.reduce((acc, r) => acc + (r.valueUsd ?? 0), 0);
  const totalKrw = rows.reduce((acc, r) => acc + (r.valueKrw ?? 0), 0);
  for (const r of rows) {
    r.weightPct = totalUsd > 0 && r.valueUsd != null ? (r.valueUsd / totalUsd) * 100 : null;
  }
  return { rows, totalUsd, totalKrw };
}

export function taxDday(now = new Date()) {
  const deadline = new Date(`${config.taxDeadline}T00:00:00`);
  if (Number.isNaN(deadline.getTime())) return null;
  const msPerDay = 86_400_000;
  return Math.ceil((deadline.getTime() - now.getTime()) / msPerDay);
}

export function buildReport(
  sources,
  prevSnapshot = null,
  now = new Date(),
  holdings = config.holdings,
) {
  const { prices } = sources;
  const ratio = prices?.ok ? prices.data.ethBtcRatio : null;
  const zone = classifyZone(ratio);
  const failures = Object.entries(sources)
    .filter(([, s]) => !s?.ok)
    .map(([name, s]) => ({ name, error: s?.error ?? 'unknown' }));

  return {
    generatedAt: now.toISOString(),
    ratio,
    zone,
    zoneMeta: zone ? ZONE_META[zone] : null,
    prevZone: prevSnapshot?.zone ?? null,
    zones: config.zones,
    prices: prices?.ok ? prices.data : null,
    fees: sources.fees?.ok ? sources.fees.data : null,
    stables: sources.stables?.ok ? sources.stables.data : null,
    fundamentals: assessFundamentals(sources, prevSnapshot),
    holdings,
    portfolio: computePortfolio(prices, holdings),
    taxDday: taxDday(now),
    taxDeadline: config.taxDeadline,
    failures,
  };
}

// history.json에 남길 최소 스냅샷 (다음 실행의 비교 기준으로 쓰인다)
export function toSnapshot(report) {
  return {
    at: report.generatedAt,
    ratio: report.ratio,
    zone: report.zone,
    btcUsd: report.prices?.BTC?.usd ?? null,
    ethUsd: report.prices?.ETH?.usd ?? null,
    feeSharePct24h: report.fees?.ethSharePct24h ?? null,
    stableEthSharePct: report.stables?.ethSharePct ?? null,
    verdict: report.fundamentals?.verdict ?? null,
  };
}
