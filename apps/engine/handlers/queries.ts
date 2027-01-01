import type { Book_side } from "../orderbook/orderbook";
import { balances, orderbooks } from "../state";

export function handle_get_balance(msg: { user_id: string }) {
  const balance = balances.get(msg.user_id);
  return {
    status: "ok" as const,
    available: (balance?.available ?? 0n).toString(),
    locked: (balance?.locked ?? 0n).toString(),
  };
}

function levels(side: Book_side, limit: number): [string, string][] {
  return side.prices
    .slice(0, limit)
    .map((price) => [
      price.toString(),
      side.levels.get(price)!.available_qty.toString(),
    ]);
}

export function handle_get_depth(msg: { market_id: string; limit?: string }) {
  const book = orderbooks.get(msg.market_id);
  if (!book) {
    return { status: "error" as const, reason: "market_not_found" };
  }

  let limit = 20n;
  if (msg.limit !== undefined) {
    try {
      limit = BigInt(msg.limit);
    } catch {
      return { status: "error" as const, reason: "invalid_limit" };
    }
  }
  if (limit < 1n || limit > 100n) {
    return { status: "error" as const, reason: "invalid_limit" };
  }

  return {
    status: "ok" as const,
    bids: levels(book.bids, Number(limit)),
    asks: levels(book.asks, Number(limit)),
  };
}
