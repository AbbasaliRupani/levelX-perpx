import { balances } from "../state";

export type Onramp_msg = {
  user_id: string;
  amount: string;
};

export type Onramp_result =
  { status: "ok" } | { status: "error"; reason: "invalid_amount" };

export function handle_onramp(msg: Onramp_msg): Onramp_result {
  let amount: bigint;
  try {
    amount = BigInt(msg.amount);
  } catch {
    return { status: "error", reason: "invalid_amount" };
  }
  if (amount <= 0n) {
    return { status: "error", reason: "invalid_amount" };
  }

  const balance = balances.get(msg.user_id);
  if (!balance) {
    balances.set(msg.user_id, { available: amount, locked: 0n });
  } else {
    balance.available += amount;
  }
  return { status: "ok" };
}
