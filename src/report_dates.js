// Keep the start set by an earlier version or by the corresponding sharing
// switch. Late metadata cannot date a result produced before that start.
export const COUNT_TIME = "dated-counts-v1", POST_TIME = "dated-posts-v1";
export function allowedSince(key) {
  try { const t=Number(localStorage.getItem(key)); return Number.isSafeInteger(t)&&t>0?t:Infinity; }
  catch { return Infinity; }
}
// Reuse the corresponding dated permission. Upgrades never enable a disabled
// channel, grant a missing date permission, or date a legacy queued sample.
export const EVENT_DAYS = 120;
const bjMinute = ms => Math.floor(ms/60000)+480;
export const minuteDay = ms => Math.floor(bjMinute(ms)/1440);
export function addDated(p,ms) {
  if(!Number.isSafeInteger(ms)||ms<0)return;
  const m=bjMinute(ms), bins=p.dated??={};
  bins[m]=(bins[m]||0)+1;
}
export function restoreDated(p,days) {
  if(!days?.length)return;
  const bins=p.dated??={};
  for(const [d,rows] of days)for(const [i,n] of rows)bins[d*1440+i]=(bins[d*1440+i]||0)+n;
}
// Only new samples have a paired day. Never join two old histograms.
export function datedRows(p,now,daily,min=1,age=7) {
  const today=minuteDay(now), group=new Map();
  for(const [key,n] of Object.entries(p?.dated||{})){
    const m=Number(key),d=Math.floor(m/1440);
    if(!Number.isSafeInteger(m)||m<0||d<today-age||d>today||m>bjMinute(now)+5||
       !Number.isSafeInteger(n)||n<1)continue;
    if(!group.has(d))group.set(d,[]);
    group.get(d).push([m%1440,n]);
  }
  return [...group].sort(([a],[b])=>a-b).filter(([d,rows])=>{
    rows.sort(([a],[b])=>a-b);
    const count=rows.reduce((s,r)=>s+r[1],0);
    return count>=min&&(!daily||count<=daily.find(r=>r[0]===d)?.[1]);
  });
}
export function validDated(days, total, daily, minimum=1,age=7) {
  if(!Array.isArray(days)||!days.length||days.length>8||!Number.isSafeInteger(total))return false;
  let prev=-1,sum=0;
  for(const row of days){
    if(!Array.isArray(row)||row.length!==2)return false;
    const [d,slots]=row;
    if(!Number.isInteger(d)||d<=prev||d>1000000||d-days[0][0]>age||
       !Array.isArray(slots)||!slots.length||slots.length>1440)return false;
    let last=-1,count=0;
    for(const slot of slots){
      if(!Array.isArray(slot)||slot.length!==2)return false;
      const [i,n]=slot;
      if(!Number.isInteger(i)||i<=last||i>=1440||!Number.isSafeInteger(n)||n<1||(count+=n)>total)return false;
      last=i;
    }
    if(count<minimum||(daily&&!(count<=daily.find(r=>r[0]===d)?.[1]))||(sum+=count)>total)return false;
    prev=d;
  }
  return sum>=5;
}
