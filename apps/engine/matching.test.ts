import { describe, test, expect } from "bun:test";
import {
  create_side,
  add_order,
  best_price,
  type Open_order,
} from "./orderbook/orderbook";
import { match_order, type Incoming_order } from "./matching";

// Step 2b: matching. Pure logic, no Redis. Run with: bun test matching
//
// The module you build (matching.ts) must export:
//
//   type Fill = {
//       maker_order_id: string, maker_user_id: string,
//       taker_order_id: string, taker_user_id: string,
//       price: bigint, qty: bigint,
//   }
//
//   type Incoming_order = {
//       order_id: string, user_id: string,
//       side: "bid" | "ask",
//       price: bigint, qty: bigint,
//       time_in_force: "GTC" | "IOC",
//   }
//
//   type Match_result = {
//       fills: Fill[],
//       filled_qty: bigint,      // how much of the incoming order got filled
//       remaining_qty: bigint,   // qty - filled_qty
//       rested: boolean,         // true if the leftover was added to the book
//   }
//
//   match_order(book: { bids: Book_side, asks: Book_side }, order: Incoming_order): Match_result
//
// Rules:
//   - a bid matches against asks, lowest price first; stops when best ask > bid price
//   - an ask matches against bids, highest price first; stops when best bid < ask price
//   - inside one price level: FIFO (oldest order fills first)
//   - every fill happens at the MAKER's (resting order's) price
//   - makers get filled_qty increased; level.available_qty decreases
//   - fully filled makers are removed; empty levels are removed
//   - leftover: GTC -> rests on its own side, IOC -> dropped

function maker(id: string, qty: bigint): Open_order {
  return { order_id: id, user_id: "user_" + id, qty, filled_qty: 0n };
}

function taker(
  side: "bid" | "ask",
  price: bigint,
  qty: bigint,
  time_in_force: "GTC" | "IOC" = "GTC",
): Incoming_order {
  return {
    order_id: "taker",
    user_id: "user_taker",
    side,
    price,
    qty,
    time_in_force,
  };
}

// The book from our example:
//   asks: 101.50 [Alice 2] | 102.00 [Bob 1, Carol 3] | 103.00 [Dave 5]
function example_book() {
  const book = { bids: create_side(true), asks: create_side(false) };
  add_order(book.asks, 10150n, maker("alice", 2n));
  add_order(book.asks, 10200n, maker("bob", 1n));
  add_order(book.asks, 10200n, maker("carol", 3n));
  add_order(book.asks, 10300n, maker("dave", 5n));
  return book;
}

describe("buy 5 @ 102.25 (the walk-through example)", () => {
  test("fills Alice, Bob, then part of Carol at the makers' prices", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10225n, 5n));
    const summary = result.fills.map((f) => [f.maker_order_id, f.price, f.qty]);
    expect(summary).toEqual([
      ["alice", 10150n, 2n],
      ["bob", 10200n, 1n],
      ["carol", 10200n, 2n],
    ]);
  });

  test("taker is fully filled and does not rest", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10225n, 5n));
    expect(result.filled_qty).toBe(5n);
    expect(result.remaining_qty).toBe(0n);
    expect(result.rested).toBe(false);
    expect(best_price(book.bids)).toBeNull();
  });

  test("fills record both sides of the trade", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10225n, 5n));
    const first = result.fills[0]!;
    expect(first.maker_user_id).toBe("user_alice");
    expect(first.taker_order_id).toBe("taker");
    expect(first.taker_user_id).toBe("user_taker");
  });

  test("book after: 101.50 gone, Carol has 1 left at the front of 102.00", () => {
    const book = example_book();
    match_order(book, taker("bid", 10225n, 5n));
    expect(book.asks.prices).toEqual([10200n, 10300n]);
    const level = book.asks.levels.get(10200n)!;
    expect(level.orders.map((o) => o.order_id)).toEqual(["carol"]);
    expect(level.orders[0]!.filled_qty).toBe(2n);
    expect(level.available_qty).toBe(1n);
  });
});

describe("buy 10 @ 102.25 (more than the book can give at that price)", () => {
  test("GTC: fills 6, leftover 4 rests as a bid at 102.25", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10225n, 10n, "GTC"));
    expect(result.filled_qty).toBe(6n);
    expect(result.remaining_qty).toBe(4n);
    expect(result.rested).toBe(true);
    expect(best_price(book.bids)).toBe(10225n);
    expect(book.bids.levels.get(10225n)!.available_qty).toBe(4n);
  });

  test("GTC: stops before Dave because 103.00 > 102.25", () => {
    const book = example_book();
    match_order(book, taker("bid", 10225n, 10n, "GTC"));
    expect(best_price(book.asks)).toBe(10300n);
    expect(book.asks.levels.get(10300n)!.available_qty).toBe(5n);
  });

  test("IOC: fills 6, leftover 4 is dropped, nothing rests", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10225n, 10n, "IOC"));
    expect(result.filled_qty).toBe(6n);
    expect(result.remaining_qty).toBe(4n);
    expect(result.rested).toBe(false);
    expect(best_price(book.bids)).toBeNull();
  });
});

describe("no match", () => {
  test("bid below the best ask just rests (GTC)", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10000n, 1n));
    expect(result.fills).toEqual([]);
    expect(result.rested).toBe(true);
    expect(best_price(book.bids)).toBe(10000n);
    expect(book.asks.prices).toEqual([10150n, 10200n, 10300n]);
  });

  test("IOC into an empty book: no fills, nothing rests", () => {
    const book = { bids: create_side(true), asks: create_side(false) };
    const result = match_order(book, taker("bid", 10000n, 1n, "IOC"));
    expect(result.fills).toEqual([]);
    expect(result.filled_qty).toBe(0n);
    expect(result.rested).toBe(false);
    expect(best_price(book.bids)).toBeNull();
  });
});

describe("exact and full sweeps", () => {
  test("exact fill of one level removes that level", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 10150n, 2n));
    expect(result.filled_qty).toBe(2n);
    expect(book.asks.levels.has(10150n)).toBe(false);
    expect(best_price(book.asks)).toBe(10200n);
  });

  test("big buy at a high price sweeps the whole ask side", () => {
    const book = example_book();
    const result = match_order(book, taker("bid", 20000n, 11n));
    expect(result.filled_qty).toBe(11n);
    expect(result.fills.length).toBe(4);
    expect(book.asks.prices).toEqual([]);
    expect(book.asks.levels.size).toBe(0);
  });
});

describe("sell side (mirror image)", () => {
  // bids: 100.00 [Erin 2] | 99.00 [Finn 3]
  function bid_book() {
    const book = { bids: create_side(true), asks: create_side(false) };
    add_order(book.bids, 10000n, maker("erin", 2n));
    add_order(book.bids, 9900n, maker("finn", 3n));
    return book;
  }

  test("sell matches the HIGHEST bid first, at the bid's price", () => {
    const book = bid_book();
    const result = match_order(book, taker("ask", 9900n, 4n));
    const summary = result.fills.map((f) => [f.maker_order_id, f.price, f.qty]);
    expect(summary).toEqual([
      ["erin", 10000n, 2n],
      ["finn", 9900n, 2n],
    ]);
  });

  test("sell stops when the best bid is below its price, then rests as an ask", () => {
    const book = bid_book();
    const result = match_order(book, taker("ask", 9950n, 5n));
    expect(result.filled_qty).toBe(2n); // only Erin at 100.00; 99.00 < 99.50
    expect(result.rested).toBe(true);
    expect(best_price(book.asks)).toBe(9950n);
    expect(best_price(book.bids)).toBe(9900n);
  });
});

describe("partially filled maker keeps its place", () => {
  test("Carol, partly filled, still fills before a newer order at the same price", () => {
    const book = example_book();
    match_order(book, taker("bid", 10225n, 5n)); // Carol now has 1 left
    add_order(book.asks, 10200n, maker("gina", 4n)); // Gina joins behind Carol
    const result = match_order(book, taker("bid", 10200n, 2n));
    const summary = result.fills.map((f) => [f.maker_order_id, f.qty]);
    expect(summary).toEqual([
      ["carol", 1n],
      ["gina", 1n],
    ]);
  });
});
