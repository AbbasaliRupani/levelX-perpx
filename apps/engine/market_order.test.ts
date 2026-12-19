import { describe, test, expect } from "bun:test";
import {
  create_side,
  add_order,
  best_price,
  type Open_order,
} from "./orderbook/orderbook";
import { match_order } from "./matching";
import { market_limit_price } from "./market";

// Step 2c: market orders = IOC limit orders with a slippage cap. Run with: bun test market_order
//
// The module you build (market.ts) must export:
//
//   market_limit_price(
//       book: { bids: Book_side, asks: Book_side },
//       side: "bid" | "ask",
//       slippage_bps: bigint,        // 100n = 1%
//   ): bigint | null
//
// Rules:
//   - buy  ("bid"): cap   = best ask * (10000 + bps) / 10000, rounded DOWN
//   - sell ("ask"): floor = best bid * (10000 - bps) / 10000, rounded UP
//     (both roundings make the limit slightly tighter, never looser)
//   - no liquidity on the opposite side -> null
//   - bps must be between 0n and 5000n (0% to 50%), otherwise throw an Error

function maker(id: string, qty: bigint): Open_order {
  return { order_id: id, user_id: "user_" + id, qty, filled_qty: 0n };
}

function example_book() {
  const book = { bids: create_side(true), asks: create_side(false) };
  add_order(book.asks, 10150n, maker("alice", 2n));
  add_order(book.asks, 10200n, maker("bob", 1n));
  add_order(book.asks, 10200n, maker("carol", 3n));
  add_order(book.asks, 10300n, maker("dave", 5n));
  add_order(book.bids, 10000n, maker("erin", 2n));
  add_order(book.bids, 9900n, maker("finn", 3n));
  return book;
}

describe("market_limit_price", () => {
  test("buy with 0 bps is exactly the best ask", () => {
    expect(market_limit_price(example_book(), "bid", 0n)).toBe(10150n);
  });

  test("sell with 0 bps is exactly the best bid", () => {
    expect(market_limit_price(example_book(), "ask", 0n)).toBe(10000n);
  });

  test("buy 1%: 101.50 -> 102.51 (102.515 rounded down)", () => {
    expect(market_limit_price(example_book(), "bid", 100n)).toBe(10251n);
  });

  test("sell 1%: 100.00 -> 99.00 exactly", () => {
    expect(market_limit_price(example_book(), "ask", 100n)).toBe(9900n);
  });

  test("sell rounding goes UP: 101.50 * 0.99 = 100.485 -> 100.49", () => {
    const book = { bids: create_side(true), asks: create_side(false) };
    add_order(book.bids, 10150n, maker("x", 1n));
    expect(market_limit_price(book, "ask", 100n)).toBe(10049n);
  });

  test("buy into empty asks -> null", () => {
    const book = { bids: create_side(true), asks: create_side(false) };
    expect(market_limit_price(book, "bid", 100n)).toBeNull();
  });

  test("sell into empty bids -> null", () => {
    const book = { bids: create_side(true), asks: create_side(false) };
    expect(market_limit_price(book, "ask", 100n)).toBeNull();
  });

  test("negative slippage throws", () => {
    expect(() => market_limit_price(example_book(), "bid", -1n)).toThrow();
  });

  test("slippage above 50% throws", () => {
    expect(() => market_limit_price(example_book(), "bid", 5001n)).toThrow();
  });
});

describe("market order end to end (cap + IOC)", () => {
  test("market buy 10 with 0.5% slippage stops at the cap and does not rest", () => {
    const book = example_book();
    const cap = market_limit_price(book, "bid", 50n)!; // 101.50 * 1.005 = 102.0075 -> 102.00
    expect(cap).toBe(10200n);

    const result = match_order(book, {
      order_id: "m1",
      user_id: "user_taker",
      side: "bid",
      price: cap,
      qty: 10n,
      time_in_force: "IOC",
    });

    expect(result.filled_qty).toBe(6n); // alice 2 + bob 1 + carol 3, dave at 103.00 is past the cap
    expect(result.remaining_qty).toBe(4n);
    expect(result.rested).toBe(false);
    expect(best_price(book.bids)).toBe(10000n); // only erin's old bid, the market order left nothing
    expect(best_price(book.asks)).toBe(10300n);
  });

  test("market sell 3 with 2% slippage sweeps both bid levels", () => {
    const book = example_book();
    const floor = market_limit_price(book, "ask", 200n)!; // 100.00 * 0.98 = 98.00
    const result = match_order(book, {
      order_id: "m2",
      user_id: "user_taker",
      side: "ask",
      price: floor,
      qty: 3n,
      time_in_force: "IOC",
    });
    expect(result.fills.map((f) => [f.maker_order_id, f.price, f.qty])).toEqual(
      [
        ["erin", 10000n, 2n],
        ["finn", 9900n, 1n],
      ],
    );
    expect(result.rested).toBe(false);
  });
});
