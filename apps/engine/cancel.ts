import { remove_order, type Book_side } from "./orderbook/orderbook";

export type Cancel_result =
  | { ok: true; side: "bid" | "ask"; price: bigint; remaining_qty: bigint }
  | { ok: false; reason: "not_found" | "not_owner" };

export function cancel_order(
  book: { bids: Book_side; asks: Book_side },
  order_id:string,
  user_id:string,
):Cancel_result {
  let side: Book_side;
  let side_name: "bid" | "ask";
  if (book.bids.order_index.has(order_id)) {
    side = book.bids;
    side_name = "bid";
  } else if (book.asks.order_index.has(order_id)) {
    side = book.asks;
    side_name = "ask";
  } else {
    return { ok: false, reason: "not_found" };
  }

  const price = side.order_index.get(order_id)!;
  const level = side.levels.get(price)!;
  const the_order = level.orders.find((o) => o.order_id === order_id)!;

  if (the_order.user_id !== user_id) {
    return { ok: false, reason: "not_owner" };
  }
  const remaining_qty = the_order.qty - the_order.filled_qty;
  remove_order(side, price, order_id);
  return {
    ok: true,
    side: side_name,
    price,
    remaining_qty,
  };
}
