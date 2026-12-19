import { describe, test, expect } from "bun:test";
import {
  create_side,
  add_order,
  best_price,
  type Open_order,
} from "./orderbook/orderbook";
import { match_order, type Incoming_order } from "./matching";

// Step 2b+: self-trade prevention. Run with: bun test self_trade
//
// New field on Match_result:
//   self_trade_cancels: string[]   // order ids of the user's OWN resting orders that were cancelled
//
// Rule: if the maker at the front of the queue belongs to the same user as the taker,
//       remove that maker from the book (no fill), record its order_id, keep matching.

function maker(id: string, user_id: string, qty: bigint): Open_order {
  return { order_id: id, user_id, qty, filled_qty: 0n };
}

function taker(
  user_id: string,
  side: "bid" | "ask",
  price: bigint,
  qty: bigint,
  time_in_force: "GTC" | "IOC" = "GTC",
): Incoming_order {
  return { order_id: "taker", user_id, side, price, qty, time_in_force };
}

function empty_book() {
  return { bids: create_side(true), asks: create_side(false) };
}

describe("no self trade", () => {
  test("self_trade_cancels is empty when users are different", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    const result = match_order(book, taker("bob", "bid", 10150n, 2n));
    expect(result.self_trade_cancels).toEqual([]);
    expect(result.filled_qty).toBe(2n);
  });
});

describe("self trade prevention", () => {
  test("own resting order is cancelled, not filled", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    const result = match_order(book, taker("alice", "bid", 10150n, 2n));
    expect(result.fills).toEqual([]);
    expect(result.self_trade_cancels).toEqual(["a1"]);
    expect(book.asks.prices).toEqual([]);
    expect(book.asks.levels.size).toBe(0);
  });

  test("after cancelling own order, GTC leftover rests normally", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    const result = match_order(book, taker("alice", "bid", 10150n, 2n, "GTC"));
    expect(result.rested).toBe(true);
    expect(best_price(book.bids)).toBe(10150n);
  });

  test("keeps matching other users behind the cancelled order (same price)", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    add_order(book.asks, 10150n, maker("b1", "bob", 3n));
    const result = match_order(book, taker("alice", "bid", 10150n, 3n));
    expect(result.self_trade_cancels).toEqual(["a1"]);
    expect(result.fills.map((f) => [f.maker_order_id, f.qty])).toEqual([
      ["b1", 3n],
    ]);
    expect(result.filled_qty).toBe(3n);
  });

  test("own order in the middle of the queue", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("b1", "bob", 1n));
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    add_order(book.asks, 10150n, maker("c1", "carol", 2n));
    const result = match_order(book, taker("alice", "bid", 10150n, 3n));
    expect(result.fills.map((f) => [f.maker_order_id, f.qty])).toEqual([
      ["b1", 1n],
      ["c1", 2n],
    ]);
    expect(result.self_trade_cancels).toEqual(["a1"]);
  });

  test("emptied level is removed and matching moves to the next price", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    add_order(book.asks, 10200n, maker("b1", "bob", 2n));
    const result = match_order(book, taker("alice", "bid", 10200n, 2n));
    expect(result.self_trade_cancels).toEqual(["a1"]);
    expect(result.fills.map((f) => [f.maker_order_id, f.price])).toEqual([
      ["b1", 10200n],
    ]);
    expect(book.asks.levels.has(10150n)).toBe(false);
    expect(book.asks.prices).toEqual([]);
  });

  test("level qty stays correct after a self-trade cancel", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 2n));
    add_order(book.asks, 10150n, maker("b1", "bob", 5n));
    match_order(book, taker("alice", "bid", 10150n, 1n));
    // alice's 2 cancelled, bob 5 - 1 filled = 4 left
    expect(book.asks.levels.get(10150n)!.available_qty).toBe(4n);
  });

  test("book with ONLY own orders: all cancelled, no infinite loop", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, maker("a1", "alice", 1n));
    add_order(book.asks, 10200n, maker("a2", "alice", 1n));
    const result = match_order(book, taker("alice", "bid", 10200n, 5n, "IOC"));
    expect(result.fills).toEqual([]);
    expect(result.self_trade_cancels).toEqual(["a1", "a2"]);
    expect(result.rested).toBe(false);
    expect(best_price(book.asks)).toBeNull();
  });

  test("own orders beyond the limit price are NOT touched", () => {
    const book = empty_book();
    add_order(book.asks, 10300n, maker("a1", "alice", 1n));
    const result = match_order(book, taker("alice", "bid", 10200n, 1n, "IOC"));
    expect(result.self_trade_cancels).toEqual([]);
    expect(best_price(book.asks)).toBe(10300n);
  });

  test("works on the sell side too", () => {
    const book = empty_book();
    add_order(book.bids, 10000n, maker("a1", "alice", 2n));
    add_order(book.bids, 9900n, maker("b1", "bob", 2n));
    const result = match_order(book, taker("alice", "ask", 9900n, 2n));
    expect(result.self_trade_cancels).toEqual(["a1"]);
    expect(result.fills.map((f) => [f.maker_order_id, f.price])).toEqual([
      ["b1", 9900n],
    ]);
  });
});
