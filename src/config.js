// 환경변수 파싱, 존 경계값, 보유 수량, ZONE_META

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function str(name, fallback) {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? fallback : raw;
}

export const config = {
  tz: str('TZ', 'Asia/Seoul'),
  cronSchedule: str('CRON_SCHEDULE', '0 9 * * *'),
  port: num('PORT', 3000),
  dataDir: str('DATA_DIR', './data'),

  zones: {
    revival: num('ZONE_REVIVAL', 0.035),
    breakdown: num('ZONE_BREAKDOWN', 0.025),
    capitulation: num('ZONE_CAPITULATION', 0.022),
  },

  holdings: {
    BTC: num('HOLD_BTC', 10),
    ETH: num('HOLD_ETH', 200),
    AAVE: num('HOLD_AAVE', 200),
    TAO: num('HOLD_TAO', 50),
  },

  taxDeadline: str('TAX_DEADLINE', '2026-12-31'),

  // 설정하면 대시보드에서 수량을 고칠 때 이 토큰을 요구한다. 비우면 누구나 수정 가능.
  editToken: str('EDIT_TOKEN', ''),

  telegramBotToken: str('TELEGRAM_BOT_TOKEN', ''),
  telegramChatId: str('TELEGRAM_CHAT_ID', ''),
  discordWebhookUrl: str('DISCORD_WEBHOOK_URL', ''),
};

export const ZONE_META = {
  REVIVAL: {
    label: '논지 부활',
    advice:
      'ETH 홀드 유지 또는 비중 확대 검토. 펀더멘털이 같이 개선됐는지 반드시 확인.',
    color: 'sage',
  },
  NEUTRAL: {
    label: '관망',
    advice: '움직일 자리 아님. 트리거 대기.',
    color: 'dim',
  },
  BREAKDOWN: {
    label: '구조적 이탈 경계',
    advice:
      'ETH→BTC 트랜치 1개 실행 검토. 펀더멘털 동반 악화면 신호 강도 상승, 매크로발 동반 하락이면 보류.',
    color: 'amber',
  },
  CAPITULATION: {
    label: '역방향 존',
    advice:
      '역사적 극단 구간. ETH 생태계가 살아있다면 BTC→ETH가 비대칭적으로 유리해지는 지점. 던지지 말 것.',
    color: 'oxblood',
  },
};

export const ZONE_ORDER = ['REVIVAL', 'NEUTRAL', 'BREAKDOWN', 'CAPITULATION'];
