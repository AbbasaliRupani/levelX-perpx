import { describe, test, expect } from "bun:test";
import { handle_onramp } from "./handlers/onramp";
import { balances } from "./state";

// Engine onramp handler. Run with: bun test onramp_handler
//
//   handle_onramp({ user_id: string, amount: string }):
//       ok:    { status: "ok" }
//       error: { status: "error", reason: "invalid_amount" }
//
//   amount is already scaled (USD, 6 decimals) by the backend: "100500000" = $100.50

function new_user() {
  return "user_" + crypto.randomUUID();
}

describe("onramp", () => {
  test("first deposit creates the balance", () => {
    const u = new_user();
    expect(handle_onramp({ user_id: u, amount: "100500000" })).toEqual({
      status: "ok",
    });
    expect(balances.get(u)).toEqual({ available: 100_500_000n, locked: 0n });
  });

  test("second deposit adds to available", () => {
    const u = new_user();
    handle_onramp({ user_id: u, amount: "100000000" });
    handle_onramp({ user_id: u, amount: "50000000" });
    expect(balances.get(u)).toEqual({ available: 150_000_000n, locked: 0n });
  });

  test("deposit never touches locked", () => {
    const u = new_user();
    balances.set(u, { available: 0n, locked: 20_000_000n });
    handle_onramp({ user_id: u, amount: "5000000" });
    expect(balances.get(u)).toEqual({
      available: 5_000_000n,
      locked: 20_000_000n,
    });
  });

  test("one user's deposit does not affect another", () => {
    const a = new_user();
    const b = new_user();
    handle_onramp({ user_id: a, amount: "1000000" });
    expect(balances.has(b)).toBe(false);
  });

  const bad = ["0", "-5", "abc", "", "1.5"];
  for (const amount of bad) {
    test(`amount ${JSON.stringify(amount)} -> invalid_amount, nothing created`, () => {
      const u = new_user();
      expect(handle_onramp({ user_id: u, amount })).toEqual({
        status: "error",
        reason: "invalid_amount",
      });
      expect(balances.has(u)).toBe(false);
    });
  }
});
