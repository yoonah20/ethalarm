// 외부 API 호출 (전부 무료, 키 불필요)

const TIMEOUT_MS = 15_000;

const COINGECKO_URL =
  'https://api.coingecko.com/api/v3/simple/price' +
  '?ids=bitcoin,ethereum,aave,bittensor&vs_currencies=usd,krw,btc&include_24hr_change=true';

const FEE_CHAINS = ['ethereum', 'arbitrum', 'base', 'optimism'];

// 재시도 대상 상태코드. 429는 CoinGecko 무료 티어에서 흔하고, 공유 클라우드 IP
// (Railway 등)에서는 우리 호출량과 무관하게도 걸린다.
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 600;
// 대시보드 요청을 오래 붙잡지 않도록 Retry-After를 그대로 따르지 않고 상한을 둔다.
// 더 긴 대기는 cron 쪽 재시도(runCheck)가 맡는다.
const MAX_RETRY_WAIT_MS = 5_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const jitterBackoff = (attempt) =>
  BASE_BACKOFF_MS * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);

function waitFor(retryAfter, attempt) {
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, MAX_RETRY_WAIT_MS);
    const when = Date.parse(retryAfter);
    if (Number.isFinite(when)) {
      return Math.min(Math.max(when - Date.now(), 0), MAX_RETRY_WAIT_MS);
    }
  }
  return jitterBackoff(attempt);
}

function describe(url, status) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // URL 파싱 실패하면 원문을 그대로 쓴다
  }
  return status === 429
    ? `HTTP 429 — ${host} 레이트리밋 (무료 티어 한도)`
    : `HTTP ${status} — ${host}`;
}

async function attemptJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (res.ok) return { ok: true, json: await res.json() };
    return { ok: false, status: res.status, retryAfter: res.headers.get('retry-after') };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url) {
  let last = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let result;
    try {
      result = await attemptJson(url);
    } catch (err) {
      // 네트워크 오류/타임아웃 — 재시도 대상
      last = err;
      if (attempt === MAX_ATTEMPTS) throw err;
      await sleep(jitterBackoff(attempt));
      continue;
    }
    if (result.ok) return result.json;

    last = new Error(describe(url, result.status));
    if (!RETRYABLE.has(result.status) || attempt === MAX_ATTEMPTS) throw last;
    const wait = waitFor(result.retryAfter, attempt);
    console.warn(`[sources] ${last.message} — ${wait}ms 후 재시도 (${attempt}/${MAX_ATTEMPTS - 1})`);
    await sleep(wait);
  }
  throw last;
}

// 소스별 개별 래핑: 하나가 실패해도 나머지 리포트는 정상 생성된다.
async function guarded(fn) {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

// 1. 가격 및 비율 — CoinGecko. ethereum.btc 값이 ETH/BTC 비율.
export function fetchPrices() {
  return guarded(async () => {
    const raw = await fetchJson(COINGECKO_URL);
    const pick = (id) => {
      const c = raw?.[id];
      if (!c || typeof c.usd !== 'number') {
        throw new Error(`CoinGecko 응답에 ${id} 데이터가 없음`);
      }
      return {
        usd: c.usd,
        krw: typeof c.krw === 'number' ? c.krw : null,
        btc: typeof c.btc === 'number' ? c.btc : null,
        change24h: typeof c.usd_24h_change === 'number' ? c.usd_24h_change : null,
      };
    };
    const eth = pick('ethereum');
    if (typeof eth.btc !== 'number') throw new Error('ethereum.btc(ETH/BTC 비율) 누락');
    return {
      BTC: pick('bitcoin'),
      ETH: eth,
      AAVE: pick('aave'),
      TAO: pick('bittensor'),
      ethBtcRatio: eth.btc,
    };
  });
}

// 2. L1 수수료 및 L2 대비 점유율 — DefiLlama
export function fetchFees() {
  return guarded(async () => {
    const results = await Promise.all(
      FEE_CHAINS.map((chain) => fetchJson(`https://api.llama.fi/overview/fees/${chain}`)),
    );
    const byChain = {};
    FEE_CHAINS.forEach((chain, i) => {
      const { total24h = 0, total7d = 0, total30d = 0 } = results[i] ?? {};
      byChain[chain] = { total24h, total7d, total30d };
    });
    const sumOf = (key) => FEE_CHAINS.reduce((acc, c) => acc + (byChain[c][key] || 0), 0);
    const sum24h = sumOf('total24h');
    const sum30d = sumOf('total30d');
    return {
      byChain,
      ethTotal24h: byChain.ethereum.total24h,
      ethSharePct24h: sum24h > 0 ? (byChain.ethereum.total24h / sum24h) * 100 : null,
      ethSharePct30d: sum30d > 0 ? (byChain.ethereum.total30d / sum30d) * 100 : null,
    };
  });
}

// 3. 스테이블코인 체인 점유율 — DefiLlama (totalCirculatingUSD.peggedUSD 기준)
export function fetchStablecoins() {
  return guarded(async () => {
    const chains = await fetchJson('https://stablecoins.llama.fi/stablecoinchains');
    if (!Array.isArray(chains)) throw new Error('stablecoinchains 응답이 배열이 아님');
    const circulating = (c) => c?.totalCirculatingUSD?.peggedUSD ?? 0;
    const total = chains.reduce((acc, c) => acc + circulating(c), 0);
    const eth = chains.find((c) => c?.name === 'Ethereum');
    if (!eth || total <= 0) throw new Error('이더리움 스테이블코인 데이터 없음');
    return {
      ethCirculatingUsd: circulating(eth),
      totalCirculatingUsd: total,
      ethSharePct: (circulating(eth) / total) * 100,
    };
  });
}

export async function fetchAllSources() {
  const [prices, fees, stables] = await Promise.all([
    fetchPrices(),
    fetchFees(),
    fetchStablecoins(),
  ]);
  return { prices, fees, stables };
}
