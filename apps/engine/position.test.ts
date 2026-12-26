import { describe, test, expect } from "bun:test";
import { apply_fill, unrealized_pnl, type Position } from "./position";
import { handle_create_order } from "./handlers/create_order";
import { handle_create_market } from "./handlers/create_market";
import { balances, positions } from "./state";

// Step 2f: positions and PnL. Run with: bun test position
//
// position.ts must export:
//
//   type Position = {
//       qty: bigint,      // signed: + long, - short (QTY scale)
//       cost: bigint,     // signed sum of price * qty for the open part (USD scale). Long: +, short: -
//       margin: bigint,   // margin backing the position (USD scale)
//   }
//
//   apply_fill(pos: Position | null, side: Side, price: bigint, qty: bigint, slice: bigint): {
//       pos: Position | null,   // null when the position is closed to exactly zero
//       released: bigint,       // margin to give back: locked -= released, available += released
//       realized_pnl: bigint,   // profit (+) or loss (-) from the part that was closed: available += realized_pnl
//   }
//
//   unrealized_pnl(pos: Position, mark: bigint): bigint   = mark * qty - cost
//
// Rules for apply_fill (delta = +qty for "bid", -qty for "ask"):
//   - flat or same direction   -> qty += delta, cost += price * delta, margin += slice
//   - opposite direction       -> closes min(|qty|, |delta|):
//         cost_part   = cost   * close / |qty|   (whole cost   if closing everything)
//         margin_part = margin * close / |qty|   (whole margin if closing everything)
//         realized    = price * closed_signed - cost_part
//         the fill's own slice is split: the closing share is released, the opening share stays
//         released    = margin_part + closing share of slice
//   - if |delta| > |qty| the position FLIPS: the leftover opens a new position at this price

const USD = 1_000_000n;

describe("open and increase", () => {
  test("first buy opens a long", () => {
    const r = apply_fill(null, "bid", 10000n, 20000n, 20n * USD);
    expect(r.pos).toEqual({ qty: 20000n, cost: 200n * USD, margin: 20n * USD });
    expect(r.released).toBe(0n);
    expect(r.realized_pnl).toBe(0n);
  });

  test("first sell opens a short (negative qty and cost)", () => {
    const r = apply_fill(null, "ask", 10000n, 20000n, 20n * USD);
    expect(r.pos).toEqual({
      qty: -20000n,
      cost: -200n * USD,
      margin: 20n * USD,
    });
  });

  test("adding to a long at a new price adds cost exactly (no average price)", () => {
    const first = apply_fill(null, "bid", 10000n, 10000n, 10n * USD).pos; // 1 SOL @ 100
    const r = apply_fill(first, "bid", 10100n, 20000n, 20n * USD); // 2 SOL @ 101
    expect(r.pos).toEqual({ qty: 30000n, cost: 302n * USD, margin: 30n * USD });
    expect(r.realized_pnl).toBe(0n);
  });
});

describe("unrealized PnL", () => {
  const long: Position = { qty: 20000n, cost: 200n * USD, margin: 20n * USD }; // 2 SOL @ 100
  const short: Position = {
    qty: -20000n,
    cost: -200n * USD,
    margin: 20n * USD,
  };

  test("long gains when price rises", () => {
    expect(unrealized_pnl(long, 10150n)).toBe(3n * USD); // 2 * 1.50
  });

  test("long loses when price falls", () => {
    expect(unrealized_pnl(long, 9900n)).toBe(-2n * USD);
  });

  test("short gains when price falls", () => {
    expect(unrealized_pnl(short, 9900n)).toBe(2n * USD);
  });

  test("short loses when price rises", () => {
    expect(unrealized_pnl(short, 10150n)).toBe(-3n * USD);
  });
});

describe("reduce and close", () => {
  test("selling half a long at a profit realizes half the gain", () => {
    const long: Position = { qty: 20000n, cost: 200n * USD, margin: 20n * USD };
    const r = apply_fill(long, "ask", 11000n, 10000n, 11n * USD); // sell 1 @ 110
    expect(r.realized_pnl).toBe(10n * USD);
    expect(r.released).toBe(21n * USD); // 10 from position + 11 slice
    expect(r.pos).toEqual({ qty: 10000n, cost: 100n * USD, margin: 10n * USD });
  });

  test("closing a long fully at a loss", () => {
    const long: Position = { qty: 20000n, cost: 200n * USD, margin: 20n * USD };
    const r = apply_fill(long, "ask", 9500n, 20000n, 19n * USD); // sell 2 @ 95
    expect(r.realized_pnl).toBe(-10n * USD);
    expect(r.released).toBe(39n * USD);
    expect(r.pos).toBeNull();
  });

  test("closing a short fully at a profit", () => {
    const short: Position = {
      qty: -20000n,
      cost: -200n * USD,
      margin: 20n * USD,
    };
    const r = apply_fill(short, "bid", 9000n, 20000n, 18n * USD); // buy 2 @ 90
    expect(r.realized_pnl).toBe(20n * USD);
    expect(r.pos).toBeNull();
  });

  test("closing in three pieces: cost and margin slices add up exactly", () => {
    let pos: Position | null = { qty: 3n, cost: 30000n, margin: 4286n };
    let released = 0n;
    let realized = 0n;
    for (let i = 0; i < 3; i++) {
      const r = apply_fill(pos, "ask", 10000n, 1n, 0n);
      released += r.released;
      realized += r.realized_pnl;
      pos = r.pos;
    }
    expect(pos).toBeNull();
    expect(released).toBe(4286n);
    expect(realized).toBe(0n);
  });
});

describe("flip", () => {
  test("selling 3 against a 1 long closes it and opens a 2 short", () => {
    const long: Position = { qty: 10000n, cost: 100n * USD, margin: 10n * USD }; // 1 @ 100
    const r = apply_fill(long, "ask", 10000n, 30000n, 30n * USD); // sell 3 @ 100
    expect(r.realized_pnl).toBe(0n);
    // closing share of the slice: 30 * 1/3 = 10, plus the old position's 10
    expect(r.released).toBe(20n * USD);
    expect(r.pos).toEqual({
      qty: -20000n,
      cost: -200n * USD,
      margin: 20n * USD,
    });
  });

  test("flip at a different price realizes PnL on the closed part only", () => {
    const long: Position = { qty: 10000n, cost: 100n * USD, margin: 10n * USD }; // 1 @ 100
    const r = apply_fill(long, "ask", 10500n, 20000n, 21n * USD); // sell 2 @ 105
    expect(r.realized_pnl).toBe(5n * USD);
    expect(r.pos).toEqual({
      qty: -10000n,
      cost: -105n * USD,
      margin: 10_500_000n,
    });
  });
});

describe("end to end through the handler", () => {
  function new_id(prefix: string) {
    return prefix + "_" + crypto.randomUUID();
  }

  function place(
    market_id: string,
    user_id: string,
    side: "bid" | "ask",
    price: string,
    qty: string,
  ) {
    return handle_create_order({
      message_type: "create_order",
      order_id: new_id("order"),
      user_id,
      market_id,
      side,
      order_type: "limit",
      price,
      qty,
      leverage: "10",
    });
  }

  test("alice and bob trade, then reverse: PnL moves money between them, total is conserved", () => {
    const m = new_id("market");
    handle_create_market({ market_id: m });
    const alice = new_id("alice");
    const bob = new_id("bob");
    balances.set(alice, { available: 1000n * USD, locked: 0n });
    balances.set(bob, { available: 1000n * USD, locked: 0n });

    place(m, alice, "bid", "10000", "20000"); // alice wants 2 @ 100
    place(m, bob, "ask", "10000", "20000"); // bob sells: alice long 2, bob short 2

    expect(positions.get(alice + ":" + m)).toEqual({
      qty: 20000n,
      cost: 200n * USD,
      margin: 20n * USD,
    });
    expect(positions.get(bob + ":" + m)).toEqual({
      qty: -20000n,
      cost: -200n * USD,
      margin: 20n * USD,
    });

    place(m, alice, "ask", "11000", "20000"); // alice sells 2 @ 110
    place(m, bob, "bid", "11000", "20000"); // bob buys back: both positions closed

    expect(positions.has(alice + ":" + m)).toBe(false);
    expect(positions.has(bob + ":" + m)).toBe(false);
    expect(balances.get(alice)).toEqual({ available: 1020n * USD, locked: 0n });
    expect(balances.get(bob)).toEqual({ available: 980n * USD, locked: 0n });
  });
});
