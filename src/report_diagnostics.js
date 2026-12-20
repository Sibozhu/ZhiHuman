import { sharing, posting, accelerated, standalone, dueAt, QUEUE, POST_QUEUE, MIN_DETECTIONS } from "./community.js";
import { postDeadline } from "./post_outbox.js";
import { reportingClient } from "./reporting-client.js";
import { firefoxConsent } from "./firefox-consent.js";
import { HOUR } from "./pulse_study.js";

// Only format bounded numbers and local labels. Neither queue, arbitrary
// strings (including server errors), nor an unparsed date reach the export.
const replies={
  ok:"已确认",pending:"正在发送或等待确认",defer:"提前批次已延后，等待常规回传",
  limited:"达到频率限制",quota:"服务配额不足",busy:"服务繁忙",network:"未收到有效回执",
  unavailable:"服务暂不可用",invalid:"服务不接受当前格式",size:"批次过大",
  expired:"上一批已过期",conflict:"同一批次已有不同内容，未重复计入"
};
const deferrals={
  deferOff:"服务暂未开启提前回传",deferBusy:"入口繁忙",deferHour:"入口小时额度已用完",deferDay:"入口日额度已用完",
  deferBudget:"接收端额度不足",deferWindow:"常规回执已失效",deferUsed:"提前名额已用",deferGap:"两批间隔不足"
};
const stamp=t=>Number.isSafeInteger(t) && t>0 && t<4102444800000 ?
  new Date(t+8*HOUR).toISOString().slice(0,16).replace("T"," ") : "暂无记录";
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000?n:0;
const nposts=b=>Array.isArray(b?.posts)?count(b.posts.length):0;
const version=s=>typeof s==="string" && /^\d{1,4}(\.\d{1,4}){1,3}$/.test(s)?s:"未知";
const reply=q=>typeof q?.lastReply==="string" && Object.hasOwn(replies,q.lastReply)?replies[q.lastReply]:"暂无记录";
const next=(at,t)=>!Number.isFinite(t)?"尚未安排":t<=at?"已到时间，等待浏览器唤醒":stamp(t);
function read(key){
  try { return JSON.parse(localStorage.getItem(key)) || {}; }
  catch { return {broken:true}; }
}
function earlyState(q,at,due) {
  if (!accelerated()) return "已保留旧版关闭选择";
  if (q.batch) return q.regularAt?"等待常规时段确认原批次":"等待上一批确认";
  if (!q.confirmed) return "等待首批常规回执";
  if (!q.earlyAvailable) return "常规回执未授予提前资格";
  if (q.lastReply==="defer" && typeof q.deferReason==="string" && Object.hasOwn(deferrals,q.deferReason))
    return deferrals[q.deferReason];
  if (q.suppressed) return q.lastReply==="defer"?"本轮已延后":"本轮名额已用";
  if (at>Math.min(q.next-2*HOUR,q.confirmed+24*HOUR-60000)) return "本轮窗口已结束";
  const n=count(q.pending?.detections);
  if (n<50) return "还差 "+(50-n)+" 次新检测";
  if (!q.candidate) return "待调度";
  if (due===q.next) return "本轮时间不足，等常规回传";
  if (at<q.extraUntil && due===q.extraUntil) return "提前名额冷却中";
  if (at<q.confirmed+2*HOUR) return "两批间隔未满 2 小时";
  return n>=150?"已达 150 次，优先发送":"已达 50 次，等待合并";
}
export function reportText(extension,model,at=Date.now()){
  const q=read(QUEUE), p=read(POST_QUEUE), on=sharing(), enabled=posting();
  const client=reportingClient(globalThis.navigator);
  const rows=["人乎 · 回传诊断（北京时间） "+stamp(at),
    "插件 "+version(extension)+" · 目标模型 "+version(model)+" · "+({chrome:"Chrome",edge:"Edge",firefox:"Firefox"}[client]??"其他浏览器"),
    "", "使用统计 · "+(on?"开启":firefoxConsent.counts()?"关闭":"未获 Firefox 授权")];
  if (on && q.broken) rows.push("本机统计队列无法读取");
  else if (on) {
    const n=count(q.pending?.detections), due=dueAt(q,at);
    const first=!q.confirmed && !q.batch;
    const ordinary=q.confirmed>at-24*HOUR?"已用":"未用";
    const extra=q.extraUntil>at?"已用":q.suppressed?"本轮暂停":!accelerated() || !q.earlyAvailable?"未获准":"未用";
    rows.push("待发 "+n+" 次 · 待确认 "+count(q.batch?.detections)+" 次",
      "上次成功 "+stamp(q.lastSuccess??q.confirmed)+(q.lastKind==="early"?"（提前）":q.confirmed?"（常规）":""),
      "最近状态 "+reply(q)+(q.capped?" · 已达到本批上限":""),
      "提前回传 "+earlyState(q,at,due),
      "近 24 小时估计 · 常规"+ordinary+" · 提前"+extra,
      "下次"+(q.batch?"重试":due<q.next && due!=null?"提前":first?"首批":"常规")+" "+next(at,due)+
        (due==null && n<MIN_DETECTIONS?"，还差 "+(MIN_DETECTIONS-n)+" 次":""));
    if (q.regularAt || due!=null && due<q.next) rows.push("常规时段 "+stamp(q.regularAt||q.next));
  }
  rows.push("", "帖子分享 · "+(enabled?standalone()?"独立开启":"沿用旧版授权": !firefoxConsent.posts()?"未获 Firefox 授权":"关闭"));
  if (enabled && p.broken) rows.push("本机帖子队列无法读取");
  else if (enabled) {
    rows.push("待发 "+nposts(p.pending)+" 条 · 待确认 "+nposts(p.batch)+" 条",
      "上次成功 "+stamp(p.lastSuccess)+(p.lastSuccess?" · 收到 "+count(p.receivedPosts)+" 条":""),
      "最近状态 "+reply(p),"下次"+(p.batch?"重试 ":"发送 ")+next(at,postDeadline(p)));
    if (nposts(q.pending)+nposts(q.batch)) rows.push("另有旧版待处理 "+(nposts(q.pending)+nposts(q.batch))+" 条");
  }
  return rows.join("\n");
}

export function mountReport(extension,model) {
  const get=id=>document.getElementById(id);
  const section=get("report-diagnostics"), text=get("report-preview"), status=get("report-status");
  section.hidden=false;
  let snapshot="";
  function refresh() {
    status.textContent="";
    text.value=snapshot=section.open?reportText(extension,model):"";
  }
  section.ontoggle=refresh;
  get("report-refresh").onclick=refresh;
  get("report-copy").onclick=async()=>{
    if (!snapshot || !section.open) return;
    try {
      await navigator.clipboard.writeText(snapshot);
      status.textContent="已复制，可粘贴给开发者。";
    } catch {
      text.value=snapshot;
      text.focus();
      text.select();
      status.textContent="已选中，请手动复制。";
    }
  };
  return refresh;
}
