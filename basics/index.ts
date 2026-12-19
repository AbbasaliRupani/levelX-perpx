// type Order = {
//     id: string;
//     userId: string;
//     side: "bid" | "ask"; // bid = buy, ask = sell
//     price: number;
//     qty: number;
// };

// type Fill = {
//     makerOrderId: string; // the order that was already waiting in the book
//     takerOrderId: string; // the new order that arrived and matched
//     price: number;
//     qty: number;
// };

// type Position= {side:"long"|"short"; qty: number; avgPrice:number};

// const balances: Record<string, { available: number; locked: number }> = {};

// // done for you: get a user's balance, creating an empty one if needed
// function getBalance(userId: string) {
//     let b = balances[userId];
//     if (!b) {
//         b = { available: 0, locked: 0 };
//         balances[userId] = b;
//     }
//     return b;
// }

// // done for you
// function deposit(userId: string, amount: number) {
//     if (amount <= 0) throw new Error("amount must be > 0");
//     getBalance(userId).available += amount;
// }

// function withdraw(userId: string, amount: number) {
//     // TODO: throw new Error("insufficient balance") if amount > available
//     // TODO: otherwise subtract it from available'
//     const b = getBalance(userId)
//     if(amount > b.available){
//         throw new Error("insufficient balance")
//     }else{
//         b.available -= amount
//     }
// }

// function cancelOrder(orderId: string, userId: string) {
//     // TODO: find the order in bids or asks (by id)
//     // TODO: if not found, throw new Error("order not found")
//     // TODO: if order.userId !== userId, throw new Error("not your order")
//     // TODO: remove it from its array
//     // TODO: move (order.price * order.qty) from locked back to available
//     const list = bids.some((o)=> o.id === orderId) ? bids: asks;
//     const index = list.findIndex((o)=>o.id === orderId)
//     const order = list[index]
//     if(index === -1){
//         throw new Error("order not found")
//     }
    
//     if(order.userId !== userId){
//         throw new Error("not your order")
//     }
//     list.splice(index,1)
//     const cost = order.price * order.qty;
//     const b = getBalance(userId)
//    b.available +=cost;
//     b.locked -=cost;
// }


// const positions: Record<string,Position> ={};
// const realizedPnl: Record<string,number>={};

// function applyFill(userId:string,side:"bid"|"ask", price:number,qty:number){
//     // 1. direction = side === "bid" ? "long" : "short"
//     // 2. const pos = positions[userId]
//     // 3. if there is no pos: create one { side: direction, qty, avgPrice: price } and return
//     // 4. if pos.side === direction: increase qty and recompute avgPrice (weighted average), return
//     // 5. otherwise it's a close:
//     //      closeQty = Math.min(qty, pos.qty)
//     //      pnl = pos.side === "long" ? (price - pos.avgPrice) * closeQty : (pos.avgPrice - price) * closeQty
//     //      add pnl to realizedPnl[userId]  (start from 0 if it doesn't exist yet)
//     //      pos.qty -= closeQty
//     //      if pos.qty === 0: delete positions[userId]
//     //      leftover = qty - closeQty
//     //      if leftover > 0: positions[userId] = { side: direction, qty: leftover, avgPrice: price }

//     const direction = side ==="bid"? "long": "short";
//     const pos = positions[userId];
//     if(!pos){
//         positions[userId]={
//             side:direction,
//             qty,
//             avgPrice:price
//         };
//         return;
//     }

//     if(pos.side === direction){
//     pos.avgPrice=(pos.avgPrice * pos.qty + price * qty)/ (pos.qty + qty);
//         pos.qty += qty;
//         return;
//     }

//     const closeQty = Math.min(qty,pos.qty);
//     const pnl =
//     pos.side ==="long"? (price- pos.avgPrice)* closeQty :
//     (pos.avgPrice - price)* closeQty;

//     realizedPnl[userId]= (realizedPnl[userId]?? 0 ) + pnl;

//     pos.qty -= closeQty;
//     if(pos.qty === 0) delete positions[userId];

//     const leftover = qty - closeQty;
//     if (leftover > 0){
//         positions[userId]= {side:direction, qty:leftover,avgPrice:price}
//     }
// }

// function unrealizedPnl(userId:string,markPrice:number):number{
//  // no position -> 0
//     // long:  (markPrice - avgPrice) * qty
//     // short: (avgPrice - markPrice) * qty
//     const pos = positions[userId];
//   if(!pos) return 0;
//   return pos.side ==="long"?(markPrice - pos.avgPrice) * pos.qty :
//   (pos.avgPrice - markPrice) * pos.qty;

// }

// const bids: Order[] = []; // buy orders waiting
// const asks: Order[] = []; // sell orders waiting

// function placeOrder(order: Order): Fill[] {
//     const cost = order.price * order.qty;
//     const bal= getBalance(order.userId)
//     if(bal.available < cost ){
//         throw new Error("insufficient balance")
//     }
//     bal.available -= cost;
//     bal.locked += cost;

//     // TODO: your code
//     const fills:Fill[]= [];
//     const isBuy = order.side ==="bid";
//     const waiting = isBuy ? asks:bids;
//     let remaining = order.qty;

//     while(remaining > 0 && waiting.length >0){
//         const best = waiting[0]!;

//         const priceOk = isBuy ? best.price <= order.price : best.price >= order.price;

//         if(!priceOk) break;

//         const tradeQty = Math.min(remaining,best.qty)
//         fills.push({makerOrderId:best.id,takerOrderId:order.id,price:best.price,qty:tradeQty});
//         applyFill(best.userId,best.side,best.price,tradeQty);
//         applyFill(order.userId,order.side,best.price,tradeQty);

//         remaining -= tradeQty;
//         best.qty -=tradeQty;
//         if(best.qty === 0) waiting.shift();
//     }

//     if(remaining > 0){
//         const rest={...order, qty:remaining};
//         if(isBuy){
//             bids.push(rest);
//             bids.sort((a,b)=>b.price - a.price)
//         }else{
//             asks.push(rest);
//             asks.sort((a,b)=> a.price - b.price)
//         }
//     }
//     return fills;

// }


// import assert from "node:assert/strict";
// function reset() {
//     bids.length = 0;
//     asks.length = 0;
//     for (const k of Object.keys(balances)) delete balances[k];
//     for (const k of Object.keys(positions)) delete positions[k];
//     for (const k of Object.keys(realizedPnl)) delete realizedPnl[k];
// }

// // Test 1: opening a long
// reset();
// applyFill("a", "bid", 100, 2);
// assert.deepEqual(positions["a"], { side: "long", qty: 2, avgPrice: 100 });

// // Test 2: opening a short
// reset();
// applyFill("a", "ask", 100, 3);
// assert.deepEqual(positions["a"], { side: "short", qty: 3, avgPrice: 100 });

// // Test 3: average price
// reset();
// applyFill("a", "bid", 100, 2);
// applyFill("a", "bid", 110, 2);
// assert.deepEqual(positions["a"], { side: "long", qty: 4, avgPrice: 105 });

// // Test 4: partial close of a long at a profit
// reset();
// applyFill("a", "bid", 100, 4);
// applyFill("a", "ask", 110, 1);
// assert.deepEqual(positions["a"], { side: "long", qty: 3, avgPrice: 100 });
// assert.equal(realizedPnl["a"], 10);

// // Test 5: full close at a loss removes the position
// reset();
// applyFill("a", "bid", 100, 2);
// applyFill("a", "ask", 90, 2);
// assert.equal(positions["a"], undefined);
// assert.equal(realizedPnl["a"], -20);

// // Test 6: a short in profit
// reset();
// applyFill("a", "ask", 100, 2);
// applyFill("a", "bid", 90, 1);
// assert.deepEqual(positions["a"], { side: "short", qty: 1, avgPrice: 100 });
// assert.equal(realizedPnl["a"], 10);

// // Test 7: flipping from long to short
// reset();
// applyFill("a", "bid", 100, 2);
// applyFill("a", "ask", 110, 5);
// assert.equal(realizedPnl["a"], 20);
// assert.deepEqual(positions["a"], { side: "short", qty: 3, avgPrice: 110 });

// // Test 8: unrealized pnl
// reset();
// assert.equal(unrealizedPnl("a", 105), 0); // no position
// applyFill("a", "bid", 100, 2);
// assert.equal(unrealizedPnl("a", 105), 10);
// reset();
// applyFill("a", "ask", 100, 2);
// assert.equal(unrealizedPnl("a", 105), -10);

// // Test 9: a real trade through placeOrder
// reset();
// deposit("alice", 10000);
// deposit("bob", 10000);
// placeOrder({ id: "1", userId: "alice", side: "ask", price: 100, qty: 3 });
// placeOrder({ id: "2", userId: "bob", side: "bid", price: 105, qty: 3 }); // bids 105 but trades at 100
// assert.deepEqual(positions["bob"], { side: "long", qty: 3, avgPrice: 100 });
// assert.deepEqual(positions["alice"], { side: "short", qty: 3, avgPrice: 100 });

// console.log("step 3 tests passed");

// // Test 1: deposit
// reset();
// deposit("a", 1000);
// assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });

// // Test 2: withdraw
// reset();
// deposit("a", 1000);
// withdraw("a", 400);
// assert.equal(getBalance("a").available, 600);
// assert.throws(() => withdraw("a", 700), /insufficient/);

// // Test 3: placing an order locks money
// reset();
// deposit("a", 1000);
// placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 });
// assert.deepEqual(getBalance("a"), { available: 500, locked: 500 });

// // Test 4: can't afford it, so nothing changes
// reset();
// deposit("a", 1000);
// assert.throws(() => placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 20 }), /insufficient/);
// assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });
// assert.equal(bids.length, 0);

// // Test 5: cancel gives the money back, and only the owner can cancel
// reset();
// deposit("a", 1000);
// placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 });
// assert.throws(() => cancelOrder("1", "b"), /not your order/);
// cancelOrder("1", "a");
// assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });
// assert.equal(bids.length, 0);
// assert.throws(() => cancelOrder("1", "a"), /not found/);

// // Test 6: partly filled order, cancel releases ONLY the unfilled part
// reset();
// deposit("alice", 1000);
// deposit("bob", 1000);
// placeOrder({ id: "1", userId: "alice", side: "ask", price: 100, qty: 3 }); // alice locks 300
// placeOrder({ id: "2", userId: "bob", side: "bid", price: 100, qty: 5 });   // bob locks 500, 3 fill, 2 wait
// cancelOrder("2", "bob");                                                    // releases 2 * 100 = 200
// assert.deepEqual(getBalance("bob"), { available: 700, locked: 300 });
// assert.deepEqual(getBalance("alice"), { available: 700, locked: 300 });

// // Test 7: withdraw can't touch locked money
// reset();
// deposit("a", 1000);
// placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 });
// assert.throws(() => withdraw("a", 600), /insufficient/);
// withdraw("a", 500);
// assert.equal(getBalance("a").available, 0);

// console.log("step 2 tests passed");


// // Step 1 tests (now with deposits)

// // Test 1: no match, the order waits
// reset();
// deposit("a", 10000);
// assert.deepEqual(placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 }), []);
// assert.equal(bids.length, 1);

// // Test 2: full match at the waiting order's price
// reset();
// deposit("a", 10000);
// deposit("b", 10000);
// placeOrder({ id: "1", userId: "a", side: "ask", price: 100, qty: 5 });
// const fills = placeOrder({ id: "2", userId: "b", side: "bid", price: 105, qty: 5 });
// assert.deepEqual(fills, [{ makerOrderId: "1", takerOrderId: "2", price: 100, qty: 5 }]);
// assert.equal(asks.length, 0);

// // Test 3: partial fill, the leftover waits
// reset();
// deposit("a", 10000);
// deposit("b", 10000);
// placeOrder({ id: "1", userId: "a", side: "ask", price: 100, qty: 3 });
// placeOrder({ id: "2", userId: "b", side: "bid", price: 100, qty: 5 });
// assert.equal(asks.length, 0);
// assert.equal(bids.length, 1);
// assert.equal(bids[0]!.qty, 2);

// // Test 4: cheapest first, then oldest first
// reset();
// for (const u of ["a", "b", "c", "d"]) deposit(u, 10000);
// placeOrder({ id: "1", userId: "a", side: "ask", price: 101, qty: 1 });
// placeOrder({ id: "2", userId: "b", side: "ask", price: 100, qty: 1 });
// placeOrder({ id: "3", userId: "c", side: "ask", price: 100, qty: 1 });
// const f = placeOrder({ id: "4", userId: "d", side: "bid", price: 101, qty: 2 });
// assert.deepEqual(f.map((x) => x.makerOrderId), ["2", "3"]);

// console.log("step 1 tests passed");




import assert from "node:assert/strict";

type Order = {
    id: string;
    userId: string;
    side: "bid" | "ask"; // bid = buy, ask = sell
    price: number;
    qty: number;
    leverage?: number; // NEW (Step 4). missing = 1x
};

type Fill = {
    makerOrderId: string;
    takerOrderId: string;
    price: number;
    qty: number;
};

type Position = { side: "long" | "short"; qty: number; avgPrice: number };

const bids: Order[] = [];
const asks: Order[] = [];
const balances: Record<string, { available: number; locked: number }> = {};
const positions: Record<string, Position> = {};
const realizedPnl: Record<string, number> = {};
const margins: Record<string, number> = {}; // NEW: margin locked behind each user's position
let insuranceFund = 0; // NEW: pays for losses bigger than a user's margin

function getBalance(userId: string) {
    let b = balances[userId];
    if (!b) {
        b = { available: 0, locked: 0 };
        balances[userId] = b;
    }
    return b;
}

function deposit(userId: string, amount: number) {
    if (amount <= 0) throw new Error("amount must be > 0");
    getBalance(userId).available += amount;
}

function withdraw(userId: string, amount: number) {
    const b = getBalance(userId);
    if (amount > b.available) throw new Error("insufficient balance");
    b.available -= amount;
}

function cancelOrder(orderId: string, userId: string) {
    const list = bids.some((o) => o.id === orderId) ? bids : asks;
    const index = list.findIndex((o) => o.id === orderId);
    if (index === -1) throw new Error("order not found");

    const order = list[index]!;
    if (order.userId !== userId) throw new Error("not your order");

    list.splice(index, 1);

    const cost = (order.price * order.qty) / (order.leverage ?? 1); // CHANGED: divide by leverage
    const bal = getBalance(userId);
    bal.available += cost;
    bal.locked -= cost;
}

function applyFill(userId: string, side: "bid" | "ask", price: number, qty: number, margin = 0) {
    const direction = side === "bid" ? "long" : "short";
    const pos = positions[userId];

    // no position yet: open one
    if (!pos) {
        positions[userId] = { side: direction, qty, avgPrice: price };
        margins[userId] = margin;
        return;
    }

    // same direction: grow
    if (pos.side === direction) {
        pos.avgPrice = (pos.avgPrice * pos.qty + price * qty) / (pos.qty + qty);
        pos.qty += qty;
        margins[userId] = (margins[userId] ?? 0) + margin;
        return;
    }

    // opposite direction: close (part of) the position
    const closeQty = Math.min(qty, pos.qty);
    const pnl = pos.side === "long" ? (price - pos.avgPrice) * closeQty : (pos.avgPrice - price) * closeQty;
    realizedPnl[userId] = (realizedPnl[userId] ?? 0) + pnl;

    // NEW: money moves. margin comes back from `locked`, and the pnl is added or subtracted
    const marginReleased = ((margins[userId] ?? 0) * closeQty) / pos.qty; // share of the position's margin
    const closeMargin = (margin * closeQty) / qty; // share of THIS order's margin that did the closing
    const released = marginReleased + closeMargin;
    const bal = getBalance(userId);
    bal.available += released + pnl;
    bal.locked -= released;
    margins[userId] = (margins[userId] ?? 0) - marginReleased;

    pos.qty -= closeQty;
    if (pos.qty === 0) {
        delete positions[userId];
        delete margins[userId];
    }

    // flip: leftover opens a new position the other way
    const leftover = qty - closeQty;
    if (leftover > 0) {
        positions[userId] = { side: direction, qty: leftover, avgPrice: price };
        margins[userId] = margin - closeMargin;
    }
}

function unrealizedPnl(userId: string, markPrice: number): number {
    const pos = positions[userId];
    if (!pos) return 0;
    return pos.side === "long" ? (markPrice - pos.avgPrice) * pos.qty : (pos.avgPrice - markPrice) * pos.qty;
}

// NEW: the price at which the position's margin is completely used up
function liquidationPrice(userId: string): number | null {
    const pos = positions[userId];
    if (!pos) return null;
    const marginPerUnit = (margins[userId] ?? 0) / pos.qty;
    return pos.side === "long" ? pos.avgPrice - marginPerUnit : pos.avgPrice + marginPerUnit;
}

// NEW: force-close a position at the mark price
function liquidate(userId: string, markPrice: number) {
    if (!positions[userId]) return;

    // 1. cancel the user's waiting orders (this frees the money they locked)
    for (const o of [...bids, ...asks]) {
        if (o.userId === userId) cancelOrder(o.id, userId);
    }

    // 2. settle the position
    const margin = margins[userId] ?? 0;
    const pnl = unrealizedPnl(userId, markPrice);
    const equity = margin + pnl; // what the position is still worth

    const bal = getBalance(userId);
    bal.locked -= margin;
    if (equity > 0) {
        bal.available += equity; // user keeps what is left
    } else {
        insuranceFund += equity; // loss bigger than the margin: the fund pays the difference (equity is negative)
    }

    realizedPnl[userId] = (realizedPnl[userId] ?? 0) + pnl;
    delete positions[userId];
    delete margins[userId];
}

// NEW: call this whenever a new mark price arrives. returns who got liquidated
function checkLiquidations(markPrice: number): string[] {
    const liquidated: string[] = [];
    for (const userId of Object.keys(positions)) {
        const pos = positions[userId]!;
        const liq = liquidationPrice(userId)!;
        const hit = pos.side === "long" ? markPrice <= liq : markPrice >= liq;
        if (hit) {
            liquidate(userId, markPrice);
            liquidated.push(userId);
        }
    }
    return liquidated;
}

function placeOrder(order: Order): Fill[] {
    const leverage = order.leverage ?? 1; // NEW
    if (leverage < 1 || leverage > 100) throw new Error("invalid leverage"); // NEW

    const cost = (order.price * order.qty) / leverage; // CHANGED: only 1/leverage is locked
    const bal = getBalance(order.userId);
    if (bal.available < cost) {
        throw new Error("insufficient balance");
    }
    bal.available -= cost;
    bal.locked += cost;

    const fills: Fill[] = [];
    const isBuy = order.side === "bid";
    const waiting = isBuy ? asks : bids;
    let remaining = order.qty;

    while (remaining > 0 && waiting.length > 0) {
        const best = waiting[0]!;

        const priceOk = isBuy ? best.price <= order.price : best.price >= order.price;
        if (!priceOk) break;

        const tradeQty = Math.min(remaining, best.qty);
        fills.push({ makerOrderId: best.id, takerOrderId: order.id, price: best.price, qty: tradeQty });

        // CHANGED: pass the margin each side had locked for this slice of the trade
        applyFill(best.userId, best.side, best.price, tradeQty, (best.price * tradeQty) / (best.leverage ?? 1));
        applyFill(order.userId, order.side, best.price, tradeQty, (order.price * tradeQty) / leverage);

        remaining -= tradeQty;
        best.qty -= tradeQty;
        if (best.qty === 0) waiting.shift();
    }

    if (remaining > 0) {
        const rest = { ...order, qty: remaining };
        if (isBuy) {
            bids.push(rest);
            bids.sort((x, y) => y.price - x.price);
        } else {
            asks.push(rest);
            asks.sort((x, y) => x.price - y.price);
        }
    }
    return fills;
}

function reset() {
    bids.length = 0;
    asks.length = 0;
    for (const k of Object.keys(balances)) delete balances[k];
    for (const k of Object.keys(positions)) delete positions[k];
    for (const k of Object.keys(realizedPnl)) delete realizedPnl[k];
    for (const k of Object.keys(margins)) delete margins[k]; // NEW
    insuranceFund = 0; // NEW
}

/* ---------------- Step 1 tests ---------------- */
{
    reset();
    deposit("a", 10000);
    assert.deepEqual(placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 }), []);
    assert.equal(bids.length, 1);

    reset();
    deposit("a", 10000);
    deposit("b", 10000);
    placeOrder({ id: "1", userId: "a", side: "ask", price: 100, qty: 5 });
    const fills = placeOrder({ id: "2", userId: "b", side: "bid", price: 105, qty: 5 });
    assert.deepEqual(fills, [{ makerOrderId: "1", takerOrderId: "2", price: 100, qty: 5 }]);
    assert.equal(asks.length, 0);

    reset();
    deposit("a", 10000);
    deposit("b", 10000);
    placeOrder({ id: "1", userId: "a", side: "ask", price: 100, qty: 3 });
    placeOrder({ id: "2", userId: "b", side: "bid", price: 100, qty: 5 });
    assert.equal(asks.length, 0);
    assert.equal(bids.length, 1);
    assert.equal(bids[0]!.qty, 2);

    reset();
    for (const u of ["a", "b", "c", "d"]) deposit(u, 10000);
    placeOrder({ id: "1", userId: "a", side: "ask", price: 101, qty: 1 });
    placeOrder({ id: "2", userId: "b", side: "ask", price: 100, qty: 1 });
    placeOrder({ id: "3", userId: "c", side: "ask", price: 100, qty: 1 });
    const f = placeOrder({ id: "4", userId: "d", side: "bid", price: 101, qty: 2 });
    assert.deepEqual(f.map((x) => x.makerOrderId), ["2", "3"]);
    console.log("step 1 tests passed");
}

/* ---------------- Step 2 tests ---------------- */
{
    reset();
    deposit("a", 1000);
    assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });

    reset();
    deposit("a", 1000);
    withdraw("a", 400);
    assert.equal(getBalance("a").available, 600);
    assert.throws(() => withdraw("a", 700), /insufficient/);

    reset();
    deposit("a", 1000);
    placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 });
    assert.deepEqual(getBalance("a"), { available: 500, locked: 500 });

    reset();
    deposit("a", 1000);
    assert.throws(() => placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 20 }), /insufficient/);
    assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });
    assert.equal(bids.length, 0);

    reset();
    deposit("a", 1000);
    placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 });
    assert.throws(() => cancelOrder("1", "b"), /not your order/);
    cancelOrder("1", "a");
    assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });
    assert.equal(bids.length, 0);
    assert.throws(() => cancelOrder("1", "a"), /not found/);

    reset();
    deposit("alice", 1000);
    deposit("bob", 1000);
    placeOrder({ id: "1", userId: "alice", side: "ask", price: 100, qty: 3 });
    placeOrder({ id: "2", userId: "bob", side: "bid", price: 100, qty: 5 });
    cancelOrder("2", "bob");
    assert.deepEqual(getBalance("bob"), { available: 700, locked: 300 });
    assert.deepEqual(getBalance("alice"), { available: 700, locked: 300 });

    reset();
    deposit("a", 1000);
    placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 });
    assert.throws(() => withdraw("a", 600), /insufficient/);
    withdraw("a", 500);
    assert.equal(getBalance("a").available, 0);
    console.log("step 2 tests passed");
}

/* ---------------- Step 3 tests ---------------- */
{
    reset();
    applyFill("a", "bid", 100, 2);
    assert.deepEqual(positions["a"], { side: "long", qty: 2, avgPrice: 100 });

    reset();
    applyFill("a", "ask", 100, 3);
    assert.deepEqual(positions["a"], { side: "short", qty: 3, avgPrice: 100 });

    reset();
    applyFill("a", "bid", 100, 2);
    applyFill("a", "bid", 110, 2);
    assert.deepEqual(positions["a"], { side: "long", qty: 4, avgPrice: 105 });

    reset();
    applyFill("a", "bid", 100, 4);
    applyFill("a", "ask", 110, 1);
    assert.deepEqual(positions["a"], { side: "long", qty: 3, avgPrice: 100 });
    assert.equal(realizedPnl["a"], 10);

    reset();
    applyFill("a", "bid", 100, 2);
    applyFill("a", "ask", 90, 2);
    assert.equal(positions["a"], undefined);
    assert.equal(realizedPnl["a"], -20);

    reset();
    applyFill("a", "ask", 100, 2);
    applyFill("a", "bid", 90, 1);
    assert.deepEqual(positions["a"], { side: "short", qty: 1, avgPrice: 100 });
    assert.equal(realizedPnl["a"], 10);

    reset();
    applyFill("a", "bid", 100, 2);
    applyFill("a", "ask", 110, 5);
    assert.equal(realizedPnl["a"], 20);
    assert.deepEqual(positions["a"], { side: "short", qty: 3, avgPrice: 110 });

    reset();
    assert.equal(unrealizedPnl("a", 105), 0);
    applyFill("a", "bid", 100, 2);
    assert.equal(unrealizedPnl("a", 105), 10);
    reset();
    applyFill("a", "ask", 100, 2);
    assert.equal(unrealizedPnl("a", 105), -10);

    reset();
    deposit("alice", 10000);
    deposit("bob", 10000);
    placeOrder({ id: "1", userId: "alice", side: "ask", price: 100, qty: 3 });
    placeOrder({ id: "2", userId: "bob", side: "bid", price: 105, qty: 3 });
    assert.deepEqual(positions["bob"], { side: "long", qty: 3, avgPrice: 100 });
    assert.deepEqual(positions["alice"], { side: "short", qty: 3, avgPrice: 100 });
    console.log("step 3 tests passed");
}

/* ---------------- Step 4 tests ---------------- */
// helper: alice shorts and bob goes long, 1 unit at 100, both with leverage 10 (margin 10 each)
function openPair(qty = 1) {
    reset();
    deposit("alice", 1000);
    deposit("bob", 1000);
    placeOrder({ id: "a1", userId: "alice", side: "ask", price: 100, qty, leverage: 10 });
    placeOrder({ id: "b1", userId: "bob", side: "bid", price: 100, qty, leverage: 10 });
}

{
    // 1: leverage locks only 1/leverage of the cost
    reset();
    deposit("a", 1000);
    placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5, leverage: 10 });
    assert.deepEqual(getBalance("a"), { available: 950, locked: 50 });

    // 2: invalid leverage is rejected and nothing changes
    reset();
    deposit("a", 1000);
    assert.throws(() => placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 1, leverage: 0 }), /leverage/);
    assert.throws(() => placeOrder({ id: "2", userId: "a", side: "bid", price: 100, qty: 1, leverage: 101 }), /leverage/);
    assert.deepEqual(getBalance("a"), { available: 1000, locked: 0 });

    // 3: leverage lets you afford a bigger order
    reset();
    deposit("a", 100);
    assert.throws(() => placeOrder({ id: "1", userId: "a", side: "bid", price: 100, qty: 5 }), /insufficient/);
    placeOrder({ id: "2", userId: "a", side: "bid", price: 100, qty: 5, leverage: 10 });
    assert.deepEqual(getBalance("a"), { available: 50, locked: 50 });

    // 4: after a trade the margin stays locked behind the position
    openPair();
    assert.deepEqual(getBalance("bob"), { available: 990, locked: 10 });
    assert.deepEqual(getBalance("alice"), { available: 990, locked: 10 });
    assert.equal(margins["bob"], 10);

    // 5: liquidation prices
    openPair();
    assert.equal(liquidationPrice("bob"), 90); // long: 100 - 10
    assert.equal(liquidationPrice("alice"), 110); // short: 100 + 10
    assert.equal(liquidationPrice("nobody"), null);

    // 6: closing at a profit gives back margin + profit
    openPair();
    applyFill("bob", "ask", 110, 1);
    assert.deepEqual(getBalance("bob"), { available: 1010, locked: 0 });
    assert.equal(positions["bob"], undefined);
    assert.equal(margins["bob"], undefined);

    // 7: closing half releases half the margin
    openPair(2); // margin 20 each
    applyFill("bob", "ask", 110, 1);
    assert.deepEqual(getBalance("bob"), { available: 1000, locked: 10 }); // 980 + 10 margin + 10 profit
    assert.equal(margins["bob"], 10);

    // 8: liquidation triggers at the liquidation price, not before
    openPair();
    assert.deepEqual(checkLiquidations(95), []);
    assert.deepEqual(checkLiquidations(90), ["bob"]);
    assert.equal(positions["bob"], undefined);
    assert.deepEqual(getBalance("bob"), { available: 990, locked: 0 });
    assert.ok(positions["alice"]); // alice is fine

    // 9: a loss bigger than the margin is paid by the insurance fund, and no money is created
    openPair();
    assert.deepEqual(checkLiquidations(80), ["bob"]);
    assert.equal(insuranceFund, -10);
    applyFill("alice", "bid", 80, 1); // alice closes her short and collects her profit
    assert.deepEqual(getBalance("alice"), { available: 1020, locked: 0 });
    const total = getBalance("alice").available + getBalance("alice").locked + getBalance("bob").available + getBalance("bob").locked + insuranceFund;
    assert.equal(total, 2000);

    // 10: liquidation cancels the user's waiting orders
    openPair();
    placeOrder({ id: "b2", userId: "bob", side: "bid", price: 50, qty: 1, leverage: 10 }); // locks 5
    assert.deepEqual(getBalance("bob"), { available: 985, locked: 15 });
    checkLiquidations(80);
    assert.equal(bids.length, 0);
    assert.deepEqual(getBalance("bob"), { available: 990, locked: 0 });

    // 11: shorts get liquidated when the price goes UP
    openPair();
    assert.deepEqual(checkLiquidations(105), []);
    assert.deepEqual(checkLiquidations(110), ["alice"]);
    assert.deepEqual(getBalance("alice"), { available: 990, locked: 0 });

    console.log("step 4 tests passed");
}