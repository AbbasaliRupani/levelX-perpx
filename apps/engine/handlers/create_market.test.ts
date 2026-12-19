import { describe, test, expect } from "bun:test";
import { orderbooks } from "./../state";
import { best_price } from "./../orderbook/orderbook";
import { handle_create_market } from "./create_market";

// Pure handler tests: no Redis. Run with: bun test create_market
// Each test uses a fresh random market_id because state is shared between tests.

function new_market_id() {
  return "market_" + crypto.randomUUID();
}

describe("create_market", () => {
  test("returns ok for a new market", () => {
    const result = handle_create_market({ market_id: new_market_id() });
    expect(result.status).toBe("ok");
  });

  test("market appears in orderbooks", () => {
    const id = new_market_id();
    handle_create_market({ market_id: id });
    expect(orderbooks.has(id)).toBe(true);
  });

  test("new market has an empty book", () => {
    const id = new_market_id();
    handle_create_market({ market_id: id });
    const book = orderbooks.get(id)!;
    expect(book.market_id).toBe(id);
    expect(best_price(book.bids)).toBeNull();
    expect(best_price(book.asks)).toBeNull();
    expect(book.last_traded_price).toBeNull();
    expect(book.mark_price).toBeNull();
  });

  test("bids are descending and asks ascending", () => {
    const id = new_market_id();
    handle_create_market({ market_id: id });
    const book = orderbooks.get(id)!;
    expect(book.bids.descending).toBe(true);
    expect(book.asks.descending).toBe(false);
  });

  test("creating the same market twice returns an error", () => {
    const id = new_market_id();
    handle_create_market({ market_id: id });
    const second = handle_create_market({ market_id: id });
    expect(second.status).toBe("error");
  });

  test("creating it twice does not wipe the existing book", () => {
    const id = new_market_id();
    handle_create_market({ market_id: id });
    const original = orderbooks.get(id);
    handle_create_market({ market_id: id });
    expect(orderbooks.get(id)).toBe(original); // same object, not replaced
  });
});
