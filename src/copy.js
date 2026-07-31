// 요약 스트립 해설 문장 생성
//
// 여기 있는 문장은 전부 현재 상태에 따른 분기다. 고정 텍스트로 단순화하지 말 것.
// 문구만 고칠 때는 이 파일만 건드리면 되고 dashboard.js는 손대지 않아도 된다.

export const TREND_PCT_THRESHOLD = 3; // 30일 변화율 ±3%
export const NEAR_BOUNDARY_PCT = 5; // 경계 근접 판정
export const LONG_STAY_DAYS = 30; // 장기 체류
export const FRESH_STAY_DAYS = 7; // 신규 진입
const MIN_RATIO_PER_DAY = 1e-7; // 하루 변화가 이보다 작으면 속도 0으로 본다
const MAX_ETA_DAYS = 730; // 2년 넘게 걸리는 추정은 의미 없으므로 생략

// [30일 추세] 변화율에 따라 세 갈래
export function trendCopy(changePct) {
  if (changePct == null || !Number.isFinite(changePct)) return null;
  if (changePct < -TREND_PCT_THRESHOLD) {
    return '한 달째 ETH가 BTC에 밀리고 있습니다. 아래 펀더멘털이 같이 나빠졌는지 확인하세요.';
  }
  if (changePct > TREND_PCT_THRESHOLD) {
    return 'ETH가 BTC를 앞서는 중입니다. 반등이 진짜인지 펀더멘털로 교차 확인하세요.';
  }
  return '한 달간 방향성이 없습니다. 움직일 이유가 없는 구간입니다.';
}

// 최근 30일 평균 변화 속도로 경계 도달 시점을 추정한다.
// 방향이 경계 반대쪽이거나 속도가 0에 가까우면 null (문장 생략).
function etaCopy({ ratio, boundaryValue, ratioPerDay }) {
  if (ratioPerDay == null || !Number.isFinite(ratioPerDay)) return null;
  if (Math.abs(ratioPerDay) < MIN_RATIO_PER_DAY) return null;
  const gap = boundaryValue - ratio;
  if (gap === 0) return null;
  if (Math.sign(gap) !== Math.sign(ratioPerDay)) return null; // 경계 반대쪽으로 이동 중
  const days = gap / ratioPerDay;
  if (!Number.isFinite(days) || days <= 0 || days > MAX_ETA_DAYS) return null;
  return `지금 속도면 약 ${Math.max(1, Math.round(days / 7))}주 뒤 도달합니다.`;
}

// [다음 경계까지] 하방/상방 경계 여부로 갈리고, 5% 이내면 문장 자체를 교체한다.
// 도달 추정이 가능하면 뒤에 덧붙인다.
export function boundaryCopy({ ratio, boundaryValue, distPct, ratioPerDay }) {
  if (ratio == null || boundaryValue == null) return null;

  let base;
  if (distPct != null && distPct <= NEAR_BOUNDARY_PCT) {
    base = '경계가 코앞입니다. 트랜치 실행 계획과 언스테이킹 큐 대기시간을 미리 확인하세요.';
  } else if (boundaryValue < ratio) {
    base = `${boundaryValue.toFixed(5)} 아래로 내려가면 ETH→BTC 트랜치 1개를 실행할지 판단하는 구간입니다.`;
  } else {
    base = `${boundaryValue.toFixed(5)} 위로 올라가면 ETH 논지가 되살아나는 구간입니다.`;
  }

  const eta = etaCopy({ ratio, boundaryValue, ratioPerDay });
  return eta ? `${base} ${eta}` : base;
}

// [존 체류] 장기 체류와 신규 진입에만 문장이 붙고, 그 사이는 생략한다.
export function durationCopy(days) {
  if (days == null || !Number.isFinite(days)) return null;
  if (days >= LONG_STAY_DAYS) {
    return `오래 머문 구간을 벗어날수록 신호가 강합니다. ${days}일간 눌려 있다가 이탈하면 노이즈일 가능성이 낮습니다.`;
  }
  if (days < FRESH_STAY_DAYS) {
    return '막 들어온 구간입니다. 되돌림 가능성이 있으니 성급히 움직이지 마세요.';
  }
  return null;
}
