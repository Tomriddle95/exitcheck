// Zero-dependency config: reads process.env, then a local .env file if present.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv() {
  const path = join(root, '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadDotEnv();

export const config = {
  root,
  // pro | demo | keyless. Auto-detected from key presence if unset.
  plan: (process.env.COINGECKO_PLAN || '').toLowerCase() ||
    (process.env.COINGECKO_API_KEY ? 'demo' : 'keyless'),
  apiKey: process.env.COINGECKO_API_KEY || '',
  solanaRpc: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
  port: Number(process.env.PORT || 4173),
  watchIntervalSeconds: Number(process.env.WATCH_INTERVAL_SECONDS || 300),
  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || '',
  thresholds: {
    liquidityDropPct: Number(process.env.ALERT_LIQUIDITY_DROP_PCT || 20),
    concentrationRisePp: Number(process.env.ALERT_CONCENTRATION_RISE_PP || 5),
    drawdownPct: Number(process.env.ALERT_DRAWDOWN_PCT || 30),
  },
};
