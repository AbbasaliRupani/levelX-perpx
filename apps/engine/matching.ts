import {
  add_order,
  remove_order,
  best_price,
  type Book_side,
} from "./orderbook/orderbook";

export type Fill = {
  maker_order_id: string;
  maker_user_id: string;
  taker_order_id: string;
  taker_user_id: string;
  price: bigint;
  qty: bigint;
};

export type Time_in_force = "GTC" | "IOC";

export type Incoming_order = {
  order_id: string;
  user_id: string;
  side: "bid" | "ask";
  price: bigint;
  qty: bigint;
  time_in_force: Time_in_force;
};

export type Match_result = {
  fills: Fill[];
  filled_qty: bigint;
  remaining_qty: bigint;
  rested: boolean;
  self_trade_cancels: string[];
};

export function match_order(
  book: { bids: Book_side; asks: Book_side },
  order: Incoming_order,
): Match_result {
  const opposite = order.side === "bid" ? book.asks : book.bids;

  const own_side = order.side === "bid" ? book.bids : book.asks;

  const fills: Fill[] = [];
  const self_trade_cancels: string[] = [];

  let remaining = order.qty;

  while (remaining > 0n) {
    const best = best_price(opposite);
    if (best === null) break;
    if (order.side === "bid" && best > order.price) break;
    if (order.side === "ask" && best < order.price) break;
    const level = opposite.levels.get(best)!;

    while (remaining > 0n && level.orders.length > 0) {
      const maker = level.orders[0]!;
      if (maker.user_id === order.user_id) {
        remove_order(opposite, best, maker.order_id);
        self_trade_cancels.push(maker.order_id);
        continue;
      }
      const maker_left = maker.qty - maker.filled_qty;
      const fill_qty = remaining < maker_left ? remaining : maker_left;

      fills.push({
        maker_order_id: maker.order_id,
        maker_user_id: maker.user_id,
        taker_order_id: order.order_id,
        taker_user_id: order.user_id,
        price: best,
        qty: fill_qty,
      });

      remaining -= fill_qty;
      maker.filled_qty += fill_qty;
      level.available_qty -= fill_qty;

      if (maker.filled_qty === maker.qty) {
        remove_order(opposite, best, maker.order_id);
      }
    }
  }
  const filled = order.qty - remaining;
  let rested = false;

  if (remaining > 0n && order.time_in_force === "GTC") {
    add_order(own_side, order.price, {
      order_id: order.order_id,
      user_id: order.user_id,
      qty: order.qty,
      filled_qty: filled,
    });
    rested = true;
  }

  return {
    fills,
    filled_qty: filled,
    remaining_qty: remaining,
    rested,
    self_trade_cancels,
  };
}
