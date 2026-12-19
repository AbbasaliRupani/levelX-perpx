import { describe, test, expect } from "bun:test";
import { handle_create_order } from "./create_order";
import { handle_create_market } from "./create_market";
import { balances, orderbooks, order_margin } from "./../state";
import { add_order, best_price } from "./../orderbook/orderbook";

// Step 2e-1: create_order handler (validate, lock margin, match). Run with: bun test create_order
//
// Scales: price 2 decimals, qty 4 decimals, USD 6 decimals.
//   price 100.00 -> 10000n, qty 2 SOL -> 20000n, $1000 -> 1_000_000_000n
//   notional (USD units) = price * qty
//   margin = ceil_div(price * qty, leverage)
//
// Input message (all strings, as it arrives from Redis):
//   { message_type: "create_order", order_id, user_id, market_id, side: "bid" | "ask",
//     order_type: "limit", price: string, qty: string, leverage: string }
//   { message_type: "create_order", order_id, user_id, market_id, side: "bid" | "ask",
//     order_type: "market", slippage_bps: string, qty: string, leverage: string }
//
// Output:
//   ok:    { status: "ok", order_id, filled_qty: string, remaining_qty: string, rested: boolean }
//   error: { status: "error", reason: "market_not_found" | "invalid_order" | "no_liquidity" | "insufficient_balance" }
//
// Rules:
//   - leverage must be 1..50, qty > 0, limit price > 0, otherwise invalid_order
//   - limit -> GTC at its own price; market -> IOC at market_limit_price(...)
//   - margin is locked BEFORE matching: available -= margin, locked += margin
//   - order_margin.set(order_id, margin) records how much this order locked
//   - any error -> balances unchanged, nothing added to the book

const USD = 1_000_000n; // $1 in USD units (6 decimals)

function new_id(prefix: string) {
  return prefix + "_" + crypto.randomUUID();
}

function setup(dollars: bigint) {
  const market_id = new_id("market");
  handle_create_market({ market_id });
  const user_id = new_id("user");
  balances.set(user_id, { available: dollars * USD, locked: 0n });
  return { market_id, user_id };
}

function limit(
  market_id: string,
  user_id: string,
  side: "bid" | "ask",
  price: string,
  qty: string,
  leverage = "10",
) {
  return {
    message_type: "create_order" as const,
    order_id: new_id("order"),
    user_id,
    market_id,
    side,
    order_type: "limit" as const,
    price,
    qty,
    leverage,
  };
}

describe("validation", () => {
  test("unknown market -> market_not_found", () => {
    const { user_id } = setup(1000n);
    const result = handle_create_order(
      limit("no_such_market", user_id, "bid", "10000", "20000"),
    );
    expect(result).toEqual({ status: "error", reason: "market_not_found" });
  });

  test("leverage 0 -> invalid_order", () => {
    const { market_id, user_id } = setup(1000n);
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "10000", "20000", "0"),
    );
    expect(result).toEqual({ status: "error", reason: "invalid_order" });
  });

  test("leverage 51 -> invalid_order", () => {
    const { market_id, user_id } = setup(1000n);
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "10000", "20000", "51"),
    );
    expect(result).toEqual({ status: "error", reason: "invalid_order" });
  });

  test("qty 0 -> invalid_order", () => {
    const { market_id, user_id } = setup(1000n);
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "10000", "0"),
    );
    expect(result).toEqual({ status: "error", reason: "invalid_order" });
  });

  test("price 0 -> invalid_order", () => {
    const { market_id, user_id } = setup(1000n);
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "0", "20000"),
    );
    expect(result).toEqual({ status: "error", reason: "invalid_order" });
  });

  test("user with no balance entry -> insufficient_balance", () => {
    const { market_id } = setup(1000n);
    const result = handle_create_order(
      limit(market_id, new_id("ghost"), "bid", "10000", "20000"),
    );
    expect(result).toEqual({ status: "error", reason: "insufficient_balance" });
  });

  test("not enough balance -> insufficient_balance, nothing changes", () => {
    const { market_id, user_id } = setup(10n); // $10, order needs $20
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "10000", "20000"),
    );
    expect(result).toEqual({ status: "error", reason: "insufficient_balance" });
    expect(balances.get(user_id)).toEqual({ available: 10n * USD, locked: 0n });
    expect(best_price(orderbooks.get(market_id)!.bids)).toBeNull();
  });
});

describe("limit order: margin lock", () => {
  test("buy 2 SOL @ 100.00 with 10x locks exactly $20", () => {
    const { market_id, user_id } = setup(1000n);
    handle_create_order(
      limit(market_id, user_id, "bid", "10000", "20000", "10"),
    );
    expect(balances.get(user_id)).toEqual({
      available: 980n * USD,
      locked: 20n * USD,
    });
  });

  test("exactly enough balance is allowed", () => {
    const { market_id, user_id } = setup(20n);
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "10000", "20000", "10"),
    );
    expect(result.status).toBe("ok");
    expect(balances.get(user_id)).toEqual({ available: 0n, locked: 20n * USD });
  });

  test("margin rounds UP: 10001 * 3 / 7 = 4286.14 -> 4287", () => {
    const { market_id, user_id } = setup(1000n);
    const order = limit(market_id, user_id, "bid", "10001", "3", "7");
    handle_create_order(order);
    expect(balances.get(user_id)!.locked).toBe(4287n);
    expect(order_margin.get(order.order_id)).toBe(4287n);
  });

  test("order_margin records the locked amount", () => {
    const { market_id, user_id } = setup(1000n);
    const order = limit(market_id, user_id, "bid", "10000", "20000", "10");
    handle_create_order(order);
    expect(order_margin.get(order.order_id)).toBe(20n * USD);
  });
});

describe("limit order: matching", () => {
  test("no match -> rests on the book (GTC)", () => {
    const { market_id, user_id } = setup(1000n);
    const order = limit(market_id, user_id, "bid", "10000", "20000");
    const result = handle_create_order(order);
    expect(result).toEqual({
      status: "ok",
      order_id: order.order_id,
      filled_qty: "0",
      remaining_qty: "20000",
      rested: true,
    });
    expect(best_price(orderbooks.get(market_id)!.bids)).toBe(10000n);
  });

  test("crossing a resting ask -> fills", () => {
    const { market_id, user_id } = setup(1000n);
    add_order(orderbooks.get(market_id)!.asks, 10000n, {
      order_id: "maker_1",
      user_id: "someone_else",
      qty: 20000n,
      filled_qty: 0n,
    });
    const result = handle_create_order(
      limit(market_id, user_id, "bid", "10000", "20000"),
    );
    expect(result).toMatchObject({
      status: "ok",
      filled_qty: "20000",
      remaining_qty: "0",
      rested: false,
    });
  });
});

describe("market order", () => {
  function market(
    market_id: string,
    user_id: string,
    side: "bid" | "ask",
    qty: string,
    slippage_bps: string,
  ) {
    return {
      message_type: "create_order" as const,
      order_id: new_id("order"),
      user_id,
      market_id,
      side,
      order_type: "market" as const,
      slippage_bps,
      qty,
      leverage: "10",
    };
  }

  test("empty book -> no_liquidity, nothing locked", () => {
    const { market_id, user_id } = setup(1000n);
    const result = handle_create_order(
      market(market_id, user_id, "bid", "10000", "100"),
    );
    expect(result).toEqual({ status: "error", reason: "no_liquidity" });
    expect(balances.get(user_id)).toEqual({
      available: 1000n * USD,
      locked: 0n,
    });
  });

  test("margin is locked at the CAP price (worst case)", () => {
    const { market_id, user_id } = setup(1000n);
    add_order(orderbooks.get(market_id)!.asks, 10000n, {
      order_id: "maker_1",
      user_id: "someone_else",
      qty: 10000n,
      filled_qty: 0n,
    });
    const order = market(market_id, user_id, "bid", "10000", "100"); // cap = 101.00
    handle_create_order(order);
    // 10100 * 10000 / 10 = 10_100_000 ($10.10)
    expect(order_margin.get(order.order_id)).toBe(10_100_000n);
  });

  test("market order never rests (IOC)", () => {
    const { market_id, user_id } = setup(1000n);
    add_order(orderbooks.get(market_id)!.asks, 10000n, {
      order_id: "maker_1",
      user_id: "someone_else",
      qty: 10000n,
      filled_qty: 0n,
    });
    const result = handle_create_order(
      market(market_id, user_id, "bid", "30000", "100"),
    );
    expect(result).toMatchObject({
      status: "ok",
      filled_qty: "10000",
      remaining_qty: "20000",
      rested: false,
    });
    expect(best_price(orderbooks.get(market_id)!.bids)).toBeNull();
  });

  test("bad slippage -> invalid_order", () => {
    const { market_id, user_id } = setup(1000n);
    add_order(orderbooks.get(market_id)!.asks, 10000n, {
      order_id: "maker_1",
      user_id: "someone_else",
      qty: 10000n,
      filled_qty: 0n,
    });
    const result = handle_create_order(
      market(market_id, user_id, "bid", "10000", "9000"),
    );
    expect(result).toEqual({ status: "error", reason: "invalid_order" });
  });
});
