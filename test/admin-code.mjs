import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {createHash,createHmac,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const props={},proof=randomBytes(32).toString("hex"),key=randomBytes(32).toString("hex");
const digest=s=>createHash("sha256").update(s).digest();
const sign=s=>createHmac("sha256",key).update(s).digest();
const send=runInNewContext(readFileSync("stats/google/admin.js","utf8")+"\ndoPost",{
  CONFIG:{key,verifier:digest(proof).toString("hex")},
  Utilities:{DigestAlgorithm:{SHA_256:"sha256"},computeDigest:(alg,s)=>[...digest(s)],computeHmacSha256Signature:s=>[...sign(s)]},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],getProperties:()=>props,setProperties:o=>Object.assign(props,o)})},
  ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})}
});
const post=data=>send({postData:{contents:JSON.stringify(data),length:JSON.stringify(data).length}});
assert.equal(post({proof}).waiting,true);
const payload=JSON.stringify({time:Date.now(),days:Array(366).fill({date:"2026-12-01",detections:50})});
const mac=sign(payload).toString("hex");
assert.equal(post({payload,mac:"x"}).error,"denied");
assert.equal(post({payload,mac}).ok,true);
assert.equal(post({payload,mac}).error,"invalid");
assert.equal(post({proof}).days.length,366);
for(let i=0;i<10;i++)assert.equal(post({proof:"a".repeat(64)}).error,"denied");
assert.equal(post({proof}).error,"limited");
console.log("Admin code, lockout, signed snapshot, chunking and replay tests passed");
