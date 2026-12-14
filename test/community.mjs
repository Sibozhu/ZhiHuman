import assert from "node:assert/strict";
import { once } from "node:events";
import { outbox, DAY, BASIC, SHARE, DETAIL, READING, QUEUE, enabled, readingEvent } from "../src/community.js";
import { store, gateway } from "../stats/gateway.mjs";

const mem = new Map();
globalThis.localStorage = { getItem:k => mem.get(k), setItem:(k,v) => mem.set(k,v), removeItem:k => mem.delete(k) };
const repo = store(":memory:"), server = gateway(repo);
server.listen(0, "127.0.0.1");
await once(server,"listening");
try {
  const base = "http://127.0.0.1:" + server.address().port, url = base + "/v1/counts";
  let time = Date.now(), lost = true;
  const calls = [];
  const client = outbox(url, async (path,opts) => {
    calls.push(opts.body);
    const response = await fetch(path,opts);
    if (lost) { lost = false; throw Error("lost ack"); }
    return response;
  }, () => time);
  assert.ok(enabled(BASIC) && !enabled(SHARE) && !enabled(DETAIL));
  client.add(555,10); readingEvent("opened");
  assert.equal(mem.size,0);
  mem.set(DETAIL,"1"); readingEvent("opened");
  assert.equal(Object.values(JSON.parse(mem.get(READING)))[0].opened,1);
  mem.set(SHARE,"1");
  for (const score of [0,10,99,100]) client.add(200,score);
  time += 2*DAY;
  await client.flush();
  assert.equal(calls.length,0);
  client.add(400,10);
  await assert.rejects(client.flush(),/lost ack/);
  client.add(400,40);
  time += DAY;
  await client.flush();
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
  const x = JSON.parse(calls[0]);
  assert.deepEqual([x.chars,x.activeDays,x.scores[10],x.scores[100]],[1200,2,2,1]);
  assert.equal(JSON.parse(mem.get(QUEUE)).pending.detections,1);
  const post = data => fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}).then(r=>r.status);
  assert.equal(await post({...x, chars:1300}),409);
  for (const patch of [{url:"private"},{scores:[]},{detections:6},{chars:-1},{activeDays:6}])
    assert.equal(await post({...x,...patch}),400);
  assert.equal(await post({large:"x".repeat(3000)}),413);
  assert.equal(repo.snapshot(time).detections,5);
  assert.equal(repo.snapshot(time).scores,undefined);
  assert.equal((await fetch(base+"/community.json")).status,404);
  mem.delete(SHARE); await client.flush();
  assert.equal(mem.has(QUEUE), false);
  console.log("Community opt-in, local reading, HTTP validation, lost ack, daily totals and withdrawal passed.");
} finally { server.close(); repo.close(); }
