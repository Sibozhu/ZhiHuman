import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { outbox, DAY, SHARE, QUEUE, SAMPLE, sharing } from "../src/community.js";
import { gateway } from "../stats/gateway.mjs";
import { firestore } from "../stats/firestore.mjs";

const mem = new Map();
globalThis.localStorage = { getItem:k => mem.get(k), setItem:(k,v) => mem.set(k,v), removeItem:k => mem.delete(k) };
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
let time=Date.UTC(2026,0,1,12), lost=true;
const now=()=>time;
const repo=emulator ? firestore({emulator, project:"demo-zh"+randomUUID().slice(0,8),now}) :
  {accept:async()=>lost ? 201 : 200};
const server = gateway(repo,{secret:"a".repeat(32),now});
server.listen(0, "127.0.0.1");
await once(server,"listening");
try {
  const base = "http://127.0.0.1:" + server.address().port, url = base + "/v1/counts";
  const calls = [];
  const client = outbox(url, async (path,opts) => {
    calls.push(opts.body);
    const response = await fetch(path,opts);
    if (lost) { assert.equal(response.status,201); lost = false; throw Error("lost ack"); }
    return response;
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
  const post = data => fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-Pulse-Peer":"192.0.2.99"},body:JSON.stringify(data)}).then(r=>r.status);
  time+=DAY-1;
  assert.equal(await post({...x,id:randomUUID()}),429);
  client.add(400,40);
  time++;
  await client.flush();
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
  assert.deepEqual([x.chars,x.activeDays,x.manual,x.scores[10],x.scores[100]],[1200,2,1,2,1]);
  assert.equal(JSON.parse(mem.get(QUEUE)).pending.detections,1);
  time+=60001;
  for (const patch of [{samples:[{...item,raw:"private"}]},{samples:[item,item]},{samples:[{...item,id:"https://private"}]},{url:"private"},{scores:[]},{detections:6},{manual:6},{chars:-1},{activeDays:6}])
    assert.equal(await post({...x,...patch}),400);
  assert.equal(await post({large:"x".repeat(3000)}),413);
  assert.equal((await fetch(base+"/community.json")).status,204);
  if (emulator) {
    assert.equal(await repo.accept({...x,chars:1400},"abc"),409);
    const concurrent=await Promise.all([0,1].map(()=>repo.accept({...x,id:randomUUID()},"abc")));
    assert.deepEqual(concurrent.sort(),[201,429]);
    for (let i=0;i<17;i++) assert.equal(await repo.accept({...x,id:randomUUID()},"key"+i),201);
    time+=DAY;
    await server.refresh();
    assert.equal(await repo.snapshot(),null);
    assert.equal(await repo.accept({...x,id:randomUUID()},"abc"),201);
    await server.refresh();
    assert.equal(await repo.snapshot(),null);
    time+=DAY;
    await server.refresh();
    await server.refresh();
    const actual=await (await fetch(base+"/community.json")).json();
    assert.deepEqual(actual,{until:"2026-01-06",detections:100,chars:24000,activeDays:40});
    console.log("Firestore atomic receipts, same IP race, rollover, retention and private/public split passed");
  }
  mem.delete(SHARE); await client.flush();
  assert.equal(mem.has(QUEUE), false);
  console.log("Community opt-in, HTTP validation, rolling limit, lost ack and withdrawal passed.");
} finally { server.close(); }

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
