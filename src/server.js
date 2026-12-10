// Zero-dependency HTTP server: static UI + JSON API.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.js';
import { analyzeToken } from './analyze.js';
import { cg, SOURCE_LABELS } from './coingecko.js';

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const json = (res, status, obj) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const html = await readFile(join(config.root, 'public', 'index.html'), 'utf8');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    } else if (url.pathname === '/api/check') {
      const mint = url.searchParams.get('mint') || '';
      if (!MINT_RE.test(mint)) return json(res, 400, { error: 'Invalid Solana mint address.' });
      const sell = (url.searchParams.get('sell') || '').split(',').map(Number).filter(n => n > 0);
      const report = await analyzeToken(mint, sell.length ? { sellSizes: sell } : {});
      json(res, 200, report);
    } else if (url.pathname === '/api/search') {
      const q = url.searchParams.get('q') || '';
      if (!q) return json(res, 400, { error: 'Missing q parameter.' });
      const r = await cg.searchPools(q);
      const seen = new Map();
      for (const p of r.json.data || []) {
        const mint = p.relationships?.base_token?.data?.id?.replace(/^solana_/, '');
        if (mint && !seen.has(mint)) seen.set(mint, {
          mint, poolName: p.attributes.name,
          reserveUsd: Number(p.attributes.reserve_in_usd) || null,
          dex: p.relationships?.dex?.data?.id ?? null,
        });
      }
      json(res, 200, { source: r.source, results: [...seen.values()].slice(0, 10) });
    } else if (url.pathname === '/api/health') {
      json(res, 200, { ok: true, plan: config.plan, dataSource: SOURCE_LABELS[config.plan] || SOURCE_LABELS.keyless });
    } else {
      json(res, 404, { error: 'Not found.' });
    }
  } catch (e) {
    json(res, e.status === 429 ? 429 : 502, { error: e.message });
  }
});

server.listen(config.port, () => {
  console.log(`ExitCheck running at http://localhost:${config.port}  (data: ${SOURCE_LABELS[config.plan] || SOURCE_LABELS.keyless})`);
});
