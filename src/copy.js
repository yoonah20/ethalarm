// 요약 스트립 해설 문장 + 3단계 설명 레이어 문구 생성
//
// 여기 있는 문장은 전부 현재 상태에 따른 분기다. 고정 텍스트로 단순화하지 말 것.
// 문구만 고칠 때는 이 파일만 건드리면 되고 dashboard.js는 손대지 않아도 된다.
//
// 설명은 세 층으로 나뉜다:
//   1단계 — 카드 안의 한 줄 해설 (항상 보임). trendCopy/boundaryCopy/durationCopy
//   2단계 — 지표 정의 (기본 접힘, 항상 접힌 채 유지). DEFINITIONS
//   3단계 — 트리거 체크리스트 (존이 위험 구간일 때만 기본 펼침). triggerChecklist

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

// [펀더멘털 판정] 이 서비스의 핵심 분기다.
//
// 판정 단어만으로 문장을 만들면 안 된다. "비율이 무너질 때 펀더멘털도 같이
// 무너지면 구조적 신호, 펀더멘털은 버티는데 비율만 빠지면 매크로발 노이즈"가
// 원래 취지이므로, 비율이 실제로 어느 방향인지 확인하지 않은 채
// "비율과 펀더멘털이 같이 나빠지고 있다"고 단정하면 정반대 오독을 만든다.
// 그래서 펀더멘털 판정 × 비율 추세 조합으로 갈린다.
//
// changePct가 null이면(기록 부족) 비율에 대해서는 아무것도 단정하지 않는다.
export function fundamentalsCopy(verdict, changePct = null) {
  const known = changePct != null && Number.isFinite(changePct);
  const falling = known && changePct < -TREND_PCT_THRESHOLD;
  const rising = known && changePct > TREND_PCT_THRESHOLD;

  if (verdict === '악화') {
    if (falling) {
      return '비율과 펀더멘털이 같이 무너지고 있습니다. 구조적 이탈 신호에 무게가 실리는 조합입니다.';
    }
    if (rising) {
      return '비율은 오르는데 펀더멘털은 빠지고 있습니다. 반등의 근거가 약하니 되돌림을 염두에 두세요.';
    }
    if (known) {
      return '펀더멘털이 먼저 빠지고 있습니다. 비율은 아직 버티는 중이라 선행 신호일 수 있으니 경계까지 거리를 같이 보세요.';
    }
    return '체인 활동이 나빠지는 쪽입니다. 비율 추세가 쌓이면 구조적 이탈인지 판단할 수 있습니다.';
  }

  if (verdict === '개선') {
    if (falling) {
      return '비율은 빠지는데 펀더멘털은 버티고 있습니다. 구조적 이탈보다 매크로발 노이즈일 가능성이 큽니다.';
    }
    if (rising) {
      return '비율과 펀더멘털이 같이 회복 쪽입니다. 논지가 살아나는 조합입니다.';
    }
    return '체인 활동은 회복 쪽입니다. 하락이 나와도 구조적 이탈보다 매크로발 노이즈일 가능성이 큽니다.';
  }

  if (falling) {
    return '비율은 빠지는데 펀더멘털은 어느 쪽도 아닙니다. 지금은 성격을 가릴 근거가 없으니 경계까지 거리를 기준으로 보세요.';
  }
  return '펀더멘털은 어느 쪽도 아닙니다. 비율 움직임만으로는 구조적 신호인지 판단할 근거가 부족합니다.';
}

// [환율 기여분] 원화 평가액이 움직였을 때 코인 때문인지 환율 때문인지 가른다.
// 원화로 생각하는 사람에게는 이 구분이 실제 판단에 영향을 준다.
// 환율은 트리거와 무관하므로 문장도 "코인 판단과 분리하라"는 쪽으로만 말한다.
export const FX_FLAT_PCT = 1; // 환율이 이만큼도 안 움직였으면 영향 없다고 본다

export function fxCopy({ coinPct, fxPct } = {}) {
  if (!Number.isFinite(coinPct) || !Number.isFinite(fxPct)) return null;

  if (Math.abs(fxPct) < FX_FLAT_PCT) {
    return '환율은 거의 그대로입니다. 원화 평가액 변화는 코인에서 나온 것으로 봐도 됩니다.';
  }
  if (coinPct * fxPct < 0) {
    return '코인과 환율이 서로 반대로 움직여 원화 평가액에서 일부 상쇄됐습니다. 코인만 따로 떼어 보세요.';
  }
  if (Math.abs(fxPct) > Math.abs(coinPct)) {
    return '원화 평가액 변화를 환율이 주도했습니다. 코인 자체의 움직임은 이보다 작으니 판단을 섞지 마세요.';
  }
  return '원화 평가액 변화는 코인이 주도했고 환율은 같은 방향으로 거들었습니다.';
}

// ── 2단계: 지표 정의 ────────────────────────────────────────────
// 기본 접힘 상태를 유지한다. 매번 읽을 내용이 아니라 헷갈릴 때만 펴보는 층이다.
export const DEFINITIONS = [
  {
    term: 'ETH/BTC 비율',
    desc: 'ETH 1개가 BTC 몇 개인지. 두 자산의 상대 강도이며, 이 서비스의 모든 판정이 이 숫자 하나에서 나온다. 달러 가격이 같이 빠져도 비율이 유지되면 상대 논지는 깨지지 않은 것이다.',
  },
  {
    term: '존 (REVIVAL / NEUTRAL / BREAKDOWN / CAPITULATION)',
    desc: '비율이 들어간 구간. 판정 순서는 REVIVAL → CAPITULATION → BREAKDOWN → NEUTRAL이며, CAPITULATION이 BREAKDOWN의 부분집합이라 이 순서가 지켜져야 경계가 겹치지 않는다.',
  },
  {
    term: '트랜치',
    desc: '한 번에 전량을 옮기지 않고 미리 정해둔 크기로 쪼갠 실행 단위. 트리거가 울릴 때마다 한 조각씩 집행해 타이밍을 한 번에 걸지 않기 위한 장치다.',
  },
  {
    term: 'L1 수수료 점유율',
    desc: '이더리움 L1 수수료를 주요 L2(Arbitrum·Base·Optimism) 합계와 견준 비중. 활동이 L1에 남아 있는지 L2로 빠져나가는지를 본다. DefiLlama 수치는 소각량의 근사 프록시일 뿐 정확한 소각량이 아니다.',
  },
  {
    term: '스테이블코인 체인 점유율',
    desc: '전체 스테이블코인 유통량 중 이더리움에 올라와 있는 비중. 자금이 실제로 어느 체인에 머무는지를 보는 지표로, 수수료보다 느리게 움직여 추세 확인용으로 쓴다.',
  },
  {
    term: 'USD/KRW와 기여분 분해',
    desc: '원화 평가액은 코인 가격과 환율이 곱해진 값이라, 코인이 그대로여도 원화가 약해지면 늘어난다. 그래서 변화를 코인분과 환율분으로 나눠 표시한다. 보유 수량을 바꿔도 비교가 흔들리지 않도록 양쪽 시점 모두 현재 수량으로 계산한다. 환율은 표시 전용이며 존 판정과 알림에는 쓰지 않는다 — ETH/BTC는 코인 대 코인 비율이라 환율과 무관하다.',
  },
];

// ── 3단계: 트리거 체크리스트 ────────────────────────────────────
// 존마다 해야 할 확인이 다르다. 위험 구간(BREAKDOWN/CAPITULATION)에서만 기본 펼침.
const CHECKLISTS = {
  CAPITULATION: {
    title: '역방향 존 — BTC→ETH 검토 전 확인',
    items: [
      '펀더멘털 판정이 "악화"인지 확인한다. 악화면 아직 칼을 잡는 자리다. 서두르지 않는다.',
      'L1 수수료 점유율이 바닥을 다지는지 최소 2주 흐름을 본다. 하루치로 판단하지 않는다.',
      'BTC→ETH로 옮길 트랜치 크기를 먼저 정한다. 정해두지 않으면 그 자리에서 과하게 넣는다.',
      '언스테이킹 큐 대기시간과 실제 집행까지 걸리는 시간을 확인한다.',
      '비과세 창구 D-day와 대조해 올해 안에 처리할 물량인지 판단한다.',
    ],
  },
  BREAKDOWN: {
    title: '구조적 이탈 경계 — ETH→BTC 트랜치 전 확인',
    items: [
      '펀더멘털 판정을 먼저 본다. "악화"면 신호 강도가 올라가고, "개선"이면 매크로발 하락이므로 보류한다.',
      'BTC도 같이 빠졌는지 확인한다. 둘 다 빠졌으면 시장 전체 이슈이지 ETH 고유 문제가 아니다.',
      '이번에 옮길 트랜치는 1개다. 한 번에 비중을 크게 바꾸지 않는다.',
      '언스테이킹 큐 대기시간을 확인한다. 지금 걸어도 며칠 뒤에 풀린다.',
      '비과세 창구 D-day를 확인하고 실현 손익이 올해 안에 잡히는지 본다.',
    ],
  },
  NEUTRAL: {
    title: '관망 — 지금 할 일',
    items: [
      '아무것도 하지 않는다. 이 구간에서 움직이는 건 트리거가 아니라 감이다.',
      '다음 경계까지 거리를 확인하고 트랜치 크기를 미리 정해둔다.',
      '알림은 존이 바뀔 때만 온다. 매일 확인하지 않아도 된다.',
    ],
  },
  REVIVAL: {
    title: '논지 부활 — 비중 확대 검토 전 확인',
    items: [
      '펀더멘털이 같이 개선됐는지 반드시 확인한다. 비율만 오른 반등은 되돌림이 잦다.',
      'L1 수수료 점유율과 스테이블코인 점유율이 같은 방향인지 교차 확인한다.',
      '이미 ETH 비중이 목표를 넘었는지 포트폴리오 표에서 확인한다.',
      '추격 매수 자리인지 되돌림 자리인지 30일 추세로 다시 본다.',
    ],
  },
};

// 위험 구간에서만 기본 펼침. 판단이 필요한 순간에 한 번 더 클릭하게 만들지 않는다.
const OPEN_ZONES = new Set(['BREAKDOWN', 'CAPITULATION']);

export function triggerChecklist(zone) {
  const entry = CHECKLISTS[zone];
  if (!entry) return null;
  return { ...entry, defaultOpen: OPEN_ZONES.has(zone) };
}
