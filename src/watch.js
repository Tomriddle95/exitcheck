// Watch mode: the agent part. Re-checks a watchlist on an interval, diffs
// against the previous snapshot in a local JSON file, and alerts on
// liquidity collapse, concentration creep, authority changes, or drawdown.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';
import { analyzeToken } from './analyze.js';
import { fmtUsd, fmtPct } from './report.js';

const statePath = join(config.root, '.exitcheck-state.json');
const watchlistPath = join(config.root, 'watchlist.json');

export function loadWatchlist() {
  if (!existsSync(watchlistPath)) return [];
  const raw = JSON.parse(readFileSync(watchlistPath, 'utf8'));
  const list = Array.isArray(raw) ? raw : raw.mints || [];
  return list.map(m => typeof m === 'string' ? { mint: m } : m);
}
const loadState = () => existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
const saveState = (s) => writeFileSync(statePath, JSON.stringify(s, null, 2));

function snapshot(r) {
  return {
    at: r.fetchedAt,
    name: r.token.name, symbol: r.token.symbol, priceUsd: r.token.priceUsd,
    totalReserveUsd: r.token.totalReserveUsd,
    topPoolReserveUsd: r.topPool?.reserveUsd ?? null,
    top10Pct: r.security.holderDistribution ? Number(r.security.holderDistribution.top_10) : null,
    mintAuthority: r.onchain.error ? null : r.onchain.mintAuthority,
    freezeAuthority: r.onchain.error ? null : r.onchain.freezeAuthority,
    drawdownFromHighPct: r.drawdown?.drawdownFromHighPct ?? null,
  };
}

export function diffSnapshots(prev, cur, th = config.thresholds) {
  const alerts = [];
  if (!prev) return alerts;
  if (prev.totalReserveUsd && cur.totalReserveUsd) {
    const drop = (1 - cur.totalReserveUsd / prev.totalReserveUsd) * 100;
    if (drop > th.liquidityDropPct)
      alerts.push(`Liquidity dropped ${drop.toFixed(1)}% (${fmtUsd(prev.totalReserveUsd)} -> ${fmtUsd(cur.totalReserveUsd)} total reserve). Exit is getting thinner.`);
  }
  if (prev.top10Pct !== null && cur.top10Pct !== null && cur.top10Pct - prev.top10Pct > th.concentrationRisePp)
    alerts.push(`Top-10 holder concentration rose ${(cur.top10Pct - prev.top10Pct).toFixed(1)}pp (${fmtPct(prev.top10Pct, 1)} -> ${fmtPct(cur.top10Pct, 1)}).`);
  if (!prev.mintAuthority && cur.mintAuthority)
    alerts.push(`Mint authority became enabled (${cur.mintAuthority}). Supply can now be inflated.`);
  if (!prev.freezeAuthority && cur.freezeAuthority)
    alerts.push(`Freeze authority became enabled (${cur.freezeAuthority}). Accounts can now be frozen.`);
  if (cur.drawdownFromHighPct !== null && cur.drawdownFromHighPct > th.drawdownPct)
    alerts.push(`Price is ${cur.drawdownFromHighPct.toFixed(1)}% below its 24h high (threshold ${th.drawdownPct}%).`);
  return alerts;
}

async function sendWebhook(text) {
  if (!config.alertWebhookUrl) return;
  try {
    await fetch(config.alertWebhookUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, source: 'ExitCheck watch' }),
    });
  } catch (e) { console.error(`Webhook failed: ${e.message}`); }
}

export async function watchOnce() {
  const list = loadWatchlist();
  if (!list.length) {
    console.log('Watchlist is empty. Copy watchlist.example.json to watchlist.json and add mint addresses.');
    return [];
  }
  const state = loadState();
  const allAlerts = [];
  for (const { mint, label } of list) {
    try {
      const r = await analyzeToken(mint);
      const cur = snapshot(r);
      const alerts = diffSnapshots(state[mint], cur);
      const tag = `${label || cur.symbol || mint.slice(0, 8)}`;
      console.log(`[${cur.at}] ${tag}: price ${fmtUsd(cur.priceUsd)}, total reserve ${fmtUsd(cur.totalReserveUsd)}, top-10 ${fmtPct(cur.top10Pct, 1)}${state[mint] ? '' : ' (baseline saved)'}`);
      for (const a of alerts) {
        const line = `ALERT ${tag} (${mint}): ${a}`;
        console.log(line);
        allAlerts.push(line);
        await sendWebhook(line);
      }
      state[mint] = cur;
    } catch (e) {
      console.error(`[${new Date().toISOString()}] ${mint}: check failed: ${e.message}`);
    }
  }
  saveState(state);
  return allAlerts;
}

export async function watchLoop() {
  console.log(`ExitCheck watch: every ${config.watchIntervalSeconds}s. Ctrl+C to stop.`);
  await watchOnce();
  setInterval(() => watchOnce().catch(e => console.error(e.message)), config.watchIntervalSeconds * 1000);
}
