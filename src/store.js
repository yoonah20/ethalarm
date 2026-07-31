// 기록 영속화 (JSON 파일) — DATA_DIR/history.json, 최대 400건 유지

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

const MAX_ENTRIES = 400;

const historyPath = () => path.join(config.dataDir, 'history.json');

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
