import { describe, test, expect } from "bun:test";
import {
  create_side,
  add_order,
  remove_order,
  best_price,
  type Open_order,
} from "./orderbook/orderbook";
import { match_order } from "./matching";
import { cancel_order } from "./cancel";

// Step 2d: order index + cancel. Run with: bun test cancel
//
// CHANGE 1 (orderbook/orderbook.ts): every side gets an index
//   type Book_side = { levels, prices, descending, order_index: Map<string, bigint> }  // order_id -> price
//   create_side      -> starts with an empty order_index
//   add_order        -> order_index.set(order.order_id, price)
//   remove_order     -> order_index.delete(order_id)   (only when it actually removed something)
//
// CHANGE 2 (cancel.ts): new function
//   cancel_order(book: { bids: Book_side, asks: Book_side }, order_id: string, user_id: string): Cancel_result
//
//   type Cancel_result =
//       | { ok: true, side: "bid" | "ask", price: bigint, remaining_qty: bigint }
//       | { ok: false, reason: "not_found" | "not_owner" }
//
//   - look up order_id in bids.order_index, then asks.order_index
//   - not in either -> not_found
//   - order belongs to another user -> not_owner (book unchanged)
//   - otherwise remove it and return its side, price and unfilled qty (qty - filled_qty)

function order(
  id: string,
  user_id: string,
  qty: bigint,
  filled_qty = 0n,
): Open_order {
  return { order_id: id, user_id, qty, filled_qty };
}

function empty_book() {
  return { bids: create_side(true), asks: create_side(false) };
}

describe("order index stays in sync", () => {
  test("add_order puts the order in the index with its price", () => {
    const bids = create_side(true);
    add_order(bids, 10000n, order("o1", "alice", 1n));
    expect(bids.order_index.get("o1")).toBe(10000n);
  });

  test("remove_order takes it out of the index", () => {
    const bids = create_side(true);
    add_order(bids, 10000n, order("o1", "alice", 1n));
    remove_order(bids, 10000n, "o1");
    expect(bids.order_index.has("o1")).toBe(false);
  });

  test("failed remove does not touch the index", () => {
    const bids = create_side(true);
    add_order(bids, 10000n, order("o1", "alice", 1n));
    remove_order(bids, 99999n, "o1"); // wrong price -> nothing removed
    expect(bids.order_index.get("o1")).toBe(10000n);
  });

  test("fully filled maker leaves the index", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, order("a1", "alice", 2n));
    match_order(book, {
      order_id: "t",
      user_id: "bob",
      side: "bid",
      price: 10150n,
      qty: 2n,
      time_in_force: "IOC",
    });
    expect(book.asks.order_index.has("a1")).toBe(false);
  });

  test("partially filled maker stays in the index", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, order("a1", "alice", 5n));
    match_order(book, {
      order_id: "t",
      user_id: "bob",
      side: "bid",
      price: 10150n,
      qty: 2n,
      time_in_force: "IOC",
    });
    expect(book.asks.order_index.get("a1")).toBe(10150n);
  });

  test("GTC leftover that rests is in the index", () => {
    const book = empty_book();
    match_order(book, {
      order_id: "t",
      user_id: "bob",
      side: "bid",
      price: 10000n,
      qty: 2n,
      time_in_force: "GTC",
    });
    expect(book.bids.order_index.get("t")).toBe(10000n);
  });

  test("IOC leftover is NOT in the index", () => {
    const book = empty_book();
    match_order(book, {
      order_id: "t",
      user_id: "bob",
      side: "bid",
      price: 10000n,
      qty: 2n,
      time_in_force: "IOC",
    });
    expect(book.bids.order_index.has("t")).toBe(false);
  });

  test("self-trade cancelled order leaves the index", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, order("a1", "alice", 2n));
    match_order(book, {
      order_id: "t",
      user_id: "alice",
      side: "bid",
      price: 10150n,
      qty: 1n,
      time_in_force: "IOC",
    });
    expect(book.asks.order_index.has("a1")).toBe(false);
  });
});

describe("cancel_order", () => {
  test("cancels a resting bid and reports what was left", () => {
    const book = empty_book();
    add_order(book.bids, 10000n, order("o1", "alice", 5n));
    const result = cancel_order(book, "o1", "alice");
    expect(result).toEqual({
      ok: true,
      side: "bid",
      price: 10000n,
      remaining_qty: 5n,
    });
    expect(best_price(book.bids)).toBeNull();
    expect(book.bids.order_index.has("o1")).toBe(false);
  });

  test("finds orders on the ask side too", () => {
    const book = empty_book();
    add_order(book.asks, 10200n, order("o1", "alice", 3n));
    const result = cancel_order(book, "o1", "alice");
    expect(result).toEqual({
      ok: true,
      side: "ask",
      price: 10200n,
      remaining_qty: 3n,
    });
  });

  test("partially filled order returns only the unfilled qty", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, order("a1", "alice", 5n));
    match_order(book, {
      order_id: "t",
      user_id: "bob",
      side: "bid",
      price: 10150n,
      qty: 2n,
      time_in_force: "IOC",
    });
    const result = cancel_order(book, "a1", "alice");
    expect(result).toEqual({
      ok: true,
      side: "ask",
      price: 10150n,
      remaining_qty: 3n,
    });
  });

  test("cancelling one order keeps the others at that price", () => {
    const book = empty_book();
    add_order(book.bids, 10000n, order("o1", "alice", 2n));
    add_order(book.bids, 10000n, order("o2", "bob", 3n));
    cancel_order(book, "o1", "alice");
    const level = book.bids.levels.get(10000n)!;
    expect(level.orders.map((o) => o.order_id)).toEqual(["o2"]);
    expect(level.available_qty).toBe(3n);
  });

  test("unknown order -> not_found", () => {
    const book = empty_book();
    expect(cancel_order(book, "nope", "alice")).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  test("someone else's order -> not_owner, book unchanged", () => {
    const book = empty_book();
    add_order(book.bids, 10000n, order("o1", "alice", 5n));
    expect(cancel_order(book, "o1", "mallory")).toEqual({
      ok: false,
      reason: "not_owner",
    });
    expect(book.bids.levels.get(10000n)!.available_qty).toBe(5n);
    expect(book.bids.order_index.get("o1")).toBe(10000n);
  });

  test("cancelling twice -> second is not_found", () => {
    const book = empty_book();
    add_order(book.bids, 10000n, order("o1", "alice", 5n));
    cancel_order(book, "o1", "alice");
    expect(cancel_order(book, "o1", "alice")).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  test("fully filled order can no longer be cancelled", () => {
    const book = empty_book();
    add_order(book.asks, 10150n, order("a1", "alice", 2n));
    match_order(book, {
      order_id: "t",
      user_id: "bob",
      side: "bid",
      price: 10150n,
      qty: 2n,
      time_in_force: "IOC",
    });
    expect(cancel_order(book, "a1", "alice")).toEqual({
      ok: false,
      reason: "not_found",
    });
  });
});
