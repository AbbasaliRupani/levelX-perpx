import { describe, test, expect } from "bun:test";
import { handle_create_order } from "./handlers/create_order";
import { handle_create_market } from "./handlers/create_market";
import { balances, positions } from "./state";

// Fix for the missing refund: margin follows the REAL fill price. Run with: bun test price_improvement
//
// Changes:
//   order_margin records also store leverage:  { user_id, margin, open_qty, leverage }
//   take_slice returns { slice, leverage }
//   settle_fill(user_id, market_id, side, price, qty, slice, leverage):
//       needed = ceil_div(price * qty, leverage)
//       if slice > needed: refund (slice - needed) -> locked -= refund, available += refund; use needed as the slice
//       if slice <= needed: keep the slice as it is (never take extra money from the user silently)
//       then apply_fill as before

const USD = 1_000_000n;

function new_id(prefix: string) {
  return prefix + "_" + crypto.randomUUID();
}

function setup() {
  const m = new_id("market");
  handle_create_market({ market_id: m });
  return m;
}

function user(dollars: bigint) {
  const id = new_id("user");
  balances.set(id, { available: dollars * USD, locked: 0n });
  return id;
}

function limit(
  m: string,
  u: string,
  side: "bid" | "ask",
  price: string,
  qty: string,
  leverage = "10",
) {
  return handle_create_order({
    message_type: "create_order",
    order_id: new_id("order"),
    user_id: u,
    market_id: m,
    side,
    order_type: "limit",
    price,
    qty,
    leverage,
  });
}

function market_buy(m: string, u: string, qty: string, slippage_bps: string) {
  return handle_create_order({
    message_type: "create_order",
    order_id: new_id("order"),
    user_id: u,
    market_id: m,
    side: "bid",
    order_type: "market",
    slippage_bps,
    qty,
    leverage: "10",
  });
}

function pos_margin(u: string, m: string) {
  return positions.get(u + ":" + m)?.margin ?? 0n;
}

describe("refund when the fill price is better than the locked price", () => {
  test("market buy: locked at the 101.00 cap, filled at 100.00, $0.10 refunded", () => {
    const m = setup();
    limit(m, user(1000n), "ask", "10000", "10000"); // 1 SOL @ 100
    const bob = user(1000n);
    market_buy(m, bob, "10000", "100"); // cap 101.00 -> locks $10.10
    expect(balances.get(bob)).toEqual({
      available: 990n * USD,
      locked: 10n * USD,
    });
    expect(pos_margin(bob, m)).toBe(10n * USD);
  });

  test("limit bid at 102.00 crossing an ask at 100.00: $0.20 refunded", () => {
    const m = setup();
    limit(m, user(1000n), "ask", "10000", "10000");
    const bob = user(1000n);
    limit(m, bob, "bid", "10200", "10000"); // locks $10.20, fills at 100.00
    expect(balances.get(bob)).toEqual({
      available: 990n * USD,
      locked: 10n * USD,
    });
    expect(pos_margin(bob, m)).toBe(10n * USD);
  });

  test("market buy across two levels: each fill trimmed to its own price", () => {
    const m = setup();
    limit(m, user(1000n), "ask", "10000", "10000"); // 1 @ 100
    limit(m, user(1000n), "ask", "10050", "10000"); // 1 @ 100.50
    const bob = user(1000n);
    market_buy(m, bob, "20000", "100"); // cap 101.00 -> locks $20.20
    // needed: 10.00 + 10.05 = 20.05
    expect(balances.get(bob)).toEqual({
      available: 979_950_000n,
      locked: 20_050_000n,
    });
    expect(pos_margin(bob, m)).toBe(20_050_000n);
  });
});

describe("no refund when the price is the same or worse", () => {
  test("fill exactly at the limit price: nothing to refund", () => {
    const m = setup();
    limit(m, user(1000n), "ask", "10000", "10000");
    const bob = user(1000n);
    limit(m, bob, "bid", "10000", "10000");
    expect(balances.get(bob)).toEqual({
      available: 990n * USD,
      locked: 10n * USD,
    });
  });

  test("short filled ABOVE its limit: needs more, but never takes extra silently", () => {
    const m = setup();
    limit(m, user(1000n), "bid", "10200", "10000"); // someone bids 102.00
    const alice = user(1000n);
    limit(m, alice, "ask", "10000", "10000"); // sells at limit 100, fills at 102
    // locked $10.00 at her limit; 102.00 would need $10.20, but she keeps exactly what she locked
    expect(balances.get(alice)).toEqual({
      available: 990n * USD,
      locked: 10n * USD,
    });
    expect(pos_margin(alice, m)).toBe(10n * USD);
  });
});

describe("maker side is untouched", () => {
  test("makers always fill at their own price, so they never get a refund", () => {
    const m = setup();
    const alice = user(1000n);
    limit(m, alice, "ask", "10000", "10000"); // maker locks $10.00
    market_buy(m, user(1000n), "10000", "100");
    expect(balances.get(alice)).toEqual({
      available: 990n * USD,
      locked: 10n * USD,
    });
  });
});

describe("money is still conserved", () => {
  test("available + locked equals deposits after mixed trades with price improvement", () => {
    const m = setup();
    const [a, b, c] = [user(1000n), user(1000n), user(1000n)];
    limit(m, a, "ask", "10000", "10000");
    limit(m, a, "ask", "10050", "20000", "7");
    market_buy(m, b, "25000", "200");
    limit(m, c, "bid", "10300", "10000", "3");
    for (const u of [a, b, c]) {
      const bal = balances.get(u)!;
      expect(bal.available + bal.locked).toBe(1000n * USD);
    }
  });
});
