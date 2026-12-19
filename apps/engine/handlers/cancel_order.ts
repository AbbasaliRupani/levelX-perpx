import { cancel_order } from "../cancel";
import { release } from "../settlement";
import { orderbooks } from "../state";

export type Cancel_order_msg ={
    order_id :string;
    user_id:string;
    market_id:string
};

export type Cancel_order_handle_result =
| {status:"ok";order_id:string;released:string}
| {status:"error"; reason:"market_not_found" | "not_found"| "not_owner"};

export function handle_cancel_order(msg:Cancel_order_msg):Cancel_order_handle_result{
    const book = orderbooks.get(msg.market_id);
    if(!book){
        return {status:"error",reason:"market_not_found"}
    }
    const result = cancel_order(book,msg.order_id,msg.user_id);
    if(!result.ok){
        return {status:"error",reason:result.reason}
    }
    const released = release(msg.order_id);
    return {status:"ok",order_id:msg.order_id,released:released.toString()}
}