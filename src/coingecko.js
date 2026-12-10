// CoinGecko onchain client with three modes:
//   pro     -> pro-api.coingecko.com/api/v3/onchain/...  (x-cg-pro-api-key)
//   demo    -> api.coingecko.com/api/v3/onchain/...      (x-cg-demo-api-key)
//   keyless -> api.geckoterminal.com/api/v2/...          (public, low rate limit)
// All three return the same JSON:API shapes. Every result carries the source
// label and fetch timestamp so the UI can show exactly where a number came from.
import { config } from './config.js';

const BASES = {
  pro: 'https://pro-api.coingecko.com/api/v3/onchain',
  demo: 'https://api.coingecko.com/api/v3/onchain',
  keyless: 'https://api.geckoterminal.com/api/v2',
};
export const SOURCE_LABELS = {
  pro: 'CoinGecko Pro API (onchain)',
  demo: 'CoinGecko Demo API (onchain)',
  keyless: 'GeckoTerminal public API (keyless fallback, CoinGecko data)',
};

export class ApiError extends Error {
  constructor(message, status, endpoint) {
    super(message);
    this.status = status;
    this.endpoint = endpoint;
  }
}

async function get(path) {
  const plan = BASES[config.plan] ? config.plan : 'keyless';
  const url = BASES[plan] + path;
  const headers = { accept: 'application/json' };
  if (plan === 'pro' && config.apiKey) headers['x-cg-pro-api-key'] = config.apiKey;
  if (plan === 'demo' && config.apiKey) headers['x-cg-demo-api-key'] = config.apiKey;
  let res;
  try {
    res = await fetch(url, { headers });
  } catch (e) {
    throw new ApiError(`Network error reaching ${SOURCE_LABELS[plan]}: ${e.message}`, 0, path);
  }
  if (res.status === 429) {
    throw new ApiError(
      `Rate limited (HTTP 429) by ${SOURCE_LABELS[plan]} on ${path}. ` +
      (plan === 'keyless'
        ? 'The keyless fallback has a low limit; wait a minute or set COINGECKO_API_KEY + COINGECKO_PLAN=demo/pro in .env.'
        : 'Wait for the limit window to reset or check your plan quota.'),
      429, path);
  }
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    throw new ApiError(`HTTP ${res.status} from ${SOURCE_LABELS[plan]} on ${path}: ${body}`, res.status, path);
  }
  return { json: await res.json(), source: SOURCE_LABELS[plan], plan, endpoint: path, fetchedAt: new Date().toISOString() };
}

export const cg = {
  tokenWithPools: (mint) => get(`/networks/solana/tokens/${mint}?include=top_pools`),
  tokenInfo: (mint) => get(`/networks/solana/tokens/${mint}/info`),
  poolOhlcvHour: (pool, limit = 24) => get(`/networks/solana/pools/${pool}/ohlcv/hour?aggregate=1&limit=${limit}`),
  searchPools: (query) => get(`/search/pools?query=${encodeURIComponent(query)}&network=solana&page=1`),
};
