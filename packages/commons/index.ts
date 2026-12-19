export * from "./money";

export type toEngine =
  | {
      message_type: "onramp";
      user_id: string;
      amount: string;
    }
  | {
      message_type: "create_order";
      price: string;
      qty: string;
      side: "bid" | "ask";
      market_id: string;
      order_type: "limit" | "market";
      leverage: string;
      user_id: string;
      order_id: string;
    }
  | {
      message_type: "cancel_order";
      user_id: string;
      order_id: string;
    }
  | {
      message_type: "create_market";
      market_id: string;
    };

export type fromEngine = { status: "ok" } | { status: "error"; reason: string };

export type engine_envelope = toEngine & { loopBackId: string };

export type Side = "bid" | "ask";
