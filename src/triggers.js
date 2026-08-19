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

// USD/KRW는 CoinGecko 응답에서 유도한다 (vs_currencies에 usd와 krw가 같이 온다).
// 환율 API를 따로 붙이면 실패 지점과 레이트리밋만 늘어난다.
// 표시 전용이다 — 존 판정과 알림에는 절대 들어가지 않는다. ETH/BTC는 코인 대
// 코인 비율이라 원화가 어떻게 움직이든 트리거와 무관하다.
export function deriveUsdKrw(priceData) {
  if (!priceData) return null;
  for (const asset of ['BTC', 'ETH', 'AAVE', 'TAO']) {
    const p = priceData[asset];
    if (p && typeof p.usd === 'number' && typeof p.krw === 'number' && p.usd > 0) {
      return p.krw / p.usd;
    }
  }
  return null;
}

export function taxDday(now = new Date()) {
  const deadline = new Date(`${config.taxDeadline}T00:00:00`);
  if (Number.isNaN(deadline.getTime())) return null;
  const msPerDay = 86_400_000;
  return Math.ceil((deadline.getTime() - now.getTime()) / msPerDay);
}

// 마지막 성공 시세를 화면에 쓸 수 있는 최대 나이. 이보다 오래되면 없는 것으로 친다.
export const MAX_STALE_PRICE_MS = 6 * 60 * 60 * 1000;

export function buildReport(
  sources,
  prevSnapshot = null,
  now = new Date(),
  holdings = config.holdings,
  fallbackPrices = null,
) {
  const { prices } = sources;

  // 시세를 못 받으면 마지막 성공 값으로 화면을 채운다. 단 stale 표시를 달고,
  // runCheck는 이 값으로 기록/발송하지 않는다.
  let priceData = prices?.ok ? prices.data : null;
  let pricesStale = false;
  let pricesAt = null;
  if (!priceData && fallbackPrices?.data) {
    const ageMs = now.getTime() - Date.parse(fallbackPrices.at);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= MAX_STALE_PRICE_MS) {
      priceData = fallbackPrices.data;
      pricesStale = true;
      pricesAt = fallbackPrices.at;
    }
  }

  const ratio = priceData?.ethBtcRatio ?? null;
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
    prices: priceData,
    pricesStale,
    pricesAt,
    pricesAgeMs: pricesAt ? now.getTime() - Date.parse(pricesAt) : null,
    fees: sources.fees?.ok ? sources.fees.data : null,
    stables: sources.stables?.ok ? sources.stables.data : null,
    fundamentals: assessFundamentals(sources, prevSnapshot),
    holdings,
    usdKrw: deriveUsdKrw(priceData),
    portfolio: computePortfolio(priceData ? { ok: true, data: priceData } : { ok: false }, holdings),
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
    // 원화 평가액 변화를 코인분/환율분으로 나누려면 자산별 USD 시세와 환율이
    // 같은 시점에 필요하다. 보유 수량은 바뀔 수 있으므로 저장하지 않는다.
    usd: report.prices
      ? Object.fromEntries(
          ['BTC', 'ETH', 'AAVE', 'TAO']
            .map((a) => [a, report.prices[a]?.usd ?? null])
            .filter(([, v]) => typeof v === 'number'),
        )
      : null,
    usdKrw: report.usdKrw ?? null,
    feeSharePct24h: report.fees?.ethSharePct24h ?? null,
    stableEthSharePct: report.stables?.ethSharePct ?? null,
    verdict: report.fundamentals?.verdict ?? null,
  };
}
