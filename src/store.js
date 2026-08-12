// 기록 영속화 (JSON 파일) — DATA_DIR/history.json, 최대 400건 유지

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

const MAX_ENTRIES = 400;

const historyPath = () => path.join(config.dataDir, 'history.json');
const lastPricesPath = () => path.join(config.dataDir, 'last-prices.json');

// 마지막으로 성공한 시세. CoinGecko가 429를 뱉을 때 화면을 채우는 용도로만 쓰고,
// 존 판정과 알림 발송에는 절대 쓰지 않는다 (오래된 값으로 트리거가 울리면 안 된다).
export async function loadLastPrices() {
  try {
    const parsed = JSON.parse(await readFile(lastPricesPath(), 'utf8'));
    if (!parsed?.at || !parsed?.data?.ethBtcRatio) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveLastPrices(data, at = new Date().toISOString()) {
  try {
    await mkdir(config.dataDir, { recursive: true });
    await writeFile(lastPricesPath(), JSON.stringify({ at, data }, null, 2));
  } catch (err) {
    console.error('[store] last-prices.json 저장 실패:', err?.message ?? err);
  }
}

export async function loadHistory() {
  try {
    const raw = await readFile(historyPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // 파일 없음/손상 — 읽기 실패가 서비스를 죽이면 안 된다. 빈 배열로 시작.
    return [];
  }
}

export async function lastSnapshot() {
  const history = await loadHistory();
  return history.length > 0 ? history[history.length - 1] : null;
}

export async function appendSnapshot(snapshot) {
  const history = await loadHistory();
  history.push(snapshot);
  const trimmed = history.slice(-MAX_ENTRIES);
  try {
    await mkdir(config.dataDir, { recursive: true });
    await writeFile(historyPath(), JSON.stringify(trimmed, null, 2));
  } catch (err) {
    console.error('[store] history.json 저장 실패:', err?.message ?? err);
  }
  return trimmed;
}
