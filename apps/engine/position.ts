import type { Side } from "commons";

export type Position = { qty: bigint; cost: bigint; margin: bigint };

export type Fill_effect = {
  pos: Position | null;
  released: bigint;
  realized_pnl: bigint;
};

function abs(x: bigint): bigint {
  return x < 0n ? -x : x;
}

export function unrealized_pnl(pos: Position, mark: bigint): bigint {
  return mark * pos.qty - pos.cost;
}

export function apply_fill(
  pos: Position | null,
  side: Side,
  price: bigint,
  qty: bigint,
  slice: bigint,
): Fill_effect {
  const delta = side === "bid" ? qty : -qty;
  const current = pos ?? { qty: 0n, cost: 0n, margin: 0n };

  //adding to the same direction
  if (current.qty === 0n || current.qty > 0n === delta > 0n) {
    return {
      pos: {
        qty: current.qty + delta,
        cost: current.cost + price * delta,
        margin: current.margin + slice,
      },
      released: 0n,
      realized_pnl: 0n,
    };
  }

  //opp direction , close part or all of the position
  const abs_qty = abs(current.qty);
  const abs_delta = abs(delta);
  const close = abs_qty < abs_delta ? abs_qty : abs_delta;
  const closing_all = close === abs_qty;

  const cost_part = closing_all
    ? current.cost
    : (current.cost * close) / abs_qty;
  const margin_part = closing_all
    ? current.margin
    : (current.margin * close) / abs_qty;
  const closed_signed = current.qty > 0n ? close : -close;
  const realized = price * closed_signed - cost_part;

  const slice_close = close === abs_delta ? slice : (slice * close) / abs_delta; //slice is the margin which comes with the user's order.
  const slice_open = slice - slice_close;

  const new_qty = current.qty + delta;
  let new_pos: Position | null;

  if (new_qty === 0n) {
    new_pos = null;
  } else if (closing_all) {
    new_pos = { qty: new_qty, cost: price * new_qty, margin: slice_open };
  } else {
    new_pos = {
      qty: new_qty,
      cost: current.cost - cost_part,
      margin: current.margin - margin_part,
    };
  }
  return {
    pos: new_pos,
    released: margin_part + slice_close,
    realized_pnl: realized,
  };
}
