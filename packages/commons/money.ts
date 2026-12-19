export const PRICE_DECIMALS = 2;
export const QTY_DECIMALS = 4;
export const USD_DECIMALS = PRICE_DECIMALS + QTY_DECIMALS;

export function toScaled(input: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(input)) {
    throw new Error("invalid number");
  }

  const [whole, fraction = ""] = input.split(".");

  if (fraction.length > decimals) {
    throw new Error("too many decimal places");
  }

  const padded = fraction.padEnd(decimals, "0");
  return BigInt(whole + padded);
}

export function fromScaled(value: bigint, decimals: number): string {
  if (decimals === 0) return value.toString();
  const output = value.toString();
  const padded = output.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals);
  return whole + "." + fraction;
}

export function ceil_div(a: bigint, b: bigint): bigint {
  const q = a / b; // truncate toward zero
  if (a % b !== 0n && a < 0n === b < 0n) {
    return q + 1n;
  }
  return q;
}

export function floor_div(a: bigint, b: bigint): bigint {
  const q = a / b;
  if (a % b !== 0n && a < 0n !== b < 0n) {
    return q - 1n;
  }
  return q;
}
