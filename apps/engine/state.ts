import type { Book_side } from "./orderbook/orderbook";
import type { Position } from "./position";

export type Orderbook = {
  market_id: string;
  bids: Book_side;
  asks: Book_side;
  last_traded_price: bigint | null;
  mark_price: bigint | null;
};
export type Order_margin = {
  user_id: string;
  margin: bigint;
  open_qty: bigint;
  leverage: bigint;
};
export type Balance = { available: bigint; locked: bigint };
export const seen_order_ids = new Set<string>(); // every order_id ever accepted
export const orderbooks = new Map<string, Orderbook>(); // key: market_id
export const balances = new Map<string, Balance>(); // key: user_id
export const order_margin = new Map<string, Order_margin>(); // new: order_id -> margin it locked
export const positions = new Map<string, Position>();
