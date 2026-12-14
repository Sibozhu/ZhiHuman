import assert from "node:assert/strict";
import { outbox, DAY, SHARE, QUEUE, SAMPLE, sharing } from "../src/community.js";

const mem = new Map();
globalThis.localStorage = { getItem:k => mem.get(k), setItem:(k,v) => mem.set(k,v), removeItem:k => mem.delete(k) };
let time=Date.UTC(2026,0,1,12), lost=true;
const now=()=>time;
{
  const calls = [];
  const client = outbox("local", async (_, {body}) => {
    calls.push(body);
    if (lost) { lost = false; throw Error("lost ack"); }
    return Response.json({id:JSON.parse(body).id});
  }, now);
  assert.ok(!sharing());
  client.add(555,10);
  assert.equal(mem.size,0);
  mem.set(SHARE,"1");
  for (const score of [0,10,99,100]) client.add(200,score);
  time += 2*DAY;
  await client.flush();
  assert.equal(calls.length,0);
  client.add(400,10,true);
  const item={type:"answer",id:"12345",action:"collapsed",score:10,topic:"科技",likes:null};
  client.observe(item);
  assert.ok(!JSON.parse(mem.get(QUEUE)).pending.samples);
  mem.set(SAMPLE,"1");
  client.observe(item);
  client.observe({...item,action:"expanded",likes:0},true);
  client.observe({...item,id:"7",raw:"not allowed"});
  assert.deepEqual(JSON.parse(mem.get(QUEUE)).pending.samples,[{...item,action:"expanded",likes:0}]);
  await assert.rejects(client.flush(),/lost ack/);
  const x=JSON.parse(calls[0]);
  time+=DAY-1;
  client.add(400,40);
  time++;
  await client.flush();
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
  assert.deepEqual([x.chars,x.activeDays,x.manual,x.scores[10],x.scores[100]],[1200,2,1,2,1]);
  assert.equal(JSON.parse(mem.get(QUEUE)).pending.detections,1);
  mem.delete(SHARE); await client.flush();
  assert.equal(mem.has(QUEUE),false);
}

// Four consecutive reporting windows, including host restarts and competing wakeups.
mem.clear();
mem.set(SHARE,"1");
mem.set(SAMPLE,"1");
const delivered=[];
const ack=async (_url,{body})=>{
  const batch=JSON.parse(body);
  delivered.push(batch);
  return Response.json({id:batch.id});
};
for(let i=0;i<4;i++){
  const client=outbox("local",ack,now);
  for(let j=0;j<5;j++) client.add(300,35);
  client.observe({type:"movie",id:String(101+i),action:"expanded",topic:"影视",score:35,likes:null});
  const deadline=JSON.parse(mem.get(QUEUE)).next;
  time=deadline-1;
  await client.flush();
  assert.equal(delivered.length,i);
  const restored=outbox("local",ack,now);
  time++;
  await Promise.all([restored.flush(),restored.flush()]);
  assert.equal(delivered.length,i+1);
  assert.equal(delivered[i].samples[0].id,String(101+i));
  assert.equal(JSON.parse(mem.get(QUEUE)).next,time+DAY);
}
assert.equal(new Set(delivered.map(b=>b.id)).size,4);
console.log("Four simulated daily windows, automatic detail delivery, restart and duplicate wake-up checks passed.");
