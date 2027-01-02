import type { Side } from "commons";
import { createClient } from "redis";
import { handle_create_market } from "./handlers/create_market";
import { handle_onramp } from "./handlers/onramp";
import { handle_create_order } from "./handlers/create_order";
import { handle_cancel_order } from "./handlers/cancel_order";
import { handle_get_balance, handle_get_depth } from "./handlers/queries";

const reader = createClient();
const writer = createClient();

reader.on("error", (err) => console.error("redis reader error:", err));
writer.on("error", (err) => console.error("redis writer error:", err));

type Reply = { status: string; [key: string]: unknown };
type Raw_msg = Record<string, string>;

class Bad_message extends Error {}

function field(msg: Raw_msg, name: string): string {
  const value = msg[name];
  if (value === undefined) {
    throw new Bad_message(`missing field : ${name}`);
  }
  return value;
}

function parse_side(value: string): Side {
  if (value !== "bid" && value !== "ask") {
    throw new Bad_message(`bad side:${value}`);
  }
  return value;
}

function dispatch(msg: Raw_msg): Reply {
  switch (msg.message_type) {
    case "get_balance":
      return handle_get_balance({ user_id: field(msg, "user_id") });

    case "get_depth":
      return handle_get_depth({
        market_id: field(msg, "market_id"),
        limit: msg.limit,
      });

    case "create_market":
      return handle_create_market({ market_id: field(msg, "market_id") });

    case "onramp":
      return handle_onramp({
        user_id: field(msg, "user_id"),
        amount: field(msg, "amount"),
      });

    case "create_order": {
      const base = {
        message_type: "create_order" as const,
        order_id: field(msg, "order_id"),
        user_id: field(msg, "user_id"),
        market_id: field(msg, "market_id"),
        side: parse_side(field(msg, "side")),
        qty: field(msg, "qty"),
        leverage: msg.leverage,
      };
      if (msg.order_type === "limit") {
        return handle_create_order({
          ...base,
          order_type: "limit",
          price: field(msg, "price"),
        });
      }
      if (msg.order_type === "market") {
        return handle_create_order({
          ...base,
          order_type: "market",
          slippage_bps: field(msg, "slippage_bps"),
        });
      }
      throw new Bad_message(`bad order_type: ${msg.order_type}`);
    }

    case "cancel_order":
      return handle_cancel_order({
        order_id: field(msg, "order_id"),
        user_id: field(msg, "user_id"),
        market_id: field(msg, "market_id"),
      });

    default:
      return { status: "error", reason: "unknown_message" };
  }
}

async function main() {
  await reader.connect();
  await writer.connect();

  try {
    await reader.xGroupCreate("engine", "engine", "0", { MKSTREAM: true });
  } catch (err) {
    if (!String(err).includes("BUSYGROUP")) throw err;
  }

  console.log("engine ready");

  while (true) {
    const response = await reader.xReadGroup(
      "engine",
      "engine-1",
      [{ key: "engine", id: ">" }],
      { BLOCK: 0, COUNT: 1 },
    );
    const entry = response?.[0]?.messages[0];
    if (!entry) continue;

    const msg = entry.message;
    let result: Reply;

    try {
      result = dispatch(msg);
    } catch (err) {
      if (err instanceof Bad_message) {
        result = { status: "error", reason: "invalid_message" };
      } else {
        console.error("handler crashed on ", msg, err);
        result = { status: "error", reason: "internal_error" };
      }
    }

    if (msg.loopback_id && msg.reply_to) {
      await writer.xAdd(msg.reply_to, "*", {
        loopback_id: msg.loopback_id,
        payload: JSON.stringify(result),
      });
    }
    await reader.xAck("engine", "engine", entry.id);
  }
}
main();

// import { createClient } from "redis";
// import type { toEngine } from "commons";

// const client = createClient();
// client.connect();

// const publisher = createClient();
// publisher.connect();
// // client.xGroupCreate("engine","engine","$",{
// //     MKSTREAM:true
// // });

// type OpenOrder = {
//   user_id: string;
//   order_id: string;
//   qty: bigint;
//   filled_qty: bigint;
// };

// type Bid = {
//   available_qty: bigint;
//   open_orders: OpenOrder[];
// };

// type Ask = {
//   available_qty: number;
//   open_orders: OpenOrder[];
// };

// interface Orderbook {
//   bids: Map<bigint, Bid[]>;
//   asks: Map<bigint, Ask[]>;
//   market_id: string;
//   last_traded_price: number;
// }

// let exchange_profit = 0;
// let insaurnace_fund = 0;

// const orderbooks: Orderbook[] = [];
// const balances: Map<string, { available: string; locked: string }> = new Map();
// const positions: Map<
//   string,
//   Map<
//     string,
//     {
//       side: "long" | "short";
//       averagePrice: string;
//       qty: string;
//       liquidationPrice: string;
//       stoploss: string;
//       takeprofit: string;
//       equity: string;
//     }
//   >
// > = new Map();

// async function matching() {
//   while (1) {
//     const response = await client.xReadGroup(
//       "engine",
//       "engine",
//       [
//         {
//           key: "engine",
//           id: ">",
//         },
//       ],
//       {
//         BLOCK: 100,
//         COUNT: 1,
//       },
//     );
//     if (!response) {
//       continue;
//     }
//     console.log(response);

//     const message: {
//       loopBackId: string;
//     } & toEngine = response[0]?.messages[0].message;

//     if (message.message_type == "create_market") {
//       orderbooks.push({
//         bids: new Map(),
//         asks: new Map(),
//         last_traded_price: -1,
//         market_id: message.market_id,
//       });
//       console.log(orderbooks);
//       await publisher.xAdd("to-backend", "*", {
//         loopBackId: message.loopBackId,
//       });
//     }
//     if (message.message_type == "onramp") {
//       const balance = balances.get(message.user_id);

//       if (balance) {
//         balance.available = (
//           BigInt(balance.available) + BigInt(message.amount)
//         ).toString();
//       } else {
//         balances.set(message.user_id, {
//           available: BigInt(message.amount).toString(),
//           locked: "0",
//         });
//       }

//       await publisher.xAdd("to-backend", "*", {
//         loopBackId: message.loopBackId,
//       });
//     }
//     if (message.message_type === "create_order") {
//     }
//     if (message.message_type === "cancel_order") {
//     }
//   }
// }

// function LiquidationChecks() {
//   const ws = new WebSocket("wss://ws.backpack.exchange/");
//   ws.send("{MESSAGE:SUBSCRIBE, MARKET:SOL");
//   ws.onmessage = (price) => {
//     const marketPrice = JSON.parse(price.data).price;
//   };
// }
