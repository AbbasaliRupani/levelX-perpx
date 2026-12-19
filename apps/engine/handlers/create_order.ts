import { ceil_div, type Side } from "commons";
import { balances, order_margin, orderbooks, positions} from "../state";
import { match_order, type Time_in_force } from "../matching";
import { market_limit_price } from "../market";
import { release, take_slice } from "../settlement";

type Order_base = {
  message_type: "create_order";
  order_id: string;
  user_id: string;
  market_id: string;
  side: Side;
  qty: string;
  leverage?: string;
};

export type Create_order_msg =
  | (Order_base & { order_type: "limit"; price: string })
  | (Order_base & { order_type: "market"; slippage_bps: string });

export type Create_order_result =
  | {
      status: "ok";
      order_id: string;
      filled_qty: string;
      remaining_qty: string;
      rested: boolean;
    }
  | {
      status: "error";
      reason:
        | "market_not_found"
        | "invalid_order"
        | "insufficient_balance"
        | "no_liquidity";
    };

export function handle_create_order(
  msg: Create_order_msg,
): Create_order_result {
  const book = orderbooks.get(msg.market_id);
  if (!book) {
    return { status: "error", reason: "market_not_found" };
  }
  let qty: bigint;
  let leverage: bigint;
  try {
    qty = BigInt(msg.qty);
    leverage = msg.leverage === undefined ? 1n : BigInt(msg.leverage);
  } catch {
    return { status: "error", reason: "invalid_order" };
  }
  if (qty <= 0n || leverage < 1n || leverage > 50n) {
    return { status: "error", reason: "invalid_order" };
  }

  let price: bigint;
  let time_in_force: Time_in_force;

  if (msg.order_type === "limit") {
    try {
      price = BigInt(msg.price);
    } catch {
      return { status: "error", reason: "invalid_order" };
    }
    if (price <= 0n) {
      return { status: "error", reason: "invalid_order" };
    }
    time_in_force = "GTC";
  } else {
    let slippage: bigint;
    try {
      slippage = BigInt(msg.slippage_bps);
    } catch {
      return { status: "error", reason: "invalid_order" };
    }
    let cap: bigint | null;
    try {
      cap = market_limit_price(book, msg.side, slippage);
    } catch {
      return { status: "error", reason: "invalid_order" };
    }

    if (cap === null) return { status: "error", reason: "no_liquidity" };
    price = cap;
    time_in_force = "IOC";
  }
  const margin = ceil_div(price * qty, leverage);
  const balance = balances.get(msg.user_id);
  if (!balance || balance.available < margin) {
    return { status: "error", reason: "insufficient_balance" };
  }
  balance.available -= margin;
  balance.locked += margin;
  order_margin.set(msg.order_id,{user_id:msg.user_id,margin,open_qty:qty});

  const result = match_order(book, {
    order_id: msg.order_id,
    user_id: msg.user_id,
    side: msg.side,
    price,
    qty,
    time_in_force,
  });
  for (const id of result.self_trade_cancels){
    release(id);
  }
//  for (const fill of result.fills){
//   const maker_key = fill.maker_user_id + ":" + msg.market_id;
//   const taker_key = fill.taker_user_id + ":" + msg.market_id;

//   const maker_slice = take_slice(fill.maker_order_id,fill.qty);
//   const taker_slice = take_slice(fill.taker_order_id,fill.qty);

//   position_margin.set(maker_key,(position_margin.get(maker_key)?? 0n) + maker_slice);
//   position_margin.set(taker_key,(position_margin.get(taker_key)?? 0n) + taker_slice);
//  }

const maker_side: Side = msg.side === "bid" ? "ask" : "bid";

for (const fill of result.fills) {
    settle_fill(fill.maker_user_id, msg.market_id, maker_side, fill.price, fill.qty,
                take_slice(fill.maker_order_id, fill.qty));
    settle_fill(fill.taker_user_id, msg.market_id, msg.side, fill.price, fill.qty,
                take_slice(fill.taker_order_id, fill.qty));
}
 if(result.remaining_qty > 0n && !result.rested){
  release(msg.order_id)
 }
  return {
    status: "ok",
    order_id: msg.order_id,
    filled_qty: result.filled_qty.toString(),
    remaining_qty: result.remaining_qty.toString(),
    rested: result.rested,
  };
  
}
