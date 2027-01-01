export function engine_error_status(reason: string | undefined): number {
  switch (reason) {
    case "market_not_found":
    case "not_found":
      return 404;
    case "not_owner":
      return 403;
    case "duplicate_order":
      return 409;
    case "internal_error":
      return 500;
    default:
      return 400; // insufficient_balance, invalid_order, no_liquidity, ...
  }
}
