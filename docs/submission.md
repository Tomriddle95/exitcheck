# Superteam × CoinGecko Long Tail — submission draft

**Track:** AI Agents
**Project name:** ExitCheck
**One-liner:** A Solana token exit-liquidity agent that answers "can you actually
get out, and what will it cost?" — simulating your exit from CoinGecko onchain
data, cross-checking authority risk against Solana RPC, and watching your
holdings for the moment the exit starts closing.

## Description (for the Superteam form)

Most token checkers answer "is this a rug?" ExitCheck answers the question that
decides whether you keep your money: can you actually exit this Solana token,
and what will it cost?

Paste a mint or search by name. ExitCheck pulls CoinGecko onchain data (token,
top pools, GT score, holder distribution, honeypot and authority flags, hourly
OHLCV), simulates selling $100 / $1,000 / $10,000 into the top pool with a
constant-product model, and gives a plain-English verdict: easy exit, workable
but size matters, or thin exit. Every figure is shown with the endpoint it came
from and when it was fetched; missing fields say "not returned by API" — nothing
is invented.

It does not take the API's word for the things that can trap funds. Mint and
freeze authority, supply, and decimals are verified directly against Solana
mainnet via JSON-RPC, largest token accounts are checked for concentration, and
any disagreement between CoinGecko and the chain is flagged explicitly (we even
caught live cases where the API's total reserve was lower than its own top
pool's reserve — ExitCheck surfaces that instead of hiding it).

The agent part: watch mode monitors a watchlist autonomously, diffs each check
against the previous snapshot, and alerts (console + webhook) when liquidity
drops more than 20%, top-10 concentration rises more than 5 points, mint/freeze
authority becomes enabled, or price falls more than 30% below its 24h high.

Zero npm dependencies, Node ≥ 18, runs with no API key (public GeckoTerminal
fallback, clearly labelled) or with a CoinGecko demo/pro key. Web UI, CLI memo,
and watch mode share one analysis core.

## How CoinGecko API is used

CoinGecko onchain endpoints (pro/demo/keyless modes, same paths):
`GET /networks/solana/tokens/{mint}?include=top_pools` for price/reserve/pools
(drives the exit simulation), `GET .../tokens/{mint}/info` for GT score, holder
distribution, authority and honeypot flags, `GET .../pools/{pool}/ohlcv/hour`
for drawdown, and `GET /search/pools` for name search. Source is labelled in
every report; "Data by CoinGecko" attribution is in the UI and CLI.

## How Solana is used

Direct Solana mainnet JSON-RPC verification: `getAccountInfo` on the mint
(authorities, supply, decimals, slot) and `getTokenLargestAccounts` for
concentration, with explicit discrepancy warnings when API and chain disagree.
RPC failures (public endpoint rate limits) degrade gracefully and are reported,
never silently skipped.

## Links (fill in before submitting)

- Live demo: TODO (deploy or record; local run is `npm start`)
- GitHub repo: https://github.com/Tomriddle95/exitcheck
- Demo video: https://youtu.be/XPgDHnOLf7I

## Demo video script (≤3 minutes)

**0:00–0:20 — Hook.** Screen: ExitCheck home.
Narration: "Every token checker tells you if a coin is a rug. None of them tell
you the thing that actually matters: can you get out, and what will it cost?
This is ExitCheck."

**0:20–0:55 — Easy exit (WIF or BONK example).** Click the BONK example.
Show verdict card, stats, exit table.
Narration: "Paste a mint, or search by name. ExitCheck pulls CoinGecko onchain
data and simulates selling a hundred, a thousand, ten thousand dollars into the
top pool. BONK: a thousand-dollar exit costs about one percent in impact. Ten
thousand costs almost ten. Size matters, and now you can see it before you buy."

**0:55–1:30 — Thin/risky exit.** Search a small trending token, open it.
Show drawdown flag, concentration, discrepancy warning if present.
Narration: "Now a small token. Price is deep below its 24-hour high, and
ExitCheck flags it. It also cross-checks mint and freeze authority directly
against Solana RPC — and when the API and the chain disagree, it says so.
Every number shows the endpoint it came from. Nothing is invented; missing
data says so."

**1:30–2:10 — Evidence + assumptions.** Scroll to evidence table.
Narration: "This is the evidence table: figure, value, endpoint, timestamp.
And the assumptions are printed, not buried: constant-product approximation,
top pool only, fees excluded. A planning floor, not a fake quote."

**2:10–2:45 — Watch mode (the agent).** Terminal: `node cli.js watch --once`,
show baseline lines; mention alerts.
Narration: "The agent part: watch mode monitors your holdings on an interval
and alerts when liquidity drops twenty percent, concentration creeps up,
authority gets enabled, or drawdown crosses your threshold. Console or webhook.
It watches the exit so you don't have to."

**2:45–3:00 — Close.** Back to home screen.
Narration: "Zero dependencies, runs with no API key, better with a CoinGecko
key. ExitCheck: know your exit before you enter. Data by CoinGecko."

Recording notes: use real live data only; if a number differs from the script,
say the number on screen. Keep total under 3:00. Show the GitHub README setup
briefly if time allows instead of the evidence scroll.
