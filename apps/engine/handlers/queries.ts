import { balances } from "../state";

export function handle_get_balance(msg: { user_id: string }) {
  const balance = balances.get(msg.user_id);
  return {
    status: "ok" as const,
    available: (balance?.available ?? 0n).toString(),
    locked: (balance?.locked ?? 0n).toString(),
  };
}
