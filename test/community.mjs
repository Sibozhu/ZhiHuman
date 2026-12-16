// The loopback trial (PULSE_TEST=1): the daily counts against a local gateway. It has no post records.
import assert from "node:assert/strict";
globalThis.__PULSE_TEST__ = true;
const { outbox, DAY, SHARE, QUEUE, POSTS, sharing, posting, MIN_DETECTIONS } = await import("../src/community.js");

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
  assert.deepEqual([SHARE,QUEUE],["share-counts-v3","outbox-v3"]);
  mem.set(SHARE,"0");
  assert.ok(!sharing());
  client.add(555,10);
  assert.equal(mem.has(QUEUE),false);
  mem.delete(SHARE);
  assert.ok(sharing(), "on until switched off");
  for (const score of [0,10,99,100]) client.add(200,score);
  // The first batch half an hour after the first counted detection, not sooner.
  assert.equal(JSON.parse(mem.get(QUEUE)).next-time,30*60000);
  time += 30*60000-1;
  await client.flush();
  assert.equal(calls.length,0);
  time += 2*DAY-30*60000+1;
  client.add(400,10,true);
  // Post records belong to the cloud collector only: here the switch does nothing and nothing is kept.
  mem.set(POSTS,"1");
  assert.equal(posting(),false);
  client.post({p:"zhihu",t:"answer",id:"12345",s:10,c:400,scope:"full",where:"list",fp:"ab".repeat(12),day:Math.floor(time/DAY)},{v:"0.23.0",model:"m",th:[0.5,0.4,0.8]});
  client.act("zhihu:answer:12345","expanded");
  assert.equal(JSON.parse(mem.get(QUEUE)).pending.posts,undefined);
  await assert.rejects(client.flush(),/lost ack/);
  const x=JSON.parse(calls[0]);
  time+=DAY-1;
  client.add(400,40);
  time++;
  await client.flush();
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
  assert.deepEqual([x.schema,x.chars,x.activeDays,x.manual,x.scores[10],x.scores[100],x.posts,x.builds],[3,1200,2,1,2,1,undefined,undefined]);
  assert.equal(JSON.parse(mem.get(QUEUE)).pending.detections,1);
  mem.set(SHARE,"0"); await client.flush();
  assert.equal(mem.has(QUEUE),false);
}

// Four consecutive reporting windows, including host restarts and competing wakeups.
mem.clear();
mem.set(SHARE,"1");
const delivered=[],delays=[];
const ack=async (_url,{body})=>{
  const batch=JSON.parse(body);
  delivered.push(batch);
  return Response.json({id:batch.id});
};
// A batch holds five detections at least, the collector's minimum.
assert.equal(MIN_DETECTIONS,5);
for(let i=0;i<4;i++){
  const client=outbox("local",ack,now);
  for(let j=0;j<5;j++) client.add(300,35);
  const deadline=JSON.parse(mem.get(QUEUE)).next;
  time=deadline-1;
  await client.flush();
  assert.equal(delivered.length,i);
  const restored=outbox("local",ack,now);
  time++;
  await Promise.all([restored.flush(),restored.flush()]);
  assert.equal(delivered.length,i+1);
  assert.equal(delivered[i].detections,5);
  // The next window opens a day and a random part of six hours after a delivery, never at a fixed hour.
  delays.push(JSON.parse(mem.get(QUEUE)).next-time);
}
assert.equal(new Set(delivered.map(b=>b.id)).size,4);
assert.ok(delays.every(d=>d>=DAY+30000&&d<=DAY+6*3600000),String(delays));
assert.ok(new Set(delays).size>1,"not the same delay every day: "+delays);
// The ends of the range: never sooner than a day and half a minute (the collector takes one batch a day), never
// later than thirty hours.
for(const [r,expect] of [[0,DAY+30000],[1-2**-53,DAY+6*3600000-1]]){
  const random=Math.random;
  Math.random=()=>r;
  try{
    const client=outbox("local",ack,now);
    for(let j=0;j<5;j++) client.add(300,35);
    time=JSON.parse(mem.get(QUEUE)).next;
    await client.flush();
    assert.equal(JSON.parse(mem.get(QUEUE)).next-time,expect);
  }finally{Math.random=random;}
}
console.log("Four simulated daily windows, restart and duplicate wake-up checks passed.");
