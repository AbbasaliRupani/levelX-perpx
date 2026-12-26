import { ceil_div, type Side } from "commons";
import { balances, order_margin, positions } from "./state";
import { apply_fill } from "./position";

export function take_slice(
  order_id: string,
  fill_qty: bigint,
): { slice: bigint; leverage: bigint } {
  const rec = order_margin.get(order_id);
  if (!rec) {
    throw new Error(`no margin record for order ${order_id}`);
  }
  let leverage = rec.leverage;

  let slice: bigint;
  if (fill_qty === rec.open_qty) {
    slice = rec.margin;
  } else {
    slice = (rec.margin * fill_qty) / rec.open_qty;
  }

  rec.margin -= slice;
  rec.open_qty -= fill_qty;

  if (rec.open_qty === 0n) {
    order_margin.delete(order_id);
  }
  return { slice, leverage };
}

export function release(order_id: string): bigint {
  const rec = order_margin.get(order_id);
  if (!rec) {
    return 0n;
  }
  const balance = balances.get(rec.user_id);
  if (!balance) {
    throw new Error(`no balance for user ${rec.user_id}`);
  }

  balance.locked -= rec.margin;
  balance.available += rec.margin;
  order_margin.delete(order_id);
  return rec.margin;
}

export function settle_fill(
  user_id: string,
  market_id: string,
  side: Side,
  price: bigint,
  qty: bigint,
  slice: bigint,
  leverage: bigint,
): void {
  const balance = balances.get(user_id)!;

  const needed = ceil_div(price * qty, leverage);
  if (slice > needed) {
    const refund = slice - needed;
    balance.locked -= refund;
    balance.available += refund;
    slice = needed;
  }

  const key = user_id + ":" + market_id;
  const effect = apply_fill(
    positions.get(key) ?? null,
    side,
    price,
    qty,
    slice,
  );

  if (effect.pos === null) positions.delete(key);
  else positions.set(key, effect.pos);

  balance.locked -= effect.released;
  balance.available += effect.released + effect.realized_pnl;
}
