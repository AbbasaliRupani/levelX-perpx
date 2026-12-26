import { describe, test, expect } from "bun:test";
import { handle_create_order } from "./handlers/create_order";
import { handle_create_market } from "./handlers/create_market";
import { handle_cancel_order } from "./handlers/cancel_order";
import { balances, order_margin, positions } from "./state";

// Step 2e-2: settlement. Run with: bun test settlement
//
// state.ts changes:
//   order_margin:    Map<order_id, { user_id: string, margin: bigint, open_qty: bigint, leverage: bigint }>
//                    margin still reserved for the UNFILLED part of a live order
//   positions:       Map<string, Position>  key = user_id + ":" + market_id  (step 2f; was position_margin)
//                    position.margin = margin that moved from orders into the position; still counted in balance.locked
//
// Money moves:
//   fill      -> slice = margin * fill_qty / open_qty (rounded down; the LAST slice takes all that is left)
//                order record shrinks, position_margin grows. balance.locked does not change.
//   release   -> whatever margin an order still holds goes back: locked -= m, available += m, record deleted
//                happens for: IOC leftovers, self-trade cancels, cancel_order
//
// New handler: handle_cancel_order({ order_id, user_id, market_id })
//   ok:    { status: "ok", order_id, released: string }
//   error: { status: "error", reason: "market_not_found" | "not_found" | "not_owner" }

const USD = 1_000_000n;

function new_id(prefix: string) {
  return prefix + "_" + crypto.randomUUID();
}

function new_market() {
  const market_id = new_id("market");
  handle_create_market({ market_id });
  return market_id;
}

function new_user(dollars: bigint) {
  const user_id = new_id("user");
  balances.set(user_id, { available: dollars * USD, locked: 0n });
  return user_id;
}

function limit(
  market_id: string,
  user_id: string,
  side: "bid" | "ask",
  price: string,
  qty: string,
  leverage = "10",
) {
  const order_id = new_id("order");
  const result = handle_create_order({
    message_type: "create_order",
    order_id,
    user_id,
    market_id,
    side,
    order_type: "limit",
    price,
    qty,
    leverage,
  });
  return { order_id, result };
}

function market_buy(
  market_id: string,
  user_id: string,
  qty: string,
  slippage_bps: string,
) {
  const order_id = new_id("order");
  const result = handle_create_order({
    message_type: "create_order",
    order_id,
    user_id,
    market_id,
    side: "bid",
    order_type: "market",
    slippage_bps,
    qty,
    leverage: "10",
  });
  return { order_id, result };
}

function pos(user_id: string, market_id: string) {
  return positions.get(user_id + ":" + market_id)?.margin ?? 0n;
}

describe("full fill", () => {
  test("both sides' margin moves into position margin, order records disappear", () => {
    const m = new_market();
    const alice = new_user(1000n);
    const bob = new_user(1000n);
    const sell = limit(m, alice, "ask", "10000", "20000"); // 2 SOL @ 100, 10x -> $20
    const buy = limit(m, bob, "bid", "10000", "20000");

    expect(pos(alice, m)).toBe(20n * USD);
    expect(pos(bob, m)).toBe(20n * USD);
    expect(order_margin.has(sell.order_id)).toBe(false);
    expect(order_margin.has(buy.order_id)).toBe(false);
    // still locked: it now backs the positions
    expect(balances.get(alice)).toEqual({
      available: 980n * USD,
      locked: 20n * USD,
    });
    expect(balances.get(bob)).toEqual({
      available: 980n * USD,
      locked: 20n * USD,
    });
  });
});

describe("partial fill", () => {
  test("maker keeps margin only for its unfilled part", () => {
    const m = new_market();
    const alice = new_user(1000n);
    const bob = new_user(1000n);
    const sell = limit(m, alice, "ask", "10000", "20000"); // $20 for 2 SOL
    limit(m, bob, "bid", "10000", "10000"); // takes 1 SOL

    expect(pos(alice, m)).toBe(10n * USD);
    expect(order_margin.get(sell.order_id)).toEqual({
      user_id: alice,
      margin: 10n * USD,
      open_qty: 10000n,
      leverage: 10n,
    });
    expect(pos(bob, m)).toBe(10n * USD);
  });

  test("slices never lose a unit: 3 fills of an order locking 4286", () => {
    const m = new_market();
    const alice = new_user(1000n);
    // ceil(10000 * 3 / 7) = ceil(4285.71) = 4286
    const sell = limit(m, alice, "ask", "10000", "3", "7");
    expect(order_margin.get(sell.order_id)!.margin).toBe(4286n);

    limit(m, new_user(1000n), "bid", "10000", "1"); // slice 4286*1/3 = 1428
    expect(pos(alice, m)).toBe(1428n);
    limit(m, new_user(1000n), "bid", "10000", "1"); // slice 2858*1/2 = 1429
    expect(pos(alice, m)).toBe(2857n);
    limit(m, new_user(1000n), "bid", "10000", "1"); // last slice takes the rest: 1429
    expect(pos(alice, m)).toBe(4286n);
    expect(order_margin.has(sell.order_id)).toBe(false);
  });
});

describe("IOC leftover is released", () => {
  test("market buy 3, only 1 available: margin for the other 2 comes back", () => {
    const m = new_market();
    limit(m, new_user(1000n), "ask", "10000", "10000"); // 1 SOL @ 100
    const bob = new_user(1000n);
    const buy = market_buy(m, bob, "30000", "100"); // cap 101.00
    // locked at cap: 10100 * 30000 / 10 = 30_300_000
    // filled 1 of 3 -> slice 10_100_000; 20_200_000 released (IOC leftover)
    // filled at 100.00, not the 101.00 cap -> only 10_000_000 needed, 100_000 refunded
    expect(buy.result).toMatchObject({
      status: "ok",
      filled_qty: "10000",
      remaining_qty: "20000",
    });
    expect(balances.get(bob)).toEqual({
      available: 990_000_000n,
      locked: 10_000_000n,
    });
    expect(pos(bob, m)).toBe(10_000_000n);
    expect(order_margin.has(buy.order_id)).toBe(false);
  });
});

describe("self-trade cancel is released", () => {
  test("own resting ask is cancelled and its margin returned", () => {
    const m = new_market();
    const alice = new_user(1000n);
    const sell = limit(m, alice, "ask", "10000", "20000"); // locks $20
    const buy = market_buy(m, alice, "10000", "100"); // hits only her own ask
    expect(buy.result).toMatchObject({ status: "ok", filled_qty: "0" });
    expect(order_margin.has(sell.order_id)).toBe(false);
    expect(order_margin.has(buy.order_id)).toBe(false);
    expect(balances.get(alice)).toEqual({ available: 1000n * USD, locked: 0n });
  });
});

describe("cancel handler", () => {
  test("cancelling a resting order returns all its margin", () => {
    const m = new_market();
    const alice = new_user(1000n);
    const buy = limit(m, alice, "bid", "10000", "20000"); // locks $20
    const result = handle_cancel_order({
      order_id: buy.order_id,
      user_id: alice,
      market_id: m,
    });
    expect(result).toEqual({
      status: "ok",
      order_id: buy.order_id,
      released: (20n * USD).toString(),
    });
    expect(balances.get(alice)).toEqual({ available: 1000n * USD, locked: 0n });
    expect(order_margin.has(buy.order_id)).toBe(false);
  });

  test("cancelling a partially filled order returns only the unfilled part", () => {
    const m = new_market();
    const alice = new_user(1000n);
    const sell = limit(m, alice, "ask", "10000", "20000"); // $20
    limit(m, new_user(1000n), "bid", "10000", "10000"); // fills half
    handle_cancel_order({
      order_id: sell.order_id,
      user_id: alice,
      market_id: m,
    });
    expect(balances.get(alice)).toEqual({
      available: 990n * USD,
      locked: 10n * USD,
    });
    expect(pos(alice, m)).toBe(10n * USD);
  });

  test("unknown market", () => {
    expect(
      handle_cancel_order({ order_id: "x", user_id: "u", market_id: "nope" }),
    ).toEqual({ status: "error", reason: "market_not_found" });
  });

  test("unknown order", () => {
    const m = new_market();
    expect(
      handle_cancel_order({ order_id: "x", user_id: "u", market_id: m }),
    ).toEqual({ status: "error", reason: "not_found" });
  });

  test("someone else's order: rejected, nothing moves", () => {
    const m = new_market();
    const alice = new_user(1000n);
    const buy = limit(m, alice, "bid", "10000", "20000");
    const mallory = new_user(1000n);
    expect(
      handle_cancel_order({
        order_id: buy.order_id,
        user_id: mallory,
        market_id: m,
      }),
    ).toEqual({ status: "error", reason: "not_owner" });
    expect(balances.get(alice)).toEqual({
      available: 980n * USD,
      locked: 20n * USD,
    });
    expect(order_margin.get(buy.order_id)!.margin).toBe(20n * USD);
  });
});

describe("no money is created or destroyed", () => {
  test("after a busy sequence, every user's available + locked equals their deposit", () => {
    const m = new_market();
    const users = [new_user(1000n), new_user(1000n), new_user(1000n)];
    const [a, b, c] = users as [string, string, string];

    limit(m, a, "ask", "10100", "30000", "5");
    limit(m, a, "ask", "10200", "20000", "3");
    const resting = limit(m, b, "bid", "9900", "10000", "7");
    market_buy(m, c, "35000", "150");
    market_buy(m, a, "10000", "200"); // includes self-trade
    handle_cancel_order({
      order_id: resting.order_id,
      user_id: b,
      market_id: m,
    });
    limit(m, b, "ask", "9800", "5000", "2");

    for (const u of users) {
      const bal = balances.get(u)!;
      expect(bal.available + bal.locked).toBe(1000n * USD);
    }
  });

  test("every locked unit is accounted for: open orders + positions", () => {
    const m = new_market();
    const users = [new_user(1000n), new_user(1000n)];
    const [a, b] = users as [string, string];

    limit(m, a, "ask", "10000", "30000", "4");
    limit(m, b, "bid", "10000", "10000", "6");
    limit(m, b, "bid", "9900", "10000", "9");

    for (const u of users) {
      let in_orders = 0n;
      for (const rec of order_margin.values())
        if (rec.user_id === u) in_orders += rec.margin;
      expect(balances.get(u)!.locked).toBe(in_orders + pos(u, m));
    }
  });
});
