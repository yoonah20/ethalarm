// 보유 수량 — 환경변수가 기본값이고, 대시보드에서 고친 값이 있으면 그게 우선한다.
// DATA_DIR/holdings.json에 저장하므로 Railway 볼륨이 붙어 있어야 재배포 후에도 남는다.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

export const ASSETS = Object.keys(config.holdings);

const holdingsPath = () => path.join(config.dataDir, 'holdings.json');

const isValidQty = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function defaultHoldings() {
  return { ...config.holdings };
}

export async function loadHoldings() {
  const merged = defaultHoldings();
  try {
    const stored = JSON.parse(await readFile(holdingsPath(), 'utf8'));
    for (const asset of ASSETS) {
      if (isValidQty(stored?.[asset])) merged[asset] = stored[asset];
    }
  } catch {
    // 파일 없음/손상 — 환경변수 기본값을 그대로 쓴다. 서비스를 죽이지 않는다.
  }
  return merged;
}

// 폼 입력(문자열)을 검증해 숫자로 바꾼다. 하나라도 이상하면 통째로 거부한다.
export function parseHoldings(input) {
  const next = {};
  for (const asset of ASSETS) {
    const raw = input?.[asset];
    if (raw === undefined || raw === '') throw new Error(`${asset} 수량이 비어 있습니다`);
    const n = Number(raw);
    if (!isValidQty(n)) throw new Error(`${asset} 수량이 올바르지 않습니다: ${raw}`);
    next[asset] = n;
  }
  return next;
}

export async function saveHoldings(next) {
  await mkdir(config.dataDir, { recursive: true });
  await writeFile(holdingsPath(), JSON.stringify(next, null, 2));
  return next;
}
