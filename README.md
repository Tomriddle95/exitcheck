# ExitCheck — Can you actually get out?

**A Solana token exit-liquidity agent.** Most token checkers answer "is this a rug?"
ExitCheck answers the question that decides whether you keep your money:
*before you buy, or while you hold — can you actually exit this token, and what will it cost?*

Paste a mint (or search by name). ExitCheck pulls CoinGecko onchain data, simulates
selling $100 / $1,000 / $10,000 (or your size) into the top pool, cross-checks the
token's mint/freeze authority directly against Solana RPC, flags any disagreement
between the API and the chain, and shows every figure with the endpoint it came from.
A watch mode then monitors your holdings autonomously and alerts when the exit
starts closing: liquidity collapse, holder concentration creep, authority changes,
or deep drawdown.

Built for the Superteam × CoinGecko **Long Tail** hackathon, AI Agents track.

## Quick start (judges: 60 seconds, no API key needed)

Requires Node.js ≥ 18. **Zero npm dependencies** — nothing to install.

```bash
git clone <this-repo>
cd long-tail-exitcheck
npm start            # web UI at http://localhost:4173
                     # deep link a token: http://localhost:4173/?mint=<mint>
```

With no key configured, ExitCheck uses the public GeckoTerminal API (CoinGecko
data, low rate limit) and labels it as such in every report, so it runs out of
the box. To use your CoinGecko key:

```bash
cp .env.example .env
# set COINGECKO_PLAN=demo (or pro) and COINGECKO_API_KEY=...
npm start
```

CLI:

```bash
node cli.js DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263   # BONK exit memo
node cli.js <mint> --sell 500,2500,50000                    # custom sell sizes
node cli.js search wif                                      # find mints by name
cp watchlist.example.json watchlist.json                    # add your mints
node cli.js watch                                           # autonomous monitoring
node cli.js watch --once                                    # single pass (cron-friendly)
```

## What it does

1. **Exit simulator** — constant-product approximation against the top pool:
   amount received, price impact %, share of quote reserve drained, for several
   sell sizes. Assumptions are printed with every result (balanced pool,
   concentrated-liquidity tick structure and fees excluded, router splitting
   can beat the estimate). It is a planning floor, not a quote.
2. **Verdict in plain English** — easy / workable / thin exit, plus flags for
   honeypot, enabled mint/freeze authority, top-10 concentration, low GT score,
   and drawdown from the 24h high.
3. **Independent Solana cross-check** — `getAccountInfo` on the mint and
   `getTokenLargestAccounts` via Solana JSON-RPC. If CoinGecko's info and the
   chain disagree on mint/freeze authority or decimals, the report says so and
   tells you to trust the chain. It also flags internal API inconsistencies
   (e.g. total reserve lower than the top pool's reserve, which we observed
   live on real tokens).
4. **Evidence table** — every number with its source endpoint and fetch
   timestamp. Missing fields render as "not returned by API". Nothing is invented.
5. **Watch mode (the agent)** — re-checks a watchlist on an interval, diffs
   against the previous snapshot in a local JSON file, and alerts (console +
   optional webhook) when total liquidity drops >20%, top-10 concentration
   rises >5pp, mint/freeze authority becomes enabled, or price sits >30% below
   its 24h high. Thresholds are configurable in `.env`.

## How CoinGecko API is used

All market/security data comes from the CoinGecko **onchain** API
(GeckoTerminal data), in one of three modes selected by `COINGECKO_PLAN`:

| Mode | Base URL | Auth |
|---|---|---|
| `pro` | `https://pro-api.coingecko.com/api/v3/onchain` | `x-cg-pro-api-key` header |
| `demo` | `https://api.coingecko.com/api/v3/onchain` | `x-cg-demo-api-key` header |
| `keyless` | `https://api.geckoterminal.com/api/v2` | none (public, low rate limit) |

Endpoints used (paths are identical across modes):

- `GET /networks/solana/tokens/{mint}?include=top_pools` — price, market cap,
  total reserve, 24h volume, and top pools with per-pool reserve/volume/txns.
  The top pool's reserve drives the exit simulation.
- `GET /networks/solana/tokens/{mint}/info` — GT score and breakdown, holder
  count and distribution (top-10 %), mint/freeze authority flags, honeypot
  flag, developer holding %.
- `GET /networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&limit=24` —
  hourly candles for drawdown-from-24h-high.
- `GET /search/pools?query={q}&network=solana` — name/symbol search to mint.

Every report labels which source served the data. HTTP 429 is handled with a
clear message (and, for RPC, one polite retry). API keys are read from `.env`,
which is gitignored; keys are never committed or sent anywhere except CoinGecko.
Attribution "Data by CoinGecko" is shown in the UI, CLI memo, and this README.

## How Solana is used

ExitCheck does not take the API's word for the things that can trap your funds.
It verifies them against Solana mainnet via JSON-RPC
(`https://api.mainnet-beta.solana.com` by default, override with `SOLANA_RPC_URL`):

- `getAccountInfo` (jsonParsed) on the mint account — real mint authority,
  freeze authority, supply, decimals, owner program, and slot. Null authority
  means revoked; anything else is shown as the actual authority address.
- `getTokenLargestAccounts` — concentration cross-check (top-10 token accounts
  as % of supply; includes pool vaults/CEX wallets, so it is labelled an
  upper bound, not holder distribution).

Disagreements between CoinGecko info and on-chain state are surfaced as
explicit discrepancy warnings. The public RPC rate-limits bursts (especially
`getTokenLargestAccounts`); failures degrade gracefully — the report still
renders and states exactly which check was unavailable and why.

## Configuration

See `.env.example`. Everything is optional. Key settings: `COINGECKO_PLAN`,
`COINGECKO_API_KEY`, `SOLANA_RPC_URL`, `PORT`, `WATCH_INTERVAL_SECONDS`,
alert thresholds, and `ALERT_WEBHOOK_URL` (receives `POST {text, source}` JSON,
compatible with Slack/Discord-style webhooks that accept a `text` field —
Discord needs a `content` field, so use a relay if targeting Discord directly).

## Project structure

```
cli.js                  CLI entry (memo / search / watch)
src/config.js           .env loading + config (no dotenv dependency)
src/coingecko.js        CoinGecko onchain client (pro/demo/keyless)
src/solana.js           Solana RPC cross-checks
src/analyze.js          exit simulation, verdict, discrepancies, evidence
src/report.js           plain-text memo rendering
src/watch.js            watchlist monitoring + alert diffing
src/server.js           zero-dependency HTTP server + JSON API
public/index.html       single-page UI (vanilla JS/CSS, no CDN)
docs/submission.md      hackathon submission text + demo video script
watchlist.example.json  example watchlist
```

JSON API: `GET /api/check?mint=<mint>&sell=100,1000,10000`,
`GET /api/search?q=<query>`, `GET /api/health`.

## Screenshots

Real captures from a live run on 10 Dec 2026 (keyless mode, live BONK data;
the BONK capture includes the exit simulator, pools and the full evidence table):

![ExitCheck home](docs/screenshot-home.png)

![ExitCheck BONK verdict, exit simulator and evidence](docs/screenshot-bonk.png)

## Limitations (honest list)

- Exit math is a constant-product approximation on the **top pool only**.
  Concentrated-liquidity pools (Raydium CLMM, Meteora DLMM, Orca Whirlpools)
  can give materially different fills; fees are excluded.
- `total_reserve_in_usd` from the API is sometimes lower than the top pool's
  own reserve (observed live). ExitCheck flags this instead of hiding it.
- Honeypot flag is often `"unknown"`; it is reported as-is.
- Public Solana RPC throttles `getTokenLargestAccounts`; use your own RPC
  endpoint for reliable concentration cross-checks.
- Keyless mode shares GeckoTerminal's public rate limit; a CoinGecko key
  (demo or pro) is recommended for watch mode with many mints.

## Disclaimer

Data by CoinGecko. ExitCheck is an information tool, not financial advice.
Simulated exits are estimates; verify with a real quote before trading.

## License

MIT
