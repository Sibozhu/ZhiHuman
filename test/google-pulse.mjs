import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {createHash,randomUUID} from "node:crypto";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {outbox, SHARE,QUEUE,SAMPLE,DAY} from "../src/community.js";
import {googleEndpoint} from "../scripts/pulse-endpoint.mjs";
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:8755");
const project="demo-google-"+randomUUID().slice(0,8);
let time=Date.now();
const props={},mem=new Map();
const globals={Date:class extends Date{static now(){return time;}},
  Utilities:{DigestAlgorithm:{SHA_256:"sha256"},computeDigest:(alg,text)=>createHash(alg).update(text).digest(),base64EncodeWebSafe:b=>b.toString("base64url")},
  ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
  ScriptApp:{getOAuthToken:()=>"owner"},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperties:v=>Object.assign(props,v)})},
  CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},
  UrlFetchApp:{fetch(url,opts){
    assert.ok(url.startsWith("https://firestore.googleapis.com/v1/projects/"+project+"/"));
    const args=["-sS","--noproxy","*","-w","%{http_code}","-H","Authorization: Bearer owner","-H","Content-Type: application/json"];
    if(opts.payload) args.push("-d",opts.payload);
    const response=execFileSync("curl",[...args,url.replace("https://firestore.googleapis.com","http://127.0.0.1:8755")],{encoding:"utf8"});
    if(response.endsWith("400")) console.error(response.slice(0,500));
    return {getResponseCode:()=>Number(response.slice(-3)),getContentText:()=>response.slice(0,-3)};
  }}};
function script(role,fn){
  const code=readFileSync("release/google-test/"+role+"/Code.js","utf8").replace("zhihuman-516315",project);
  return runInNewContext(code+"\n("+fn+")",{...globals});
}
const api=script("collector","{doPost,doGet,maintain}"), admin=script("collector","report");
const submit=b=>{const text=JSON.stringify(b);return api.doPost({postData:{contents:text,length:text.length}});};
globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
mem.set(SHARE,"1");mem.set(SAMPLE,"1");
let body;
const sender=outbox(googleEndpoint("AKfycb"+"x".repeat(45)),async(url,opts)=>{
  assert.equal(opts.redirect,"follow");
  assert.equal(opts.credentials,"omit");
  body=JSON.parse(opts.body);
  assert.equal(body.samples,undefined);
  return Response.json(submit(body));
},()=>time);
for(let i=0;i<5;i++)sender.add(230,70);
sender.observe({type:"movie",id:"12345",action:"expanded",topic:"影视",score:70,likes:null});
time+=2*DAY;
await sender.flush();
assert.equal(JSON.parse(mem.get(QUEUE)).confirmed,time);
assert.equal(submit(body).id,body.id);
assert.equal(submit({...body,id:randomUUID()}).error,"limited");
assert.equal(submit({...body,samples:[]}).error,"invalid");
assert.equal(submit({...body,site:"example.org"}).error,"invalid");
assert.equal(admin().total.detections,5);
assert.equal(api.doGet().detections,undefined);
for(let i=1;i<20;i++){
  const v={...body,id:randomUUID(),install:randomUUID()};
  assert.equal(submit(v).id,v.id);
}
time+=DAY+3600000;
api.maintain();
assert.equal(admin().total.score70,100);
assert.equal(api.doGet().detections,100);
assert.deepEqual(Object.keys(api.doGet()).sort(),["activeDays","chars","detections","until"]);
console.log("Cloud client → Apps Script V8 simulation → real Firestore emulator → administrator and public totals passed.");
