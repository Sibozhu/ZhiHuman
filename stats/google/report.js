function report() {
  const rows=fire(":runQuery",{structuredQuery:{from:[{collectionId:"pulseDays"}],
    orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],startAt:{values:[{referenceValue:ROOT+"/pulseDays/"+new Date(Date.now()-365*86400000).toISOString().slice(0,10)}],before:true},limit:366}});
  const keys=["detections","chars","manual","automatic","batches","activeDays",
    ...Array.from({length:101},(_,i)=>"score"+i)];
  const days=[], total={};
  keys.forEach(k=>total[k]=0);
  for(const row of rows) {
    if (row.error) throw Error("Query failed");
    const d=row.document;
    if(!d) continue;
    const day={date:d.name.split("/").pop()};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day.date)) throw Error("Invalid date");
    for(const k of keys) {
      const value=k==="automatic"?day.detections-day.manual:Number(d.fields[k]?.integerValue || 0);
      if(!Number.isSafeInteger(value) || value<0) throw Error("Invalid count");
      day[k]=value;
      total[k]+=value;
    }
    days.push(day);
  }
  return {days,total,samples:[]};
}
function publishSummary() {
  if (!TARGET.url) return;
  const {days}=report();
  const payload=JSON.stringify({time:Date.now(),days:days.map(d=>Object.fromEntries(Object.entries(d).filter(([,n])=>n!==0)))});
  const mac=Utilities.computeHmacSha256Signature(payload,TARGET.key).map(v=>("0"+(v&255).toString(16)).slice(-2)).join("");
  const res=UrlFetchApp.fetch(TARGET.url,{method:"post",contentType:"text/plain",payload:JSON.stringify({payload,mac}),muteHttpExceptions:true});
  if(res.getResponseCode()!==200 || !JSON.parse(res.getContentText()).ok) throw Error("Snapshot sync unavailable");
}
