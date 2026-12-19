import { balances, order_margin } from "./state";

export function take_slice(order_id:string,fill_qty:bigint):bigint{
    const rec = order_margin.get(order_id);;
    if(!rec){
        throw new Error(`no margin record for order ${order_id}`);
    }
    let slice:bigint;
    if(fill_qty === rec.open_qty){
        slice = rec.margin;
    }else {
        slice = (rec.margin * fill_qty)/rec.open_qty;
    }

    rec.margin -= slice;
    rec.open_qty -=fill_qty;

    if(rec.open_qty === 0n){
        order_margin.delete(order_id)
    }
    return slice;
}

export function release(order_id:string):bigint{
    const rec =order_margin.get(order_id);
    if(!rec){
        return 0n
    }
    const balance = balances.get(rec.user_id);
    if(!balance){
        throw new Error(`no blance for user ${rec.user_id}`)
    }

    balance.locked -=rec.margin;
    balance.available += rec.margin;
    order_margin.delete(order_id);
    return rec.margin;
}