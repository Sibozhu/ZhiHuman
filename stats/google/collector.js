// Apps Script V8. The anonymous deployment has no private read or administrative route.
const DAY = 86400000;
const iso = t => new Date(t).toISOString().slice(0,10);
const int = n => ({integerValue:String(n)});
const number = (doc,key) => Number(doc?.fields[key]?.integerValue || 0);
const json = obj => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
function hash(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text)).replace(/=+$/,"");
}
function validate(batch) {
  if (!batch || Object.keys(batch).sort().join()!=="activeDays,chars,detections,id,install,manual,schema,scores") return false;
  const uuid = s => typeof s==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);
  const uint = v => Number.isSafeInteger(v) && v>=0;
  const {id,install,schema,detections:n,manual,activeDays,chars,scores}=batch;
  return schema===4 && uuid(id) && uuid(install) && id!==install &&
    uint(n) && n>=5 && n<=5000 && uint(manual) && manual<=n &&
    uint(activeDays) && activeDays<=Math.min(366,n) &&
    uint(chars) && chars>=n && chars<=Math.min(n*200000,50000000) &&
    Array.isArray(scores) && scores.length===101 && scores.every(uint) && scores.reduce((a,b)=>a+b,0)===n;
}
function doPost(e) {
  try {
    if (!e?.postData || e.postData.length>2048) return json({error:"size"});
    const b=JSON.parse(e.postData.contents);
    if (!validate(b)) return json({error:"invalid"});
    const lock=LockService.getScriptLock();
    if (!lock.tryLock(5000)) return json({error:"busy"});
    try {
      const now=Date.now(), props=PropertiesService.getScriptProperties();
      const hour=String(Math.floor(now/3600000));
      const count=props.getProperty("hour")===hour?Number(props.getProperty("attempts")):0;
      if (count>=100) return json({error:"quota"});
      props.setProperties({hour,attempts:String(count+1)});
      return json(accept(b,now));
    } finally { lock.releaseLock(); }
  } catch (_) { return json({error:"unavailable"}); }
}
function accept(b,now) {
  const key=hash("installation:"+b.install);
  const receipt="pulseReceipts/"+b.id, limit="pulseLimits/"+key;
  const digest=hash(JSON.stringify([key,b.chars,b.activeDays,b.manual,b.detections,b.scores]));
  const old=fire("/"+receipt);
  if (old) return old.fields.digest.stringValue===digest?{id:b.id}:{error:"conflict"};
  const last=fire("/"+limit);
  if (number(last,"expires")>now) return {error:"limited"};
  const fields={batches:1,manual:b.manual,activeDays:b.activeDays,chars:b.chars,detections:b.detections};
  b.scores.forEach((v,i)=>{if(v) fields["score"+i]=v;});
  fire(":commit",{writes:[
    put(receipt,{digest:{stringValue:digest},expires:int(now+14*DAY)},null),
    put(limit,{expires:int(now+DAY)},last),
    {transform:{document:ROOT+"/pulseDays/"+iso(now),fieldTransforms:Object.entries(fields)
      .map(([fieldPath,n])=>({fieldPath,increment:int(n)}))}}
  ]});
  return {id:b.id};
}
function maintain() { rollup_(); publishSummary(); }
function rollup_() {
  const now=Date.now();
  for(const collectionId of ["pulseReceipts","pulseLimits"]){
    const rows=fire(":runQuery",{structuredQuery:{from:[{collectionId}],limit:200,
      where:{fieldFilter:{field:{fieldPath:"expires"},op:"LESS_THAN_OR_EQUAL",value:int(now)}}}});
    const writes=rows.filter(r=>r.document).map(({document:d})=>({delete:d.name,currentDocument:{updateTime:d.updateTime}}));
    if(writes.length) fire(":commit",{writes});
  }
  const prior=fire("/pulseState/totals"), until=iso(now-900000);
  const start=prior?.fields.until.stringValue || "0000";
  if(start>=until) return;
  const bound=d=>({values:[{referenceValue:ROOT+"/pulseDays/"+d}],before:true});
  const rows=fire(":runQuery",{structuredQuery:{from:[{collectionId:"pulseDays"}],
    orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],startAt:bound(start),endAt:bound(until)}});
  const totals={};
  for(const key of ["detections","chars","activeDays","batches"]){
    totals[key]=number(prior,key)+rows.reduce((n,r)=>n+number(r.document,key),0);
  }
  if (totals.batches-number(prior,"batches")<20) return;
  const fields={until:{stringValue:until}};
  for (const key in totals) fields[key]=int(totals[key]);
  fire(":commit",{writes:[put("pulseState/totals",fields,prior)]});
}
function setup() {
  maintain();
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==="maintain"))
    ScriptApp.newTrigger("maintain").timeBased().everyHours(1).create();
}
function doGet() {
  try {
    const cache=CacheService.getScriptCache();
    const saved=cache.get("public");
    if(saved) return json(JSON.parse(saved));
    const doc=fire("/pulseState/totals");
    const result=doc?{until:doc.fields.until.stringValue,chars:number(doc,"chars"),
      detections:number(doc,"detections"),activeDays:number(doc,"activeDays")}:{};
    cache.put("public",JSON.stringify(result),1800);
    return json(result);
  } catch (_) { return json({}); }
}
