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

