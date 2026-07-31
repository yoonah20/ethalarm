// 텔레그램/디스코드 발송, 메시지 작성
// 알림은 존이 바뀔 때만 나간다 — 발송 여부 판단은 index.js의 runCheck가 한다.

import { config } from './config.js';

const TIMEOUT_MS = 15_000;

const fmtUsd = (n) =>
  n == null ? '—' : `$${Math.round(n).toLocaleString('en-US')}`;

export function composeMessage(report, prevZone = null) {
  const meta = report.zoneMeta;
  const lines = [];
  lines.push(
    `🔔 [ETHALARM] 존 변경: ${prevZone ?? '(첫 기록)'} → ${report.zone} (${meta?.label ?? ''})`,
  );
  lines.push('');
  lines.push(`ETH/BTC 비율: ${report.ratio != null ? report.ratio.toFixed(5) : '—'}`);
  if (report.prices) {
    lines.push(`BTC ${fmtUsd(report.prices.BTC.usd)} / ETH ${fmtUsd(report.prices.ETH.usd)}`);
  }
  const f = report.fundamentals;
  if (f) {
    const sign = f.score > 0 ? `+${f.score}` : `${f.score}`;
    lines.push(`펀더멘털: ${f.verdict} (score ${sign})`);
    for (const reason of f.reasons) lines.push(`  · ${reason}`);
    for (const note of f.notes) lines.push(`  · ${note}`);
  }
  if (meta) lines.push(`판단: ${meta.advice}`);
  if (report.portfolio) {
    const eok = report.portfolio.totalKrw > 0
      ? ` (약 ${(report.portfolio.totalKrw / 1e8).toFixed(1)}억 원)`
      : '';
    lines.push(`포트폴리오 합계: ${fmtUsd(report.portfolio.totalUsd)}${eok}`);
  }
  if (report.taxDday != null) {
    lines.push(`비과세 창구: D-${report.taxDday} (${report.taxDeadline})`);
  }
  return lines.join('\n');
}

async function postJson(url, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function sendTelegram(text) {
  return postJson(
    `https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`,
    { chat_id: config.telegramChatId, text, disable_web_page_preview: true },
  );
}

function sendDiscord(text) {
  return postJson(config.discordWebhookUrl, { content: text });
}

// 설정 안 된 채널은 조용히 건너뛴다. 둘 다 비어 있으면 콘솔에만 출력.
// 발송 실패가 전체 체크를 죽이면 안 된다 — Promise.allSettled.
export async function sendNotifications(text) {
  const channels = [];
  if (config.telegramBotToken && config.telegramChatId) {
    channels.push({ name: 'telegram', promise: sendTelegram(text) });
  }
  if (config.discordWebhookUrl) {
    channels.push({ name: 'discord', promise: sendDiscord(text) });
  }

  if (channels.length === 0) {
    console.log('[notify] 알림 채널 미설정 — 콘솔 출력만:\n' + text);
    return;
  }

  const results = await Promise.allSettled(channels.map((c) => c.promise));
  results.forEach((result, i) => {
    const name = channels[i].name;
    if (result.status === 'fulfilled') {
      console.log(`[notify] ${name} 발송 완료`);
    } else {
      console.error(`[notify] ${name} 발송 실패:`, result.reason?.message ?? result.reason);
    }
  });
}
