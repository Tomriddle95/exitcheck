// Core analysis: fetch everything, cross-check CoinGecko vs Solana RPC,
// simulate exits, and produce an evidence-backed report object.
// Rule: no invented numbers. Missing API fields stay null and are rendered
// as "not returned by API" by the UI/CLI.
import { cg } from './coingecko.js';
import { mintState, largestAccounts } from './solana.js';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const stripNet = (id) => (id ? id.replace(/^solana_/, '') : null);

export function simulateExit(poolReserveUsd, sellUsd) {
  // Constant-product approximation. Assume the pool is balanced, so the quote
  // side holds ~half the reserve. Selling tokens worth S at spot into quote
  // reserve Q returns dy = Q*S/(Q+S); impact = S/(Q+S).
  if (!poolReserveUsd || poolReserveUsd <= 0 || !sellUsd || sellUsd <= 0) return null;
  const Q = poolReserveUsd / 2;
  const received = (Q * sellUsd) / (Q + sellUsd);
  return {
    sellUsd,
    receivedUsd: received,
    impactPct: (1 - received / sellUsd) * 100,
    quoteReserveDrainedPct: (received / Q) * 100,
    sellAsPctOfPoolReserve: (sellUsd / poolReserveUsd) * 100,
  };
}

function verdict({ topPoolReserve, totalReserve, impact1k, mintAuth, freezeAuth, honeypot, top10, gtScore, drawdownPct }) {
  const flags = [];
  if (honeypot === 'yes') flags.push({ level: 'bad', text: 'CoinGecko flags this token as a honeypot. You may not be able to sell at all.' });
  if (mintAuth) flags.push({ level: 'warn', text: 'Mint authority is still enabled on-chain: supply can be inflated.' });
  if (freezeAuth) flags.push({ level: 'warn', text: 'Freeze authority is still enabled on-chain: your token account could be frozen.' });
  if (top10 !== null && top10 > 50) flags.push({ level: 'warn', text: `Top 10 holders control ${top10.toFixed(1)}% of supply: a few wallets can crash the exit.` });
  if (drawdownPct !== null && drawdownPct !== undefined && drawdownPct > 30) flags.push({ level: 'warn', text: `Price is ${drawdownPct.toFixed(1)}% below its 24h high in the top pool: exit liquidity can vanish fast in a falling token.` });
  if (gtScore !== null && gtScore < 40) flags.push({ level: 'warn', text: `GT score is low (${gtScore.toFixed(0)}/100).` });

  let headline, level;
  if (honeypot === 'yes') { headline = 'Do not buy: honeypot flag. Exit may be impossible.'; level = 'bad'; }
  else if (!topPoolReserve) { headline = 'No pool reserve returned by the API: exit liquidity cannot be verified.'; level = 'bad'; }
  else if (impact1k !== null && impact1k < 1 && topPoolReserve > 100000) {
    headline = `Easy exit at retail size: a $1,000 sell costs about ${impact1k.toFixed(2)}% in price impact in the top pool.`;
    level = 'good';
  } else if (impact1k !== null && impact1k < 5) {
    headline = `Workable exit, but size matters: a $1,000 sell costs about ${impact1k.toFixed(1)}% in impact. Split larger sells.`;
    level = 'warn';
  } else {
    headline = `Thin exit: a $1,000 sell costs about ${impact1k?.toFixed(1)}% in impact in the top pool. You may not get out near the quoted price.`;
    level = 'bad';
  }
  if (totalReserve && topPoolReserve && totalReserve > topPoolReserve * 3) {
    flags.push({ level: 'info', text: 'Liquidity is spread across pools; a router splitting your sell could do better than this single-pool estimate.' });
  }
  return { headline, level, flags };
}

export async function analyzeToken(mint, { sellSizes = [100, 1000, 10000] } = {}) {
  const evidence = [];
  const add = (label, value, src) => evidence.push({ label, value, source: src.source || src.endpoint, endpoint: src.endpoint, fetchedAt: src.fetchedAt });

  const tokenRes = await cg.tokenWithPools(mint);
  const t = tokenRes.json.data?.attributes || {};
  const pools = (tokenRes.json.included || [])
    .filter(p => p.type === 'pool')
    .map(p => {
      const a = p.attributes;
      const base = stripNet(p.relationships?.base_token?.data?.id);
      return {
        address: a.address, name: a.name, dex: p.relationships?.dex?.data?.id ?? null,
        reserveUsd: num(a.reserve_in_usd),
        volume24hUsd: num(a.volume_usd?.h24),
        priceChange24hPct: num(a.price_change_percentage?.h24),
        poolCreatedAt: a.pool_created_at ?? null,
        tokenIsBase: base === mint,
        txns24h: a.transactions?.h24 ?? null,
      };
    })
    .sort((a, b) => (b.reserveUsd || 0) - (a.reserveUsd || 0));
  const topPool = pools[0] || null;

  // Info + RPC in parallel; OHLCV needs the top pool address.
  const [infoRes, mintRes, largestRes, ohlcvRes] = await Promise.all([
    cg.tokenInfo(mint).catch(e => ({ error: e.message, endpoint: e.endpoint, fetchedAt: new Date().toISOString(), source: 'CoinGecko/GeckoTerminal' })),
    mintState(mint),
    largestAccounts(mint),
    topPool ? cg.poolOhlcvHour(topPool.address, 24).catch(e => ({ error: e.message, endpoint: e.endpoint, fetchedAt: new Date().toISOString(), source: 'CoinGecko/GeckoTerminal' }))
            : Promise.resolve(null),
  ]);
  const info = infoRes.json?.data?.attributes || {};
  const holders = info.holders || {};

  // 24h drawdown from hourly OHLCV of the top pool.
  let drawdown = null;
  const candles = ohlcvRes?.json?.data?.attributes?.ohlcv_list || [];
  if (candles.length) {
    const high24 = Math.max(...candles.map(c => c[2]));
    const lastClose = candles[0][4];
    drawdown = { high24, lastClose, drawdownFromHighPct: high24 > 0 ? (1 - lastClose / high24) * 100 : null, candles: candles.length };
  }

  const totalReserve = num(t.total_reserve_in_usd);
  // Cross-checks: CoinGecko info vs on-chain mint state.
  const discrepancies = [];
  const cgMint = info.mint_authority;   // "yes" | "no" | undefined
  const cgFreeze = info.freeze_authority;
  if (!mintRes.error) {
    if (cgMint !== undefined && (cgMint === 'yes') !== Boolean(mintRes.mintAuthority))
      discrepancies.push(`Mint authority disagreement: CoinGecko info says "${cgMint}", Solana RPC says ${mintRes.mintAuthority ? 'enabled (' + mintRes.mintAuthority + ')' : 'revoked (null)'}. Trust the chain.`);
    if (cgFreeze !== undefined && (cgFreeze === 'yes') !== Boolean(mintRes.freezeAuthority))
      discrepancies.push(`Freeze authority disagreement: CoinGecko info says "${cgFreeze}", Solana RPC says ${mintRes.freezeAuthority ? 'enabled (' + mintRes.freezeAuthority + ')' : 'revoked (null)'}. Trust the chain.`);
    if (t.decimals !== undefined && mintRes.decimals !== t.decimals)
      discrepancies.push(`Decimals disagreement: CoinGecko says ${t.decimals}, mint account says ${mintRes.decimals}.`);
  }
  if (totalReserve !== null && topPool?.reserveUsd && totalReserve < topPool.reserveUsd)
    discrepancies.push(`Reserve inconsistency in API data: token total_reserve_in_usd (${Math.round(totalReserve)}) is less than the top pool reserve (${Math.round(topPool.reserveUsd)}). Exit simulation uses the top pool figure; treat the total with caution.`);
  // Concentration cross-check: largest token accounts vs supply (note: largest
  // accounts are usually pool vaults / CEX wallets, so this is an upper bound,
  // not the same measure as holder distribution).
  let largest = null;
  if (!largestRes.error && !mintRes.error && mintRes.supplyUi > 0) {
    const top = largestRes.accounts.slice(0, 10);
    const sumUi = top.reduce((s, a) => s + (a.uiAmount || 0), 0);
    largest = { accounts: top, top10AccountsPctOfSupply: (sumUi / mintRes.supplyUi) * 100 };
  }

  const priceUsd = num(t.price_usd);
  const exits = sellSizes.map(s => simulateExit(topPool?.reserveUsd, s)).filter(Boolean);
  const impact1k = simulateExit(topPool?.reserveUsd, 1000)?.impactPct ?? null;
  const top10 = num(holders.distribution_percentage?.top_10);

  add('Price (USD)', priceUsd, tokenRes);
  add('Market cap (USD)', num(t.market_cap_usd), tokenRes);
  add('Total reserve across pools (USD)', totalReserve, tokenRes);
  add('24h volume (USD)', num(t.volume_usd?.h24), tokenRes);
  add('Top pool reserve (USD)', topPool?.reserveUsd ?? null, tokenRes);
  add('GT score', num(info.gt_score), infoRes);
  add('Holders', holders.count ?? null, infoRes);
  add('Top-10 holder %', top10, infoRes);
  add('Mint authority (CoinGecko)', cgMint ?? null, infoRes);
  add('Freeze authority (CoinGecko)', cgFreeze ?? null, infoRes);
  add('Honeypot flag', info.is_honeypot ?? null, infoRes);
  add('Developer holding %', num(info.developer_holding_percentage), infoRes);
  if (!mintRes.error) {
    add('Mint authority (Solana RPC)', mintRes.mintAuthority ?? 'revoked (null)', mintRes);
    add('Freeze authority (Solana RPC)', mintRes.freezeAuthority ?? 'revoked (null)', mintRes);
    add('Supply (UI, Solana RPC)', mintRes.supplyUi, mintRes);
  }
  if (drawdown) add('Drawdown from 24h high, top pool (%)', drawdown.drawdownFromHighPct, ohlcvRes);

  return {
    mint,
    fetchedAt: new Date().toISOString(),
    dataSource: tokenRes.source,
    token: {
      name: t.name ?? null, symbol: t.symbol ?? null, decimals: t.decimals ?? null,
      imageUrl: t.image_url ?? null, coingeckoCoinId: t.coingecko_coin_id ?? null,
      priceUsd, marketCapUsd: num(t.market_cap_usd), fdvUsd: num(t.fdv_usd),
      totalReserveUsd: totalReserve, volume24hUsd: num(t.volume_usd?.h24),
    },
    security: {
      gtScore: num(info.gt_score), gtScoreDetails: info.gt_score_details ?? null,
      gtVerified: info.gt_verified ?? null,
      holdersCount: holders.count ?? null,
      holderDistribution: holders.distribution_percentage ?? null,
      holdersUpdatedAt: holders.last_updated ?? null,
      mintAuthorityCg: cgMint ?? null, freezeAuthorityCg: cgFreeze ?? null,
      isHoneypot: info.is_honeypot ?? null,
      developerAddress: info.developer_address ?? null,
      developerHoldingPct: num(info.developer_holding_percentage),
      infoError: infoRes.error ?? null,
    },
    onchain: mintRes.error
      ? { error: mintRes.error, endpoint: mintRes.endpoint, fetchedAt: mintRes.fetchedAt }
      : { ...mintRes },
    largestAccounts: largestRes.error
      ? { error: largestRes.error, endpoint: largestRes.endpoint, fetchedAt: largestRes.fetchedAt }
      : largest,
    pools, topPool, drawdown, exits, discrepancies, evidence,
    verdict: verdict({
      topPoolReserve: topPool?.reserveUsd ?? null, totalReserve, impact1k,
      mintAuth: mintRes.error ? cgMint === 'yes' : Boolean(mintRes.mintAuthority),
      freezeAuth: mintRes.error ? cgFreeze === 'yes' : Boolean(mintRes.freezeAuthority),
      honeypot: info.is_honeypot ?? null, top10, gtScore: num(info.gt_score), drawdownPct: drawdown?.drawdownFromHighPct ?? null,
    }),
    assumptions: [
      'Exit estimates use a constant-product (x*y=k) approximation against the top pool only, assuming a balanced pool (quote side ≈ half the reserve).',
      'Real pools (Raydium CLMM, Meteora DLMM, Orca Whirlpools) use concentrated liquidity, so actual impact can be lower or higher; swap fees and priority fees are excluded.',
      'A router splitting a sell across pools can beat the single-pool estimate. Treat numbers as a floor for planning, not a quote.',
      'This is data, not financial advice.',
    ],
  };
}
