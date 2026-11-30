// cbBTC 24-hour race bot (make.fun btc-race-24h-20261130-0200).
//
// Long-only 60-minute return state machine with a small 5-bar momentum
// overlay. The core rides real trends and never churns in chop; the overlay
// keeps the bot trading a little in flat stretches, because the race needs
// at least one trade. Fully deterministic: no clock, no environment, no
// randomness. Standard library only, via the kit's bars shim.
//
// Core:    60-bar log return above +80 bps -> long (target $1,000);
//          60-bar log return below -80 bps -> flat (target $0);
//          otherwise hold the current core state.
// Overlay: 5-bar log return with |return| above 30 bps shifts the target
//          by +/-$100. The bias is recomputed from scratch every bar, so
//          it falls back to $0 the same bar the 5-bar signal fades instead
//          of latching onto a stale value.
// Sizing:  move toward the target in $150 slices; never place an order
//          under the $100 minimum notional. Orders fill at the next bar's
//          open, so the target is always chased, never front-run.

import { runBars } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Thresholds in basis points; money in USDC raw units (quote scale 6).
const RET_T = 80;
const MOM_T = 30;
const MOM_H = 5;
const MOM_CAP = 100_000_000n;
const STEP_USDC = 150_000_000n;
const MIN_NOTIONAL = 100_000_000n;
const TARGET_USDC = 1_000_000_000n;
const MAX_SLIPPAGE_BPS = 100;

// Scales from the hello message: price 5, qty 8, quote 6.
const QTY_SCALE = 8n;
const PRICE_SCALE = 5n;
const QUOTE_SCALE = 6n;

// Close history, oldest first, one entry per batch.
const closes: bigint[] = [];
// Core state: true while the 60-bar signal says long.
let isLong = false;

/** Log return between two closes, in basis points. */
function retBps(now: bigint, ago: bigint): number {
  return Math.log(Number(now) / Number(ago)) * 10000;
}

/**
 * Quantity of the symbol worth `amount` quote units at `price` (a close),
 * rounded up just enough that its value at `price` is at least `amount`.
 * A truncated quantity could price a hair under the minimum notional and
 * get rejected, so bump by the smallest unit while it is short.
 */
function qtyFor(amount: bigint, price: bigint): bigint {
  let qty = (amount * 10n ** (QTY_SCALE + PRICE_SCALE)) / (price * 10n ** QUOTE_SCALE);
  while ((qty * price * 10n ** QUOTE_SCALE) / 10n ** (QTY_SCALE + PRICE_SCALE) < amount) {
    qty += 1n;
  }
  return qty;
}

await runBars({
  onBatch(state) {
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);
    if (closes.length < 61) return [];

    // Core state machine on the 60-bar return.
    const r60 = retBps(close, closes[closes.length - 61]);
    if (r60 > RET_T) isLong = true;
    else if (r60 < -RET_T) isLong = false;

    // Overlay, recomputed fresh every bar: no memory, so it decays to zero
    // the same bar the 5-bar signal fades.
    const r5 = retBps(close, closes[closes.length - 1 - MOM_H]);
    let bias = 0n;
    if (r5 > MOM_T) bias = MOM_CAP;
    else if (r5 < -MOM_T) bias = -MOM_CAP;

    // Target value, clamped into [0, equity] so no order can trip the caps.
    let target = (isLong ? TARGET_USDC : 0n) + bias;
    if (target < 0n) target = 0n;
    if (target > state.equity) target = state.equity;

    const held = state.positions.get(SYMBOL);
    const current = held === undefined ? 0n : state.value(SYMBOL, held.qty);
    const delta = target - current;

    if (delta >= MIN_NOTIONAL) {
      // Buy toward the target in $150 slices.
      const orders = [];
      let rest = delta;
      while (rest >= MIN_NOTIONAL) {
        const size = rest > STEP_USDC ? STEP_USDC : rest;
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
        rest -= size;
      }
      return orders;
    }

    if (delta <= -MIN_NOTIONAL && held !== undefined) {
      // Sell toward the target in a single order.
      const worth = -delta >= current ? current : -delta;
      const qty = worth >= current ? held.qty : qtyFor(worth, close);
      if (qty > 0n) {
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }

    return [];
  },
});
