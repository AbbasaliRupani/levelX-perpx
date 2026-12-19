import { createClient } from "redis";
import type { toEngine } from "commons";

const client = createClient();
client.connect();

const publisher = createClient();
publisher.connect();
// client.xGroupCreate("engine","engine","$",{
//     MKSTREAM:true
// });

type OpenOrder = {
  user_id: string;
  order_id: string;
  qty: bigint;
  filled_qty: bigint;
};

type Bid = {
  available_qty: bigint;
  open_orders: OpenOrder[];
};

type Ask = {
  available_qty: number;
  open_orders: OpenOrder[];
};

interface Orderbook {
  bids: Map<bigint, Bid[]>;
  asks: Map<bigint, Ask[]>;
  market_id: string;
  last_traded_price: number;
}

let exchange_profit = 0;
let insaurnace_fund = 0;

const orderbooks: Orderbook[] = [];
const balances: Map<string, { available: string; locked: string }> = new Map();
const positions: Map<
  string,
  Map<
    string,
    {
      side: "long" | "short";
      averagePrice: string;
      qty: string;
      liquidationPrice: string;
      stoploss: string;
      takeprofit: string;
      equity: string;
    }
  >
> = new Map();

async function matching() {
  while (1) {
    const response = await client.xReadGroup(
      "engine",
      "engine",
      [
        {
          key: "engine",
          id: ">",
        },
      ],
      {
        BLOCK: 100,
        COUNT: 1,
      },
    );
    if (!response) {
      continue;
    }
    console.log(response);

    const message: {
      loopBackId: string;
    } & toEngine = response[0]?.messages[0].message;

    if (message.message_type == "create_market") {
      orderbooks.push({
        bids: new Map(),
        asks: new Map(),
        last_traded_price: -1,
        market_id: message.market_id,
      });
      console.log(orderbooks);
      await publisher.xAdd("to-backend", "*", {
        loopBackId: message.loopBackId,
      });
    }
    if (message.message_type == "onramp") {
      const balance = balances.get(message.user_id);

      if (balance) {
        balance.available = (
          BigInt(balance.available) + BigInt(message.amount)
        ).toString();
      } else {
        balances.set(message.user_id, {
          available: BigInt(message.amount).toString(),
          locked: "0",
        });
      }

      await publisher.xAdd("to-backend", "*", {
        loopBackId: message.loopBackId,
      });
    }
    if (message.message_type === "create_order") {
    }
    if (message.message_type === "cancel_order") {
    }
  }
}

function LiquidationChecks() {
  const ws = new WebSocket("wss://ws.backpack.exchange/");
  ws.send("{MESSAGE:SUBSCRIBE, MARKET:SOL");
  ws.onmessage = (price) => {
    const marketPrice = JSON.parse(price.data).price;
  };
}

// import { createClient } from "redis";
// import { randomUUID } from "node:crypto";

// /**
//  * Perpetual futures engine: isolated margin, price-time priority orderbook.
//  *
//  * UNITS (everything is a BigInt, nothing is a float):
//  *   price : quote atomic units per 1 whole base unit   (USDC, 6 decimals -> 145.23 = 145230000n)
//  *   qty   : base units scaled by 1e8                   (1 SOL = 100000000n)
//  *   money : quote atomic units (balances, margin, fees, pnl)
//  *   The backend must send price / qty / amount as integer strings in these units.
//  *
//  * CONCURRENCY: every function that touches state is synchronous (no `await` inside),
//  * so the redis loop and the websocket handler can never interleave mid-mutation.
//  * Keep it that way: only `await` on I/O after state has been updated.
//  *
//  * INCOMING MESSAGES (stream "engine", flat string fields; mirror these in commons' `toEngine`):
//  *   create_market : loopBackId, marketId, [maxLeverage], [maintenanceMarginBps]
//  *   onramp        : loopBackId, userId, amount
//  *   create_order  : loopBackId, userId, marketId, side(buy|sell), orderType(limit|market),
//  *                   [price], qty, leverage, [orderId], [stoploss], [takeprofit]
//  *   cancel_order  : loopBackId, userId, marketId, orderId
//  *   get_account   : loopBackId, userId
//  *
//  * OUTGOING: "to-backend" -> { loopBackId, status: "ok"|"error", data|error }
//  *           "engine-events" -> trades, cancels, liquidations (for ws / db writers)
//  */

// const client = createClient();
// const publisher = createClient();

// const STREAM_IN = "engine";
// const GROUP = "engine";
// const CONSUMER = "engine-1";
// const STREAM_OUT = "to-backend";
// const STREAM_EVENTS = "engine-events";

// const QTY_SCALE = 100_000_000n;
// const PRICE_DECIMALS = 6;
// const BPS = 10_000n;
// const TAKER_FEE_BPS = 5n; // 0.05%
// const MAKER_FEE_BPS = 2n; // 0.02%
// const LIQUIDATION_FEE_BPS = 50n; // 0.5% of notional, capped by remaining equity

// type OrderSide = "buy" | "sell";
// type PositionSide = "long" | "short";

// interface Order {
//   orderId: string;
//   userId: string;
//   marketId: string;
//   side: OrderSide;
//   type: "limit" | "market";
//   price: bigint; // 0n for market orders
//   qty: bigint;
//   filledQty: bigint;
//   leverage: bigint;
//   reserved: bigint; // margin + fee buffer locked for this order
//   stoploss: bigint; // 0n = unset
//   takeprofit: bigint; // 0n = unset
// }

// interface Level {
//   price: bigint;
//   totalQty: bigint;
//   orders: Order[]; // FIFO = time priority
// }

// class BookSide {
//   levels = new Map<bigint, Level>();
//   prices: bigint[] = []; // best price first
//   constructor(private readonly isBid: boolean) {}

//   private isBetter(a: bigint, b: bigint) {
//     return this.isBid ? a > b : a < b;
//   }

//   best(): Level | undefined {
//     const p = this.prices[0];
//     return p === undefined ? undefined : this.levels.get(p);
//   }

//   add(o: Order) {
//     let level = this.levels.get(o.price);
//     if (!level) {
//       level = { price: o.price, totalQty: 0n, orders: [] };
//       this.levels.set(o.price, level);
//       let lo = 0;
//       let hi = this.prices.length;
//       while (lo < hi) {
//         const mid = (lo + hi) >> 1;
//         if (this.isBetter(this.prices[mid]!, o.price)) lo = mid + 1;
//         else hi = mid;
//       }
//       this.prices.splice(lo, 0, o.price);
//     }
//     level.orders.push(o);
//     level.totalQty += o.qty - o.filledQty;
//   }

//   remove(o: Order) {
//     const level = this.levels.get(o.price);
//     if (!level) return;
//     const i = level.orders.indexOf(o);
//     if (i === -1) return;
//     level.orders.splice(i, 1);
//     level.totalQty -= o.qty - o.filledQty;
//     if (level.orders.length === 0) {
//       this.levels.delete(o.price);
//       this.prices.splice(this.prices.indexOf(o.price), 1);
//     }
//   }
// }

// interface Market {
//   marketId: string; // also used as the Backpack symbol, e.g. "SOL_USDC_PERP"
//   bids: BookSide;
//   asks: BookSide;
//   orders: Map<string, Order>; // resting orders by id
//   markPrice: bigint;
//   lastTradedPrice: bigint;
//   maxLeverage: bigint;
//   maintenanceMarginBps: bigint;
// }

// interface Position {
//   side: PositionSide;
//   qty: bigint;
//   entryPrice: bigint;
//   margin: bigint;
//   leverage: bigint;
//   liquidationPrice: bigint;
//   stoploss: bigint;
//   takeprofit: bigint;
// }

// interface Account {
//   available: bigint;
//   locked: bigint; // position margin + order reservations
// }

// // ---------------------------------------------------------------- state
// let exchange_profit = 0n;
// let insurance_fund = 0n;

// const markets = new Map<string, Market>();
// const balances = new Map<string, Account>();
// const positions = new Map<string, Map<string, Position>>(); // userId -> marketId -> position

// const events: Record<string, string>[] = [];
// const emit = (type: string, data: Record<string, string>) => events.push({ type, ...data });

// // ---------------------------------------------------------------- helpers
// const min = (a: bigint, b: bigint) => (a < b ? a : b);
// const notional = (price: bigint, qty: bigint) => (price * qty) / QTY_SCALE;
// const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
// const feeOf = (n: bigint, bps: bigint) => (n * bps) / BPS;
// const pnlOf = (side: PositionSide, entry: bigint, exit: bigint, qty: bigint) =>
//   ((side === "long" ? exit - entry : entry - exit) * qty) / QTY_SCALE;

// function toScaled(s: string, decimals: number): bigint {
//   const [i, f = ""] = s.split(".");
//   return BigInt(i + f.padEnd(decimals, "0").slice(0, decimals));
// }

// function getAccount(userId: string): Account {
//   let a = balances.get(userId);
//   if (!a) {
//     a = { available: 0n, locked: 0n };
//     balances.set(userId, a);
//   }
//   return a;
// }

// const getPosition = (userId: string, marketId: string) => positions.get(userId)?.get(marketId);

// function setPosition(userId: string, marketId: string, p: Position) {
//   let m = positions.get(userId);
//   if (!m) positions.set(userId, (m = new Map()));
//   m.set(marketId, p);
// }

// function deletePosition(userId: string, marketId: string) {
//   positions.get(userId)?.delete(marketId);
// }

// /**
//  * Isolated-margin liquidation price.
//  *  long : margin + q(P - E)  <= q*P*mmr  =>  P <= (qE - margin) / (q(1 - mmr))
//  *  short: margin + q(E - P)  <= q*P*mmr  =>  P >= (qE + margin) / (q(1 + mmr))
//  */
// function liquidationPrice(m: Market, p: Position): bigint {
//   const qe = p.entryPrice * p.qty;
//   const mm = p.margin * QTY_SCALE;
//   if (p.side === "long") {
//     const v = ((qe - mm) * BPS) / (p.qty * (BPS - m.maintenanceMarginBps));
//     return v < 0n ? 0n : v;
//   }
//   return ((qe + mm) * BPS) / (p.qty * (BPS + m.maintenanceMarginBps));
// }

// /** Margin for the part of a fill that opens/increases exposure + the fee. */
// function requiredFor(o: Order, price: bigint, qty: bigint, feeBps: bigint): bigint {
//   const pos = getPosition(o.userId, o.marketId);
//   const dir: PositionSide = o.side === "buy" ? "long" : "short";
//   const closable = pos && pos.side !== dir ? pos.qty : 0n;
//   const opening = qty - min(qty, closable);
//   return ceilDiv(notional(price, opening), o.leverage) + feeOf(notional(price, qty), feeBps);
// }

// const canAfford = (a: Account, o: Order, need: bigint) => o.reserved + a.available >= need;

// /** Pay `amount` out of the account, using the order's reservation first. */
// function take(a: Account, o: Order, amount: bigint) {
//   const fromReserve = min(o.reserved, amount);
//   o.reserved -= fromReserve;
//   a.locked -= fromReserve;
//   a.available -= amount - fromReserve;
// }

// function releaseReserve(a: Account, o: Order) {
//   a.locked -= o.reserved;
//   a.available += o.reserved;
//   o.reserved = 0n;
// }

// // ---------------------------------------------------------------- fills
// function settleFill(m: Market, o: Order, price: bigint, qty: bigint, feeBps: bigint) {
//   const acct = getAccount(o.userId);
//   const dir: PositionSide = o.side === "buy" ? "long" : "short";
//   let pos = getPosition(o.userId, m.marketId);
//   let rest = qty;

//   // 1) reduce / close an opposite position
//   if (pos && pos.side !== dir) {
//     const closeQty = min(rest, pos.qty);
//     const pnl = pnlOf(pos.side, pos.entryPrice, price, closeQty);
//     const marginOut = (pos.margin * closeQty) / pos.qty;
//     pos.qty -= closeQty;
//     pos.margin -= marginOut;
//     acct.locked -= marginOut;

//     let payout = marginOut + pnl;
//     if (payout < 0n) {
//       insurance_fund += payout; // loss beyond margin is covered by the fund
//       payout = 0n;
//     }
//     acct.available += payout;
//     rest -= closeQty;

//     if (pos.qty === 0n) {
//       deletePosition(o.userId, m.marketId);
//       pos = undefined;
//     }
//   }

//   // 2) open / increase (also covers the flip remainder)
//   if (rest > 0n) {
//     const margin = ceilDiv(notional(price, rest), o.leverage);
//     take(acct, o, margin);
//     acct.locked += margin;

//     if (!pos) {
//       pos = {
//         side: dir,
//         qty: 0n,
//         entryPrice: price,
//         margin: 0n,
//         leverage: o.leverage,
//         liquidationPrice: 0n,
//         stoploss: 0n,
//         takeprofit: 0n,
//       };
//       setPosition(o.userId, m.marketId, pos);
//     }
//     pos.entryPrice = (pos.entryPrice * pos.qty + price * rest) / (pos.qty + rest);
//     pos.qty += rest;
//     pos.margin += margin;
//     pos.leverage = o.leverage;
//     if (o.stoploss > 0n) pos.stoploss = o.stoploss;
//     if (o.takeprofit > 0n) pos.takeprofit = o.takeprofit;
//   }

//   // 3) fee
//   const fee = feeOf(notional(price, qty), feeBps);
//   take(acct, o, fee);
//   exchange_profit += fee;

//   if (pos) pos.liquidationPrice = liquidationPrice(m, pos);
// }

// // ---------------------------------------------------------------- orders
// interface OrderRequest {
//   userId: string;
//   marketId: string;
//   orderId?: string;
//   side: OrderSide;
//   type: "limit" | "market";
//   price?: bigint;
//   qty: bigint;
//   leverage: bigint;
//   stoploss?: bigint;
//   takeprofit?: bigint;
// }

// function cancelResting(m: Market, o: Order, reason: string) {
//   (o.side === "buy" ? m.bids : m.asks).remove(o);
//   m.orders.delete(o.orderId);
//   releaseReserve(getAccount(o.userId), o);
//   emit("order_cancelled", { marketId: m.marketId, orderId: o.orderId, userId: o.userId, reason });
// }

// function placeOrder(m: Market, req: OrderRequest) {
//   if (req.qty <= 0n) throw new Error("qty must be > 0");
//   if (req.leverage < 1n || req.leverage > m.maxLeverage) throw new Error(`leverage must be 1..${m.maxLeverage}`);
//   if (req.type === "limit" && (!req.price || req.price <= 0n)) throw new Error("limit order needs a price");

//   const refPrice = req.type === "limit" ? req.price! : m.markPrice || m.lastTradedPrice;
//   if (refPrice <= 0n) throw new Error("no reference price yet for this market");

//   const o: Order = {
//     orderId: req.orderId ?? randomUUID(),
//     userId: req.userId,
//     marketId: m.marketId,
//     side: req.side,
//     type: req.type,
//     price: req.type === "limit" ? req.price! : 0n,
//     qty: req.qty,
//     filledQty: 0n,
//     leverage: req.leverage,
//     reserved: 0n,
//     stoploss: req.stoploss ?? 0n,
//     takeprofit: req.takeprofit ?? 0n,
//   };
//   if (m.orders.has(o.orderId)) throw new Error("duplicate orderId");

//   // reserve margin for the opening part + worst-case taker fee
//   const acct = getAccount(o.userId);
//   const reserve = requiredFor(o, refPrice, o.qty, TAKER_FEE_BPS);
//   if (acct.available < reserve) throw new Error("insufficient margin");
//   acct.available -= reserve;
//   acct.locked += reserve;
//   o.reserved = reserve;

//   // match
//   const book = o.side === "buy" ? m.asks : m.bids;
//   let filledNotional = 0n;
//   let outOfMargin = false;

//   while (o.filledQty < o.qty) {
//     const level = book.best();
//     if (!level) break;
//     if (o.type === "limit" && (o.side === "buy" ? level.price > o.price : level.price < o.price)) break;

//     const maker = level.orders[0]!;
//     if (maker.userId === o.userId) {
//       cancelResting(m, maker, "self_trade_prevented");
//       continue;
//     }

//     const price = level.price;
//     const fillQty = min(o.qty - o.filledQty, maker.qty - maker.filledQty);
//     const makerAcct = getAccount(maker.userId);

//     if (!canAfford(makerAcct, maker, requiredFor(maker, price, fillQty, MAKER_FEE_BPS))) {
//       cancelResting(m, maker, "insufficient_margin");
//       continue;
//     }
//     if (!canAfford(acct, o, requiredFor(o, price, fillQty, TAKER_FEE_BPS))) {
//       outOfMargin = true;
//       break;
//     }

//     // settle both sides (position/margin math reads state *before* filledQty matters)
//     settleFill(m, maker, price, fillQty, MAKER_FEE_BPS);
//     settleFill(m, o, price, fillQty, TAKER_FEE_BPS);

//     maker.filledQty += fillQty;
//     o.filledQty += fillQty;
//     level.totalQty -= fillQty;
//     filledNotional += notional(price, fillQty);
//     m.lastTradedPrice = price;

//     if (maker.filledQty === maker.qty) {
//       book.remove(maker);
//       m.orders.delete(maker.orderId);
//       releaseReserve(makerAcct, maker);
//     }

//     emit("trade", {
//       marketId: m.marketId,
//       price: price.toString(),
//       qty: fillQty.toString(),
//       takerSide: o.side,
//       takerOrderId: o.orderId,
//       takerUserId: o.userId,
//       makerOrderId: maker.orderId,
//       makerUserId: maker.userId,
//     });
//   }

//   // rest or release
//   const left = o.qty - o.filledQty;
//   const rests = left > 0n && o.type === "limit" && !outOfMargin;
//   if (rests) {
//     (o.side === "buy" ? m.bids : m.asks).add(o);
//     m.orders.set(o.orderId, o);
//   } else {
//     releaseReserve(acct, o);
//   }

//   const status =
//     left === 0n ? "filled" : rests ? (o.filledQty > 0n ? "partially_filled" : "open") : o.filledQty > 0n ? "partially_filled" : "cancelled";

//   return {
//     orderId: o.orderId,
//     status,
//     resting: rests,
//     filledQty: o.filledQty.toString(),
//     avgPrice: o.filledQty > 0n ? ((filledNotional * QTY_SCALE) / o.filledQty).toString() : "0",
//   };
// }

// function cancelOrder(m: Market, userId: string, orderId: string) {
//   const o = m.orders.get(orderId);
//   if (!o || o.userId !== userId) throw new Error("order not found");
//   cancelResting(m, o, "user_cancelled");
//   return { orderId, status: "cancelled" };
// }

// // ---------------------------------------------------------------- mark price: liquidations, SL/TP
// function closeAtMarket(m: Market, userId: string) {
//   const pos = getPosition(userId, m.marketId);
//   if (!pos) return;
//   try {
//     placeOrder(m, {
//       userId,
//       marketId: m.marketId,
//       side: pos.side === "long" ? "sell" : "buy",
//       type: "market",
//       qty: pos.qty,
//       leverage: pos.leverage,
//     });
//   } catch (e) {
//     // e.g. no fee balance; position stays and is retried on the next tick
//     console.error("closeAtMarket failed", userId, e);
//   }
// }

// /**
//  * Liquidate at mark price. The insurance fund takes the other side, so:
//  *   user gets max(equity - liqFee, 0); fund gets (margin - payout).
//  * Escrowed margin is always fully distributed. Loss beyond margin is not charged to the user.
//  * (Production upgrade: push a reduce-only IOC into the book first, fund only absorbs the remainder.)
//  */
// function liquidate(m: Market, userId: string) {
//   const pos = getPosition(userId, m.marketId);
//   if (!pos) return;

//   for (const o of [...m.orders.values()]) {
//     if (o.userId === userId) cancelResting(m, o, "liquidation");
//   }

//   const price = m.markPrice;
//   const equity = pos.margin + pnlOf(pos.side, pos.entryPrice, price, pos.qty);
//   const fee = equity > 0n ? min(equity, feeOf(notional(price, pos.qty), LIQUIDATION_FEE_BPS)) : 0n;
//   const payout = equity > 0n ? equity - fee : 0n;

//   const acct = getAccount(userId);
//   acct.locked -= pos.margin;
//   acct.available += payout;
//   insurance_fund += pos.margin - payout;
//   deletePosition(userId, m.marketId);

//   emit("liquidation", {
//     marketId: m.marketId,
//     userId,
//     side: pos.side,
//     qty: pos.qty.toString(),
//     markPrice: price.toString(),
//     payout: payout.toString(),
//     insuranceFund: insurance_fund.toString(),
//   });
// }

// function onMarkPrice(m: Market, price: bigint) {
//   m.markPrice = price;
//   const toLiquidate: string[] = [];
//   const toClose: string[] = [];

//   for (const [userId, byMarket] of positions) {
//     const pos = byMarket.get(m.marketId);
//     if (!pos) continue;
//     const long = pos.side === "long";
//     if (long ? price <= pos.liquidationPrice : price >= pos.liquidationPrice) {
//       toLiquidate.push(userId);
//     } else if (pos.stoploss > 0n && (long ? price <= pos.stoploss : price >= pos.stoploss)) {
//       toClose.push(userId);
//     } else if (pos.takeprofit > 0n && (long ? price >= pos.takeprofit : price <= pos.takeprofit)) {
//       toClose.push(userId);
//     }
//   }
//   toLiquidate.forEach((u) => liquidate(m, u));
//   toClose.forEach((u) => closeAtMarket(m, u));
// }

// // ---------------------------------------------------------------- message handling
// type Msg = Record<string, string>;

// function requireMarket(id: string | undefined): Market {
//   const m = id ? markets.get(id) : undefined;
//   if (!m) throw new Error("unknown market");
//   return m;
// }

// const big = (v: string | undefined, name: string): bigint => {
//   if (v === undefined || !/^\d+$/.test(v)) throw new Error(`invalid ${name}`);
//   return BigInt(v);
// };

// function handle(msg: Msg): unknown {
//   switch (msg.messageType) {
//     case "create_market": {
//       const marketId = msg.marketId;
//       if (!marketId) throw new Error("marketId required");
//       if (!markets.has(marketId)) {
//         const maxLeverage = msg.maxLeverage ? big(msg.maxLeverage, "maxLeverage") : 20n;
//         // default: maintenance margin = half of the initial margin at max leverage
//         const mmr = msg.maintenanceMarginBps ? big(msg.maintenanceMarginBps, "maintenanceMarginBps") : BPS / (2n * maxLeverage);
//         markets.set(marketId, {
//           marketId,
//           bids: new BookSide(true),
//           asks: new BookSide(false),
//           orders: new Map(),
//           markPrice: 0n,
//           lastTradedPrice: 0n,
//           maxLeverage,
//           maintenanceMarginBps: mmr,
//         });
//         subscribeMarkPrice(marketId);
//       }
//       return { marketId };
//     }

//     case "onramp": {
//       const amount = big(msg.amount, "amount");
//       if (amount <= 0n) throw new Error("amount must be > 0");
//       const a = getAccount(msg.userId!);
//       a.available += amount;
//       return { available: a.available.toString(), locked: a.locked.toString() };
//     }

//     case "create_order": {
//       const m = requireMarket(msg.marketId);
//       if (msg.side !== "buy" && msg.side !== "sell") throw new Error("invalid side");
//       if (msg.orderType !== "limit" && msg.orderType !== "market") throw new Error("invalid orderType");
//       return placeOrder(m, {
//         userId: msg.userId!,
//         marketId: m.marketId,
//         orderId: msg.orderId,
//         side: msg.side,
//         type: msg.orderType,
//         price: msg.price ? big(msg.price, "price") : undefined,
//         qty: big(msg.qty, "qty"),
//         leverage: big(msg.leverage, "leverage"),
//         stoploss: msg.stoploss ? big(msg.stoploss, "stoploss") : undefined,
//         takeprofit: msg.takeprofit ? big(msg.takeprofit, "takeprofit") : undefined,
//       });
//     }

//     case "cancel_order":
//       return cancelOrder(requireMarket(msg.marketId), msg.userId!, msg.orderId!);

//     case "get_account": {
//       const a = getAccount(msg.userId!);
//       const list = [...(positions.get(msg.userId!)?.entries() ?? [])].map(([marketId, p]) => {
//         const mark = markets.get(marketId)?.markPrice || p.entryPrice;
//         return {
//           marketId,
//           side: p.side,
//           qty: p.qty.toString(),
//           entryPrice: p.entryPrice.toString(),
//           margin: p.margin.toString(),
//           liquidationPrice: p.liquidationPrice.toString(),
//           stoploss: p.stoploss.toString(),
//           takeprofit: p.takeprofit.toString(),
//           equity: (p.margin + pnlOf(p.side, p.entryPrice, mark, p.qty)).toString(),
//         };
//       });
//       return { available: a.available.toString(), locked: a.locked.toString(), positions: list };
//     }

//     default:
//       throw new Error(`unknown messageType ${msg.messageType}`);
//   }
// }

// async function flushEvents() {
//   const batch = events.splice(0);
//   for (const e of batch) await publisher.xAdd(STREAM_EVENTS, "*", e);
// }

// async function matching() {
//   try {
//     await client.xGroupCreate(STREAM_IN, GROUP, "$", { MKSTREAM: true });
//   } catch (e) {
//     if (!String(e).includes("BUSYGROUP")) throw e;
//   }

//   while (true) {
//     const response = await client.xReadGroup(GROUP, CONSUMER, [{ key: STREAM_IN, id: ">" }], {
//       BLOCK: 1000,
//       COUNT: 10,
//     });
//     if (!response) continue;

//     for (const stream of response) {
//       for (const { id, message } of stream.messages) {
//         const msg = message as Msg;
//         let reply: Record<string, string>;
//         try {
//           reply = { loopBackId: msg.loopBackId ?? "", status: "ok", data: JSON.stringify(handle(msg)) };
//         } catch (e) {
//           reply = { loopBackId: msg.loopBackId ?? "", status: "error", error: e instanceof Error ? e.message : String(e) };
//         }
//         await publisher.xAdd(STREAM_OUT, "*", reply);
//         await flushEvents();
//         await client.xAck(STREAM_IN, GROUP, id);
//       }
//     }
//   }
// }

// // ---------------------------------------------------------------- mark price feed (Backpack)
// // NOTE: verify the stream name / payload shape against Backpack's current WS docs.
// let ws: WebSocket | undefined;

// function subscribeMarkPrice(marketId: string) {
//   if (ws?.readyState === WebSocket.OPEN) {
//     ws.send(JSON.stringify({ method: "SUBSCRIBE", params: [`markPrice.${marketId}`] }));
//   }
// }

// function startMarkPriceFeed() {
//   const connect = () => {
//     const sock = new WebSocket("wss://ws.backpack.exchange/");
//     ws = sock;
//     sock.onopen = () => {
//       for (const id of markets.keys()) subscribeMarkPrice(id);
//     };
//     sock.onmessage = (ev) => {
//       try {
//         const d = JSON.parse(String(ev.data))?.data;
//         if (d?.e !== "markPrice") return;
//         const m = markets.get(d.s);
//         if (!m) return;
//         onMarkPrice(m, toScaled(String(d.p), PRICE_DECIMALS));
//         void flushEvents();
//       } catch (e) {
//         console.error("mark price handler", e);
//       }
//     };
//     sock.onerror = () => sock.close();
//     sock.onclose = () => setTimeout(connect, 1000);
//   };
//   connect();
// }

// // ---------------------------------------------------------------- boot
// async function main() {
//   await Promise.all([client.connect(), publisher.connect()]);
//   startMarkPriceFeed();
//   await matching();
// }

// main().catch((e) => {
//   console.error(e);
//   process.exit(1);
// });
