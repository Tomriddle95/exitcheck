#!/usr/bin/env node
// Usage:
//   node cli.js <mint> [--sell 500,2500]   one-off exit memo
//   node cli.js search <query>             find mints by name/symbol
//   node cli.js watch [--once]             autonomous watchlist monitoring
import { analyzeToken } from './src/analyze.js';
import { cg } from './src/coingecko.js';
import { renderMemo, fmtUsd } from './src/report.js';
import { watchOnce, watchLoop } from './src/watch.js';

const [cmd, ...rest] = process.argv.slice(2);
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

try {
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log('Usage:\n  node cli.js <mint> [--sell 500,2500]\n  node cli.js search <query>\n  node cli.js watch [--once]');
  } else if (cmd === 'watch') {
    if (rest.includes('--once')) await watchOnce(); else await watchLoop();
  } else if (cmd === 'search') {
    const q = rest.join(' ');
    if (!q) throw new Error('Give a search query, e.g. node cli.js search bonk');
    const r = await cg.searchPools(q);
    const seen = new Set();
    for (const p of r.json.data || []) {
      const mint = p.relationships?.base_token?.data?.id?.replace(/^solana_/, '');
      if (!mint || seen.has(mint)) continue;
      seen.add(mint);
      console.log(`${p.attributes.name.padEnd(28)} reserve ${fmtUsd(Number(p.attributes.reserve_in_usd)).padEnd(14)} mint ${mint}`);
      if (seen.size >= 10) break;
    }
    if (!seen.size) console.log('No Solana pools found for that query.');
    console.log(`Source: ${r.source}`);
  } else if (MINT_RE.test(cmd)) {
    let sellSizes = [100, 1000, 10000];
    const i = rest.indexOf('--sell');
    if (i >= 0 && rest[i + 1]) sellSizes = rest[i + 1].split(',').map(Number).filter(n => n > 0);
    const report = await analyzeToken(cmd, { sellSizes });
    console.log(renderMemo(report));
  } else {
    console.error(`"${cmd}" is not a Solana mint address. Try: node cli.js search ${cmd}`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exitCode = 1;
}
