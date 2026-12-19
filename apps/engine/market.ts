import { ceil_div, type Side } from "commons";
import { best_price, type Book_side } from "./orderbook/orderbook";

export function market_limit_price(
  book: { bids: Book_side; asks: Book_side },
  side: Side,
  slippage_bps: bigint,
): bigint | null {
  if (slippage_bps < 0n || slippage_bps > 5000n) {
    throw new Error("slippage must be between 0 and 5000 bps");
  }
  if (side === "bid") {
    const best = best_price(book.asks);
    if (best === null) return null;
    return (best * (10000n + slippage_bps)) / 10000n;
  }
  const best = best_price(book.bids);
  if (best === null) return null;
  return ceil_div(best * (10000n - slippage_bps), 10000n);
}
