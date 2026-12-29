import type { toEngine } from "commons";
import {createClient} from "redis"

const client = createClient();
client.connect()

const subscriber = createClient();
subscriber.connect()

const BACKEND_CONSUMER_GROUP = "backend-" + Math.random();
client.xGroupCreate("to   backend",BACKEND_CONSUMER_GROUP,"$",{
   MKSTREAM:true
})

const loopbackResolves =     new Map<string, () => void>();

export function loopback(message:toEngine){
 return new Promise<void>(async(     resolve, reject) => {
    const loopBackId = Math.random().toString();
    await client.xAdd("engine"  ,"*",{loopBackId,...message})
    loopbackResolves.set(loopBackId, resolve);
    setTimeout(() => {
      const resolver = loopbackResolves.get(loopBackId);
      if( resolver ){
         reject();
         loopbackResolves.delete(loopBackId)
      }
    }, 10000);
 })
}

async function main(){
   while(1){
      const response = await subscriber.xReadGroup(BACKEND_CONSUMER_GROUP, BACKEND_CONSUMER_GROUP,[{
      key:'to-backend',
      id:">"
   }],{
      BLOCK:0,
      COUNT:1
   })
   if(!response){
         return
      }
   const message:{
      loopBackId:string
   }=response[0]?.messages[0].message;

   loopbackResolves.get(message.loopBackId)?.();
   loopbackResolves.delete(message.loopBackId);
}
}

main()