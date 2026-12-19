// order = 1 persons order which has {order_id: 1, user_id: "abbas", qty:1n, filled_qty:0n}
// orders = queue of orders at ONE PRICE having oldest order 1st, eg: at price 101.50 [abbas, ali ,kirat, raman]
// level = everything at ONE price, the total plus the queue eg: at price 102 {available_qty:4n, orders: [abbas,kirat]}
// levels = the MAP from every price to its level eg: at price 101 {available_qty:2n,orders:[ali] }
//   ------------------------                         at price 102.50 {available_qty: 4n, orders: [kirat, raman] }
//   ------------------------                         at price 103 {available_qty: 8n, orders:[abbas]}

export type Open_order = {
  order_id: string;
  user_id: string;
  qty: bigint;
  filled_qty: bigint;
};

export type Price_level = {
  available_qty: bigint;
  orders: Open_order[];
};

export type Book_side = {
  levels: Map<bigint, Price_level>;
  prices: bigint[];
  descending: boolean;
  order_index: Map<string, bigint>;
};

export function create_side(descending: boolean): Book_side {
  return {
    levels: new Map(),
    prices: [],
    descending,
    order_index: new Map(),
  };
}

export function best_price(side: Book_side): bigint | null {
  return side.prices[0] ?? null;
}

export function add_order(
  side: Book_side,
  price: bigint,
  order: Open_order,
): void {
  let level = side.levels.get(price);
  if (!level) {
    level = { available_qty: 0n, orders: [] };
    side.levels.set(price, level);

    side.prices.push(price);
    side.prices.sort((a, b) => {
      if (side.descending) {
        return a > b ? -1 : a < b ? 1 : 0;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
  level.orders.push(order);
  level.available_qty += order.qty - order.filled_qty;
  side.order_index.set(order.order_id, price);
}

export function remove_order(
  side: Book_side,
  price: bigint,
  order_id: string,
): boolean {
  let level = side.levels.get(price);
  if (!level) {
    return false;
  }
  const index = level.orders.findIndex((o) => o.order_id === order_id);
  if (index === -1) {
    return false;
  }
  const order = level.orders[index]!;
  level.available_qty -= order.qty - order.filled_qty;
  level.orders.splice(index, 1);
  if (level.orders.length === 0) {
    side.levels.delete(price);
    const price_index = side.prices.indexOf(price);
    side.prices.splice(price_index, 1);
  }
  side.order_index.delete(order_id);
  return true;
}
