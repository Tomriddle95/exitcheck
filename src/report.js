// Plain-text memo rendering, shared by the CLI and watch-mode alerts.
export const fmtUsd = (v) => v === null || v === undefined ? 'not returned by API'
  : v >= 1 ? '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 })
  : '$' + v.toPrecision(4);
export const fmtPct = (v, d = 2) => v === null || v === undefined ? 'not returned by API' : v.toFixed(d) + '%';
export const fmtNum = (v) => v === null || v === undefined ? 'not returned by API' : Number(v).toLocaleString('en-US');

export function renderMemo(r) {
  const L = [];
  const t = r.token, s = r.security;
  L.push(`ExitCheck — ${t.name ?? 'Unknown'} (${t.symbol ?? '?'})`);
  L.push(`Mint: ${r.mint}`);
  L.push(`Data source: ${r.dataSource} | fetched ${r.fetchedAt}`);
  L.push('');
  L.push(`VERDICT: ${r.verdict.headline}`);
  for (const f of r.verdict.flags) L.push(`  [${f.level}] ${f.text}`);
  for (const d of r.discrepancies) L.push(`  [discrepancy] ${d}`);
  L.push('');
  L.push(`Price ${fmtUsd(t.priceUsd)} | Market cap ${fmtUsd(t.marketCapUsd)} | 24h volume ${fmtUsd(t.volume24hUsd)}`);
  L.push(`Total pool reserve ${fmtUsd(t.totalReserveUsd)} | Top pool ${r.topPool ? `${r.topPool.name} on ${r.topPool.dex}, reserve ${fmtUsd(r.topPool.reserveUsd)}` : 'not returned by API'}`);
  if (r.drawdown) L.push(`Drawdown from 24h high (top pool, hourly candles): ${fmtPct(r.drawdown.drawdownFromHighPct, 1)}`);
  L.push('');
  L.push('EXIT SIMULATOR (constant-product approximation, top pool only)');
  L.push('  Sell        You receive   Impact    Quote reserve drained');
  for (const e of r.exits) {
    L.push(`  ${fmtUsd(e.sellUsd).padEnd(11)} ${fmtUsd(e.receivedUsd).padEnd(13)} ${fmtPct(e.impactPct).padEnd(9)} ${fmtPct(e.quoteReserveDrainedPct)}`);
  }
  L.push('');
  L.push('SECURITY / CONCENTRATION');
  L.push(`  GT score: ${s.gtScore === null ? 'not returned by API' : s.gtScore.toFixed(1) + '/100'} | Holders: ${fmtNum(s.holdersCount)} | Top-10 holders: ${fmtPct(s.holderDistribution ? Number(s.holderDistribution.top_10) : null, 1)}`);
  L.push(`  Honeypot: ${s.isHoneypot ?? 'not returned by API'} | Dev holding: ${fmtPct(s.developerHoldingPct)}`);
  if (r.onchain.error) L.push(`  Solana RPC cross-check unavailable: ${r.onchain.error}`);
  else {
    L.push(`  On-chain mint authority: ${r.onchain.mintAuthority ?? 'revoked (null)'} | Freeze authority: ${r.onchain.freezeAuthority ?? 'revoked (null)'} | Supply: ${fmtNum(Math.round(r.onchain.supplyUi))} (slot ${r.onchain.slot})`);
  }
  if (r.largestAccounts?.error) L.push(`  Largest accounts unavailable: ${r.largestAccounts.error}`);
  else if (r.largestAccounts) L.push(`  Top-10 token accounts = ${fmtPct(r.largestAccounts.top10AccountsPctOfSupply, 1)} of supply (includes pool vaults/CEX, upper bound only)`);
  L.push('');
  L.push('POOLS');
  for (const p of r.pools) L.push(`  ${p.name} (${p.dex}) reserve ${fmtUsd(p.reserveUsd)} vol24h ${fmtUsd(p.volume24hUsd)} ${p.address}`);
  L.push('');
  L.push('ASSUMPTIONS');
  for (const a of r.assumptions) L.push(`  - ${a}`);
  L.push('');
  L.push('Data by CoinGecko. Not financial advice.');
  return L.join('\n');
}
