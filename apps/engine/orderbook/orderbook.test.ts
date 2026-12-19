import { describe, test, expect } from "bun:test";
import {
  create_side,
  add_order,
  remove_order,
  best_price,
  type Open_order,
} from "./orderbook";

// Pure logic tests: no Redis, no HTTP. Run with: bun test orderbook
//
// The module you build (orderbook.ts) must export:
//   type Open_order  = { order_id: string, user_id: string, qty: bigint, filled_qty: bigint }
//   type Price_level = { available_qty: bigint, orders: Open_order[] }
//   type Book_side   = { levels: Map<bigint, Price_level>, prices: bigint[], descending: boolean }
//
//   create_side(descending: boolean): Book_side
//   add_order(side: Book_side, price: bigint, order: Open_order): void
//   remove_order(side: Book_side, price: bigint, order_id: string): boolean
//   best_price(side: Book_side): bigint | null
//
// bids -> create_side(true)  (highest price is best)
// asks -> create_side(false) (lowest price is best)

function order(id: string, qty: bigint, filled_qty = 0n): Open_order {
  return { order_id: id, user_id: "user_" + id, qty, filled_qty };
}

describe("empty book", () => {
  test("best price of an empty side is null", () => {
    expect(best_price(create_side(true))).toBeNull();
    expect(best_price(create_side(false))).toBeNull();
  });
});

describe("best price", () => {
  test("bids: best is the HIGHEST price", () => {
    const bids = create_side(true);
    add_order(bids, 10000n, order("a", 1n));
    add_order(bids, 10200n, order("b", 1n));
    add_order(bids, 10100n, order("c", 1n));
    expect(best_price(bids)).toBe(10200n);
  });

  test("asks: best is the LOWEST price", () => {
    const asks = create_side(false);
    add_order(asks, 10200n, order("a", 1n));
    add_order(asks, 10000n, order("b", 1n));
    add_order(asks, 10100n, order("c", 1n));
    expect(best_price(asks)).toBe(10000n);
  });
});

describe("prices array stays sorted", () => {
  test("bids sorted descending after random inserts", () => {
    const bids = create_side(true);
    for (const p of [105n, 101n, 110n, 99n, 107n])
      add_order(bids, p, order(String(p), 1n));
    expect(bids.prices).toEqual([110n, 107n, 105n, 101n, 99n]);
  });

  test("asks sorted ascending after random inserts", () => {
    const asks = create_side(false);
    for (const p of [105n, 101n, 110n, 99n, 107n])
      add_order(asks, p, order(String(p), 1n));
    expect(asks.prices).toEqual([99n, 101n, 105n, 107n, 110n]);
  });

  test("same price twice does NOT duplicate the price", () => {
    const bids = create_side(true);
    add_order(bids, 100n, order("a", 1n));
    add_order(bids, 100n, order("b", 1n));
    expect(bids.prices).toEqual([100n]);
  });
});

describe("price levels", () => {
  test("two orders at one price share a level and qty adds up", () => {
    const asks = create_side(false);
    add_order(asks, 100n, order("a", 5n));
    add_order(asks, 100n, order("b", 3n));
    const level = asks.levels.get(100n)!;
    expect(level.orders.length).toBe(2);
    expect(level.available_qty).toBe(8n);
  });

  test("FIFO: orders stay in arrival order", () => {
    const asks = create_side(false);
    add_order(asks, 100n, order("first", 1n));
    add_order(asks, 100n, order("second", 1n));
    add_order(asks, 100n, order("third", 1n));
    const ids = asks.levels.get(100n)!.orders.map((o) => o.order_id);
    expect(ids).toEqual(["first", "second", "third"]);
  });

  test("partially filled order only counts its remaining qty", () => {
    const bids = create_side(true);
    add_order(bids, 100n, order("a", 10n, 4n)); // 6 remaining
    expect(bids.levels.get(100n)!.available_qty).toBe(6n);
  });
});

describe("remove order", () => {
  test("removing one of two orders keeps the level, reduces qty", () => {
    const bids = create_side(true);
    add_order(bids, 100n, order("a", 5n));
    add_order(bids, 100n, order("b", 3n));
    expect(remove_order(bids, 100n, "a")).toBe(true);
    const level = bids.levels.get(100n)!;
    expect(level.orders.map((o) => o.order_id)).toEqual(["b"]);
    expect(level.available_qty).toBe(3n);
  });

  test("removing the last order deletes the level AND its price", () => {
    const bids = create_side(true);
    add_order(bids, 100n, order("a", 5n));
    remove_order(bids, 100n, "a");
    expect(bids.levels.has(100n)).toBe(false);
    expect(bids.prices).toEqual([]);
    expect(best_price(bids)).toBeNull();
  });

  test("removing the best level makes the next price best", () => {
    const asks = create_side(false);
    add_order(asks, 100n, order("a", 1n));
    add_order(asks, 105n, order("b", 1n));
    remove_order(asks, 100n, "a");
    expect(best_price(asks)).toBe(105n);
  });

  test("removing a middle order keeps FIFO of the rest", () => {
    const asks = create_side(false);
    add_order(asks, 100n, order("a", 1n));
    add_order(asks, 100n, order("b", 1n));
    add_order(asks, 100n, order("c", 1n));
    remove_order(asks, 100n, "b");
    const ids = asks.levels.get(100n)!.orders.map((o) => o.order_id);
    expect(ids).toEqual(["a", "c"]);
  });

  test("removing an unknown order returns false and changes nothing", () => {
    const bids = create_side(true);
    add_order(bids, 100n, order("a", 5n));
    expect(remove_order(bids, 100n, "nope")).toBe(false);
    expect(remove_order(bids, 999n, "a")).toBe(false);
    expect(bids.levels.get(100n)!.available_qty).toBe(5n);
  });
});
