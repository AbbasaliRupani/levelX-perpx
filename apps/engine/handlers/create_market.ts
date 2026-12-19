import type { fromEngine } from "commons";
import { orderbooks } from "../state";
import { create_side } from "../orderbook/orderbook";

export function handle_create_market(message: {
  market_id: string;
}): fromEngine {
  if (orderbooks.has(message.market_id)) {
    return {
      status: "error",
      reason: "market_already_exist",
    };
  }
  orderbooks.set(message.market_id, {
    market_id: message.market_id,
    bids: create_side(true),
    asks: create_side(false),
    last_traded_price: null,
    mark_price: null,
  });
  return { status: "ok" };
}
