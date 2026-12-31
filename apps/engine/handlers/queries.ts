import { balances, orderbooks } from "../state";

export function handle_get_balance(msg: { user_id: string }) {
  const balance = balances.get(msg.user_id);
  return {
    status: "ok" as const,
    available: (balance?.available ?? 0n).toString(),
    locked: (balance?.locked ?? 0n).toString(),
  };
}

export function handle_get_depth(msg: { market_id: string; limit?: string }) {
    const book = orderbooks.get(msg.market_id);
    if (!book) {
        return { status: "error" as const, reason: "market_not_found" };
    }