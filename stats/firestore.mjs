import { createHash } from "node:crypto";
const DAY = 86400000;
const date = t => new Date(t).toISOString().slice(0,10);
const integer = value => ({integerValue:String(value)});
const number = (d,k) => Number(d?.fields[k]?.integerValue || 0);
const precondition = d => d ? {updateTime:d.updateTime} : {exists:false};
const sumKeys = ["detections","chars","activeDays","manual","batches"];

export function firestore({token, emulator, project, now=Date.now}) {
  if (emulator && (!/^127\.0\.0\.1:\d+$/.test(emulator) || !project.startsWith("demo-"))) throw Error("Unsafe emulator target");
  const root = "projects/"+project+"/databases/(default)/documents";
  const base = (emulator ? "http://"+emulator : "https://firestore.googleapis.com")+"/v1/";
  async function call(path,body) {
    const res = await fetch(base+root+path,{method:body ? "POST":"GET",redirect:"error",
      headers:{Authorization:"Bearer "+(emulator ? "owner" : await token()),"Content-Type":"application/json"},
      body:body && JSON.stringify(body),signal:AbortSignal.timeout(6000)});
    if (!body && res.status===404) return null;
    if (!res.ok) throw Object.assign(Error("Firestore HTTP "+res.status),{status:res.status});
    return res.json();
  }
  const put = (path,fields,d) => ({update:{name:root+path,fields}, currentDocument:precondition(d)});
  const get = path => call("/"+path);
  async function accept(x,key) {
    if (x.samples && !emulator) throw Error("Details are local only");
    const hash = createHash("sha256").update(JSON.stringify([x.id,x.chars,x.activeDays,x.manual,x.detections,x.scores,x.samples])).digest("hex");
    const receipt = "pulseReceipts/"+x.id, ip = "pulseLimits/"+key;
    const check = d => d.fields.hash.stringValue===hash ? 200 : 409;
    const [old,limit] = await Promise.all([get(receipt), get(ip)]);
    if (old) return check(old);
    const t = now();
    if (limit && number(limit,"expires")>t) return 429;
    const totals = {...x,batches:1};
    const counters = Object.fromEntries(sumKeys.map(k=>[k,totals[k]]));
    x.scores.forEach((n,i)=>{if (n) counters["score"+i]=n;});
    const writes = [
      put("/"+receipt,{hash:{stringValue:hash},expires:integer(t+14*DAY)},null),
      put("/"+ip,{expires:integer(t+DAY)},limit),
      {transform:{document:root+"/pulseDays/"+date(t),fieldTransforms:Object.entries(counters)
        .map(([fieldPath,n])=>({fieldPath,increment:integer(n)}))}}
    ];
    // Keep detailed observations out of the public counter and out of IP records.
    for (const item of x.samples ?? []) {
      const id=createHash("sha256").update(x.id+"|"+item.type+"|"+item.id).digest("hex");
      writes.push(put("/pulseDetails/"+id,{day:{stringValue:date(t)},sample:{stringValue:JSON.stringify(item)}},null));
    }
    try { await call(":commit",{writes}); return 201; }
    catch(err) {
      if (![400,409].includes(err.status)) throw err;
      const prior = await get(receipt);
      if (prior) return check(prior);
      if (number(await get(ip),"expires")>t) return 429;
      throw err;
    }
  }
  async function clean() {
    for (const collectionId of ["pulseLimits","pulseReceipts"]) {
      const rows = await call(":runQuery",{structuredQuery:{from:[{collectionId}],limit:200,
        where:{fieldFilter:{field:{fieldPath:"expires"},op:"LESS_THAN_OR_EQUAL",value:integer(now())}}}});
      const writes = rows.filter(r=>r.document).map(({document:d})=>({delete:d.name,currentDocument:precondition(d)}));
      if (writes.length) await call(":commit",{writes});
    }
  }
  // Advance a private cursor only when at least 20 new batches cover closed days.
  async function rollup() {
    const prior = await get("pulseState/totals");
    const until = date(now()-15*60000);
    const start = prior?.fields.until.stringValue || "0000";
    if (start>=until) return;
    const boundary = id => ({values:[{referenceValue:root+"/pulseDays/"+id}],before:true});
    const rows = await call(":runQuery",{structuredQuery:{from:[{collectionId:"pulseDays"}],
      orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],
      startAt:boundary(start),endAt:boundary(until)}});
    const counts = Object.fromEntries(sumKeys.map(k=>[k,number(prior,k)]));
    for (const {document:d} of rows) if (d) for (const k of sumKeys) counts[k]+=number(d,k);
    if (counts.batches-number(prior,"batches")<20) return;
    const fields = Object.fromEntries(sumKeys.map(k=>[k,integer(counts[k])]));
    fields.until={stringValue:until};
    await call(":commit",{writes:[put("/pulseState/totals",fields,prior)]});
  }
  async function snapshot() {
    const d = await get("pulseState/totals");
    return d && {until:d.fields.until.stringValue,detections:number(d,"detections"),
      chars:number(d,"chars"),activeDays:number(d,"activeDays")};
  }
  return {accept, clean, rollup, snapshot};
}
