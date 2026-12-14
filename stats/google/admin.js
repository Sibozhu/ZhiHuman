// No Google data scopes. Only authenticated, signed daily rollups may populate this cache.
function doPost(e) {
  const reply = obj => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  const hex = bytes => bytes.map(n => ("0"+(n&255).toString(16)).slice(-2)).join("");
  const equal = (a,b) => {
    if (typeof a!=="string" || a.length!==64 || b.length!==64) return false;
    let diff=0;
    for(let i=0;i<64;i++) diff|=a.charCodeAt(i)^b.charCodeAt(i);
    return diff===0;
  };
  try {
    if(!e?.postData || e.postData.length>240000 || !CONFIG.verifier) return reply({error:"invalid"});
    const body=JSON.parse(e.postData.contents);
    const store=PropertiesService.getScriptProperties();
    const lock=LockService.getScriptLock();
    if(!lock.tryLock(2000)) return reply({error:"busy"});
    try {
      const now=Date.now();
      if (typeof body.payload==="string") {
        const mac=hex(Utilities.computeHmacSha256Signature(body.payload,CONFIG.key));
        if(!equal(body.mac,mac)) return reply({error:"denied"});
        const data=JSON.parse(body.payload);
        if(!Number.isSafeInteger(data.time) || Math.abs(now-data.time)>300000 ||
           data.time<=Number(store.getProperty("time")) || !Array.isArray(data.days) || data.days.length>366)
          return reply({error:"invalid"});
        const parts=body.payload.match(/.{1,7900}/g);
        const writes={time:String(data.time),length:String(parts.length)};
        parts.forEach((v,i)=>writes["part"+i]=v);
        store.setProperties(writes);
        return reply({ok:true});
      }
      const windowKey=String(Math.floor(now/300000));
      const attempts=store.getProperty("window")===windowKey?Number(store.getProperty("failures")):0;
      if(attempts>=10) return reply({error:"limited"});
      if(typeof body.proof!=="string" || !/^[0-9a-f]{64}$/.test(body.proof) ||
          !equal(hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,body.proof)),CONFIG.verifier)){
        store.setProperties({window:windowKey,failures:String(attempts+1)});
        return reply({error:"denied"});
      }
      const n=Number(store.getProperty("length"));
      if(!n) return reply({waiting:true});
      const values=store.getProperties();
      return reply(JSON.parse(Array.from({length:n},(_,i)=>values["part"+i]).join("")));
    } finally { lock.releaseLock(); }
  } catch (_) { return reply({error:"unavailable"}); }
}
