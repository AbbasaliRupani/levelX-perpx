import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { authMiddleware } from "./middleware";
import { prisma } from "./db";
import { Engine_timeout, loopback, start_loopback } from "./loopback";
import {
  fromScaled,
  PRICE_DECIMALS,
  QTY_DECIMALS,
  toScaled,
  USD_DECIMALS,
} from "commons";
import { engine_error_status } from "./engine_error";

const app = express();
app.use(express.json());

app.post("/api/v1/signup", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    res.status(411).json({ message: "Username and password required" });
    return;
  }
  const existing = await prisma.user.findUnique({
    where: { username },
  });
  if (existing) {
    res.status(409).json({
      message: "username already taken",
    });
    return;
  }
  try {
    const hashed = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { username, password: hashed },
    });
    res.json({
      id: user.id,
    });
  } catch (error) {
    res.status(409).json({ message: "couldnt create your id" });
  }
});

app.post("/api/v1/signin", async (req, res) => {
  const { username, password } = req.body;
  const user = await prisma.user.findUnique({
    where: {
      username,
    },
  });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    res.status(403).json({
      message: "incorrect credentials",
    });
    return;
  }

  const token = jwt.sign({ user_id: user.id }, process.env.JWT_SECRET!);
  res.json({ token });
});

app.post("/api/v1/admin", async (req, res) => {
  const { symbol, image_url } = req.body;
  const token = req.headers.token;
  if (token != process.env.ADMIN_SECRET) {
    res.status(403).json({ message: "invalid Admin cred" });
    return;
  }
  const response = await prisma.market.create({
    data: {
      slug: symbol,
      image_url,
    },
  });
  const queueLoopbackResponse = await loopback({
    messageType: "create_market",
    market_id: response.id,
  });
  res.json({
    id: response.id,
  });
});

app.get("/api/v1/depth", async (req, res) => {
  const market_id = req.query.market_id;
  if (typeof market_id !== "string") {
    res.status(400).json({ message: "marlet_id required" });
    return;
  }

  const message: Record<string, string> = {
    message_type: "get_depth",
    market_id,
  };
  if (typeof req.query.limit === "string") message.limit = req.query.limit;

  let reply;
  try {
    reply = await loopback(message);
  } catch (err) {
    res
      .status(err instanceof Engine_timeout ? 504 : 500)
      .json({ message: "engine unavailable" });
    return;
  }
  if (reply.status === "error") {
    res
      .status(engine_error_status(reply.reason))
      .json({ message: reply.reason });
    return;
  }

  const format = (rows: [string, string][]) =>
    rows.map(([prisma, q]) => [
      fromScaled(BigInt(p), PRICE_DECIMALS),
      fromScaled(BigInt(q), QTY_DECIMALS),
    ]);

  res.json({
    bids: format(reply.bids as [string, string][]),
    asks: format(reply.asks as [string, string][]),
  });
});

app.post("/api/v1/onramp", authMiddleware, async (req, res) => {
  const user_id = req.user_id;
  if (!user_id) {
    res.status(401).json({ message: "unauthorized" });
    return;
  }
  const raw = req.body.amount;

  if (typeof raw !== "number" && typeof raw !== "string") {
    res.status(400).json({ message: "amount is required" });
    return;
  }
  const amount = String(raw).trim();

  let scaled: bigint;
  try {
    scaled = toScaled(amount, USD_DECIMALS);
  } catch {
    res.status(400).json({ message: "invalid amount" });
    return;
  }

  if (scaled <= 0n) {
    res.status(400).json({ message: "amount must be greater than 0" });
    return;
  }
  const queueLoopbackResponse = await loopback({
    message_type: "onramp",
    user_id: user_id,
    amount:scaled.toString(),
  });
  console.log(queueLoopbackResponse);
});

app.post("/api/v1/order", authMiddleware, async (req, res) => {
  const { market_id, side, type, price, qty, leverage, slippage_bps } =
    req.body;

  if (
    typeof market_id !== "string" ||
    (side !== "bid" && side !== "ask") ||
    (type !== "limit" && type !== "market")
  ) {
    res.status(400).json({ message: "invalid order" });
    return;
  }

  const message: Record<string, string> = {
    message_type: "create_order",
    order_id: crypto.randomUUID(),
    user_id: req.user_id!,
    market_id,
    side,
    order_type: type,
  };

  try {
    message.qty = toScaled(String(qty).trim(), QTY_DECIMALS).toString();
    if (type === "limit") {
      message.price = toScaled(String(price).trim(), PRICE_DECIMALS).toString();
    } else {
      message.slippage_bps = String(slippage_bps ?? 100);
    }
    if (leverage !== undefined) {
      message.leverage = String(leverage);
    }
  } catch {
    res.status(400).json({ message: "invalid order" });
    return;
  }

  let reply;
  try {
    reply = await loopback(message);
  } catch (err) {
    res
      .status(err instanceof Engine_timeout ? 504 : 500)
      .json({ message: "engine unavailable" });
    return;
  }
  res.json({
    order_id: reply.order_id,
    filled_qty: fromScaled(BigInt(reply.filled_qty as string), QTY_DECIMALS),
    remaining_qty: fromScaled(
      BigInt(reply.remaining_qty as string),
      QTY_DECIMALS,
    ),
    rested: reply.rested,
  });
});

app.post("/api/v1/order/cancel", authMiddleware, async (req, res) => {
  const { order_id, market_id } = req.body;
  if (typeof order_id !== "string" || typeof market_id !== "string") {
    res.status(400).json({ message: "order_id and market_id required" });
    return;
  }

  let reply;
  try {
    reply = await loopback({
      message_type: "cancel_order",
      order_id,
      market_id,
      user_id: req.userId!,
    });
  } catch (err) {
    res
      .status(err instanceof Engine_timeout ? 504 : 500)
      .json({ message: "engine unavailable" });
    return;
  }
  res.json({
    available: fromScaled(BigInt(reply.available as string), USD_DECIMALS),
    locked: fromScaled(BigInt(reply.locked as string), USD_DECIMALS),
  });
});

await start_loopback()
app.listen(3000);
