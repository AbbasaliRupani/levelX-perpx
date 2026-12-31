import { createClient } from "redis";

const REPLY_STREAM = "to-backend:" + crypto.randomUUID();
const TIMEOUT_MS = 10_000;

const writer = createClient();
const reader = createClient();

export type Engine_reply= {status : string; reason?:string; [key:string]:unknown};
export class Engine_timeout extends Error{}

const waiting = new Map<string,(reply:Engine_reply)=>void>();

export function loopback(message:Record <string,string>):Promise<Engine_reply>{
   const loopback_id = crypto.randomUUID();

   return new Promise((resolve,reject)=>{
      const timer = setTimeout(() => {
         waiting.delete(loopback_id);
         reject(new Engine_timeout());
      }, TIMEOUT_MS);

      waiting.set(loopback_id,(reply)=>{
         clearTimeout(timer);
         resolve(reply);
      });

      writer.xAdd("engine", "*", {...message,loopback_id,reply_to:REPLY_STREAM})
      .catch((err)=>{
         clearTimeout(timer);
         waiting.delete(loopback_id);
         reject(err);
      }) ;
   });
}

async function read_replies(){
   let last_id="$";
   while(true){
      const response= await reader.xRead([{key:REPLY_STREAM,id:last_id}],{BLOCK:0});
      const entries = response?.[0]?.messages??[];

      for (const entry of entries){
         last_id = entry.id;

         const id = entry.message.loopback_id;
         if(!id) continue;

         const deliver = waiting.get(id);
         if(!deliver) continue;

         waiting.delete(id);
         deliver(JSON.parse(entry.message.payload ?? "{}"));
      }
   }
}

export async function start_loopback() {
   writer.on("error",console.error);
   reader.on("error",console.error);
   await writer.connect();
   await reader.connect();
   read_replies();


   
}















// import { createClient } from "redis";


// const INSTANCE_ID = crypto.randomUUID();
// const REPLY_STREAM = "to-backend" + INSTANCE_ID;
// const TIMEOUT_MS = 10_000;

// const writer = createClient();
// const reader = createClient();

// writer.on("error",(err)=>console.error("redis writer error:", err));
// reader.on("error",(err)=>console.error("redis reader error:",err));

// export type Engine_reply = {status:string; reason?:string; [key:string]:unknown};

// export class Engine_timeout extends Error {}

// type Pending ={
//    resolve:(reply:Engine_reply)=>void;
//    reject:(err:Error)=>void;
//    timer: ReturnType<typeof setTimeout>;
// };

// const pending = new Map<string,Pending>();

// export async function loopback(message:Record<string,string|undefined>):Promise<Engine_reply> {
//    const loopback_id = crypto.randomUUID();

//    const reply = new Promise<Engine_reply>((resolve,reject)=>{
//       const timer = setTimeout(()=>{
//          pending.delete(loopback_id);
//          reject(new Engine_timeout(`engine did not reply in time for loopback_id: ${loopback_id}`));
//       },TIMEOUT_MS);
//       pending.set(loopback_id,{resolve,reject,timer});
//    });

//    const fields: Record<string,string> = {loopback_id, reply_to: REPLY_STREAM};
//    for(const [key,value] of Object.entries(message)) {
//       if (value !== undefined) fields[key]=value;
//    }

//    try{
//       await writer.xAdd("engine","*",fields);
//    }catch(err){
//       const waiting = pending.get(loopback_id);
//       if(waiting){
//          clearTimeout(waiting.timer);
//          pending.delete(loopback_id)
//       }
//       throw err;
//    }
//    return reply;
// }

// async function read_replies(){
//    let last_id = "$";
//    while(true){
//       const response = await reader.xRead([{key:REPLY_STREAM,id:last_id}],{BLOCK:0});
//       for (const stream of response ?? []){
//          for(const entry of stream.messages){
//             last_id = entry.id;
//             const waiting = pending.get(entry.message.loopback_id ?? "");
//             if (!waiting) continue;
//             clearTimeout(waiting.timer);
//             pending.delete(entry.message.loopback_id!);
//             waiting.resolve(JSON.parse(entry.message.payload ?? "{}"));
//          }
//       }
//    }
// }

// export async function start_loopback() {
//    await writer.connect();
//    await reader.connect();
//    read_replies;
// }













// import type { toEngine } from "commons";
// import {createClient} from "redis"

// const client = createClient();
// client.connect()

// const subscriber = createClient();
// subscriber.connect()

// const BACKEND_CONSUMER_GROUP = "backend-" + Math.random();
// client.xGroupCreate("to   backend",BACKEND_CONSUMER_GROUP,"$",{
//    MKSTREAM:true
// })

// const loopbackResolves =     new Map<string, () => void>();

// export function loopback(message:toEngine){
//  return new Promise<void>(async(     resolve, reject) => {
//     const loopBackId = Math.random().toString();
//     await client.xAdd("engine"  ,"*",{loopBackId,...message})
//     loopbackResolves.set(loopBackId, resolve);
//     setTimeout(() => {
//       const resolver = loopbackResolves.get(loopBackId);
//       if( resolver ){
//          reject();
//          loopbackResolves.delete(loopBackId)
//       }
//     }, 10000);
//  })
// }

// async function main(){
//    while(1){
//       const response = await subscriber.xReadGroup(BACKEND_CONSUMER_GROUP, BACKEND_CONSUMER_GROUP,[{
//       key:'to-backend',
//       id:">"
//    }],{
//       BLOCK:0,
//       COUNT:1
//    })
//    if(!response){
//          return
//       }
//    const message:{
//       loopBackId:string
//    }=response[0]?.messages[0].message;

//    loopbackResolves.get(message.loopBackId)?.();
//    loopbackResolves.delete(message.loopBackId);
// }
// }

// main()