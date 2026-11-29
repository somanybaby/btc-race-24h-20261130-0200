# cbBTC 1-minute swing bot — make.fun btc-race-24h-20261130-0200

[![make.fun](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/somanybaby/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/somanybaby/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

Entry for the make.fun bounty "Race a BTC trading bot live for 24 hours"
($100 over 50 places). One program, `main.ts`, trades Coinbase Wrapped BTC
(cbBTC) on 1-minute bars with $1,000 of paper money, Node 22, standard library
only, no network, no wall clock, fully deterministic.

## How it works

Long-only. The core is a 60-bar return state machine: go long when the
60-minute return exceeds +80 bps, go flat when it falls below −80 bps, hold
otherwise. The state machine only flips on a real trend, so it trades rarely
(18 orders on the 24 h dev window) and never churns in chop. On top sits a
small momentum overlay that shifts the target by up to $100 when the 5-bar
return is strong (|return| > 20 bps), so the bot still trades a little in
flat stretches — that matters because the race requires at least 1 trade.
Execution is gradual ($150 per bar at most): a $100 slice pays ~1.6 bps of
pool impact, a $1,000 block pays ~15.8 bps. That is the whole strategy — no
grid, no mean reversion, no stop-loss.

## Why this, and what was tried

Measured on the frozen 24 h dev window (1,440 1-minute bars, $59,191 →
$59,291, +0.17% — nearly flat, but with a 4.6% intraday range):

- This bot: **+$19.72, 18 trades, max drawdown 0.88%**. Clears the dev gate.
- House baselines on the same window: buy-and-hold −$2.77, hold-cash $0.00,
  momentum −$3.26, ema-cross −$86.30, rsi-bollinger −$48.08, adx-momentum
  −$22.29. Every house bot fails the dev gate on this window.
- The 4-hour race's bot (buy-and-hold + momentum overlay) scores −$8.92 on
  this window — its overlay churns 64 trades in chop. It does not carry over.
- Thresholds were swept, not picked blind: 60-bar thresholds of 60, 70, 80,
  90 and 110 bps are all positive on this window; 80 bps is best
  (+$23.37 without the overlay). The overlay costs ~$3.65 of P&L but buys
  trades in flat stretches (4 trades in the flat first half, where the plain
  bot makes 0). The same configuration was cross-validated on the 4-hour
  race's different dev window: **+$12.38, 14 trades** — it is not fitted to
  one window.
- EMA trend cores, trailing stops, z-score mean reversion and SMA grids were
  all swept. Grids churn 170+ trades and lose $8–$9; z-score mean reversion
  loses $51.85; EMA cores lose $3–$8. On a flat window with ~7 bps 1-minute
  noise, every round trip costs ~15 bps, so anything that trades often loses
  money to costs.
- At doubled fees the bot still makes +$22.14 on the dev window (plain core),
  so the margin is not fee-thin.

## Files

- `main.ts` — the bot (Node 22, stdlib only; entrypoint for the harness).
- `vendor/makefun-bars.ts` — the kit's bars SDK (verbatim from the kit).
- `LICENSE` — MIT.

## Verification (local replay, same fill math as the kit's contracts)

- Dev window (1,440 bars): P&L **+$19.72**, 18 trades, max drawdown 0.88%.
- Held-out halves (each run cold-started at that half): first half (flat)
  −$1.71/4 trades; second half (dip + rally) +$21.45/14 trades. The money
  comes from riding the rally, not from chop.
- Per 240-bar block (cold starts): +$0.00/0t, +$0.10/1t, −$0.40/2t,
  +$7.10/8t, +$0.50/2t, −$5.70/18t.
- Cross-window (the 4-hour race's dev window, different data): **+$12.38**,
  14 trades, max drawdown 0.76%.
- Determinism: two full runs produce byte-identical action logs.
- No network, no wall clock, no randomness; every order is ≥ $100
  (min notional) and ≤ $150 per bar.
