// Internal-only counterfactuals. No site, score, identity or absolute event
// times. One histogram per regular cycle, then only aggregate results.
export const HOUR = 3600000;
const MINUTE = 60000;
export const thresholds = [30, 50, 80];
export const mergeDelay = () => (15 + Math.floor(Math.random()*16))*MINUTE;

// Keep timings beside, never inside, a batch. Hourly counts are enough to
// compare ACK delays. A terminal bin bounds storage even for offline clients.
const WEEK = 7*24;
export function track(q, now){
  if(!q.confirmed)return; // exclude the first upload from both comparisons
  const pending=q.waitingHours??={start:now,counts:{}};
  const h=Math.max(0,Math.floor((now-pending.start)/HOUR));
  if(h>WEEK){
    const passed=h-WEEK, next={};
    for(const [key,n] of Object.entries(pending.counts)){
      const age=Math.max(0,Number(key)-passed);
      next[age]=(next[age]||0)+n;
    }
    pending.counts=next;
    pending.start+=passed*HOUR;
  }
  const bin=Math.min(WEEK,h);
  pending.counts[bin]=(pending.counts[bin]||0)+1;
}

export function freezeTimings(q, enabled){
  if(!q.waitingHours)return;
  q.flightHours=q.waitingHours;
  delete q.waitingHours;
  q.flightHours.mode=enabled?"trial":"regular";
}

export function deferTimings(q){
  const b=q.flightHours;
  if(!b)return;
  if(q.waitingHours){
    const {start,counts}=q.waitingHours;
    for(const [hour,n] of Object.entries(counts)){
      const m=Math.max(0,Math.floor((start-b.start)/HOUR)+Number(hour));
      b.counts[m]=(b.counts[m]||0)+n;
    }
  }
  delete b.mode;
  q.waitingHours=b;
  delete q.flightHours;
}

export function countRequest(q){
  if(!q.flightHours)return;
  const rows=q.measured??={};
  const row=rows[q.flightHours.mode]??={requests:0,total:0,minutes:0,late:0,hours:{}};
  row.requests++;
}

export function closeTimings(q,now,expired=false){
  const b=q.flightHours;
  if(!b)return;
  delete q.flightHours;
  const row=q.measured[b.mode];
  for(const [hour,n] of Object.entries(b.counts)){
    // Approximate the bucket by its midpoint, except the first observation.
    const wait=expired ? Infinity : Math.max(0,(now-b.start)/HOUR-Number(hour)-(hour==="0"?0:0.5));
    const capped=Math.min(wait,24);
    const bin=Math.ceil(capped);
    row.hours[bin]=(row.hours[bin]||0)+n;
    row.minutes+=Math.round(capped*60)*n;
    row.total+=n;
    if(wait>=WEEK)row.late+=n;
  }
}

export function p95(row){
  let seen=0;
  for(const [h,n] of Object.entries(row.hours)){
    seen+=n;
    if(seen>=row.total*.95)return Number(h);
  }
}

// A client deadline cannot grant a server allowance. Re-check it on wake.
export function earlyDeadline(q, at) {
  if (!q.confirmed || !q.candidate || q.batch || q.suppressed) return null;
  const wake = Math.max(q.candidate, q.confirmed + 2*HOUR, q.extraUntil || 0);
  // The server's prior regular record lives for 24 h. A late browser
  // wakeup must not spend a second request just before the regular one.
  const last = Math.min(q.next - 2*HOUR, q.confirmed + 24*HOUR - MINUTE);
  return Math.max(wake, at) <= last ? wake : null;
}

export function observe(q, now) {
  if (!q.confirmed || q.batch && !q.regularAt) return;
  const w=q.studyWindow??={minutes:{},delay:mergeDelay()/MINUTE,priorUntil:q.extraUntil};
  const minute=Math.min(1800,Math.max(0,Math.floor((now-q.confirmed)/MINUTE)));
  w.minutes[minute]=(w.minutes[minute]||0)+1;
}

// Same input and jitter for each strategy. Latencies are capped at 24 h
// including unsent tails. This estimates queue time, not network latency.
export function finishWindow(q, now) {
  const w=q.studyWindow;
  if(!w || !q.confirmed || now<q.next || q.batch)return;
  delete q.studyWindow;
  const events=Object.entries(w.minutes).map(([m,n])=>[Number(m),n]);
  const total=events.reduce((s,[,n])=>s+n,0);
  if(w.excluded || total<5)return;
  const stats=q.study??={windows:0,detections:0,rows:{}};
  stats.windows++;
  stats.detections+=total;
  const end=Math.ceil((now-q.confirmed)/MINUTE);
  for(const threshold of [0,...thresholds]){
    const row=stats.rows[threshold]??={batches:0,early:0,minutes:0,tail:0};
    let count=0,cut=Infinity;
    for(const [m,n] of events){
      count+=n;
      if(threshold && count>=threshold){
        const due=Math.max(120,m+w.delay,Math.ceil(((w.priorUntil||0)-q.confirmed)/MINUTE));
        if(due<=Math.min(1439,Math.floor((q.next-q.confirmed)/MINUTE)-120))cut=due;
        break;
      }
    }
    const early=Number.isFinite(cut)?events.reduce((s,[m,n])=>s+(m<=cut?n:0),0):0;
    const tail=total-early;
    row.batches+=Number(early>0)+Number(tail>=5);
    row.early+=early;
    if(tail<5)row.tail+=tail;
    for(const [m,n] of events){
      const sent=m<=cut && early ? cut : tail>=5 ? end : Infinity;
      row.minutes+=Math.min(1440,Math.max(0,sent-m))*n;
    }
  }
}
