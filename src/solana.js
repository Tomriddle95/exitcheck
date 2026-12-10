// Independent on-chain cross-check via Solana JSON-RPC. Public endpoint by
// default; set SOLANA_RPC_URL for a private/faster RPC. Failures are returned
// as { error } rather than thrown, so a rate-limited RPC never blocks a report.
import { config } from './config.js';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function rpc(method, params, attempt = 0) {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetch(config.solanaRpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const json = await res.json();
    if (json.error && json.error.code === 429 && attempt === 0) {
      await sleep(2000); // public RPC throttles bursts; one polite retry
      return rpc(method, params, 1);
    }
    if (json.error) {
      return { error: `RPC ${method} error ${json.error.code}: ${json.error.message}` +
        (json.error.code === 429 ? ' (public RPC rate limit; set SOLANA_RPC_URL to your own endpoint)' : ''),
        endpoint: `Solana RPC ${method}`, fetchedAt };
    }
    return { result: json.result, endpoint: `Solana RPC ${method}`, fetchedAt };
  } catch (e) {
    return { error: `RPC ${method} network error: ${e.message}`, endpoint: `Solana RPC ${method}`, fetchedAt };
  }
}

export async function mintState(mint) {
  const r = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
  if (r.error) return r;
  const v = r.result?.value;
  if (!v) return { error: 'Mint account not found on Solana mainnet.', endpoint: r.endpoint, fetchedAt: r.fetchedAt };
  const info = v.data?.parsed?.info;
  if (!info) return { error: `Account exists but is not a parsed SPL mint (owner ${v.owner}).`, endpoint: r.endpoint, fetchedAt: r.fetchedAt };
  return {
    endpoint: r.endpoint, fetchedAt: r.fetchedAt, slot: r.result.context?.slot ?? null,
    ownerProgram: v.owner,
    decimals: info.decimals,
    supplyRaw: info.supply,
    supplyUi: Number(info.supply) / 10 ** info.decimals,
    mintAuthority: info.mintAuthority ?? null,   // null = revoked / fixed supply
    freezeAuthority: info.freezeAuthority ?? null, // null = cannot freeze accounts
  };
}

export async function largestAccounts(mint) {
  const r = await rpc('getTokenLargestAccounts', [mint]);
  if (r.error) return r;
  return {
    endpoint: r.endpoint, fetchedAt: r.fetchedAt,
    accounts: (r.result?.value || []).map(a => ({
      address: a.address, amountRaw: a.amount, uiAmount: a.uiAmount, decimals: a.decimals,
    })),
  };
}
