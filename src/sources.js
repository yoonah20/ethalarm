// 외부 API 호출 (전부 무료, 키 불필요)

const TIMEOUT_MS = 15_000;

const COINGECKO_URL =
  'https://api.coingecko.com/api/v3/simple/price' +
  '?ids=bitcoin,ethereum,aave,bittensor&vs_currencies=usd,krw,btc&include_24hr_change=true';

const FEE_CHAINS = ['ethereum', 'arbitrum', 'base', 'optimism'];

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} — ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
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
