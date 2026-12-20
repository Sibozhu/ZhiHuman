import { ext } from "./ext.js";
import { sharing, posting, accelerated, standalone, dueAt, QUEUE, POST_QUEUE, MIN_DETECTIONS, platformSharing, unreachable, LIMITS } from "./community.js";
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
// No raw queue or browser strings in the report. Treat persisted data as untrusted.
const yes=v=>v===true?"开":v===false?"关":"未知";
const label=(table,k)=>typeof k==="string" && Object.hasOwn(table,k)?table[k]:"未知";
const range=(v,min,max)=>Number.isSafeInteger(v) && v>=min && v<=max;
function requestLine(q,at) {
  const t=q.transport;
  if (!t || typeof t!=="object") return "最近请求 暂无记录";
  const via=label({relay:"签名汇总",early:"签名提前",direct:"直连"},t.via);
  const fields=["最近请求 "+stamp(t.at),via];
  if (range(t.tries,1,1000)) fields.push("第 "+t.tries+" 次尝试");
  if (range(t.http,100,599)) fields.push("HTTP "+t.http);
  if (range(t.ms,0,600000)) fields.push(t.ms+" ms");
  if (t.failure) fields.push(label({timeout:"请求超时",parse:"回执解析失败",incomplete:"响应中断",transport:"请求未完成"},t.failure));
  if (q.lastReply==="pending" && at-t.at>120000) fields.push("超时仍无确认，可能曾中断");
  return fields.join(" · ");
}
function runtimeLines(r,nav) {
  const online=nav?.onLine===false?"离线":nav?.onLine===true?"在线提示，未探测服务":"未知";
  let model=r.pausing?"暂停中":r.modelBusy?"准备或下载中":r.modelReady?"文件就绪":"未就绪";
  if (r.modelBusy && Number.isFinite(r.progress) && r.progress>=0 && r.progress<=1) model+=" "+Math.floor(100*r.progress)+"%";
  const engine=r.backend==="webgpu"?"WebGPU"+(r.half?" FP16":" FP32"):
    r.backend==="wasm"?"WASM"+(range(r.threads,1,128)?" × "+r.threads:""):"侧栏未加载";
  const load=Number.isFinite(r.loadMs)&&r.loadMs>=0&&r.loadMs<=600000?" · 加载 "+Math.round(r.loadMs)+" ms":"";
  const fallback=r.forceCpu?" · 已退至 CPU":r.noHalf?" · 已停用半精度":"";
  return ["网络 "+online+" · 省流 "+yes(nav?.connection?.saveData),
    "模型 "+model+" · "+engine+load+fallback+(r.scoring?" · 侧栏检测中":""),
    "后台检测 "+yes(r.feedBg)+" · 自动标记 知乎"+yes(r.zhihu)+" / B 站"+yes(r.bili)+" / 豆瓣"+yes(r.douban),
    ...(r.bili && range(r.biliGaps,0,10)?["B 站自动标记权限 "+(r.biliGaps?"待补 "+r.biliGaps+" 项":"完整")]:[])];
}
function alarmLine(alarm,expected,at) {
  const plan=Number.isFinite(expected)?"预计 "+stamp(expected):"无待唤醒批次";
  if (alarm===undefined) return plan+" · 浏览器唤醒时间不可读";
  if (!Number.isFinite(alarm)) return plan+(Number.isFinite(expected)?" · 暂未查到浏览器唤醒任务":" · 未安排唤醒");
  const delta=alarm-Math.max(expected,at);
  const diff=Number.isFinite(expected) && Math.abs(delta)>90000?
    " · 比预计"+(delta>0?"晚":"早")+Math.round(Math.abs(delta)/60000)+" 分钟":"";
  return plan+" · 浏览器已排至 "+stamp(alarm)+diff;
}
// Read only the existing extension alarm. Do not schedule, wake the model,
// flush the outbox, access tabs or probe either endpoint on the user's click.
async function readAlarm(){
  let timer;
  try {
    if (!ext?.alarms?.get) return undefined;
    return await Promise.race([
      ext.alarms.get("pulse-due").then(a=>a?.scheduledTime==null?null:Math.round(a.scheduledTime)),
      new Promise(resolve=>{timer=setTimeout(resolve,200);})
    ]);
  } catch {return undefined;}
  finally {clearTimeout(timer);}
}


function read(key){
  try {
    const raw=localStorage.getItem(key);
    if (raw===null) return {};
    const q=JSON.parse(raw);
    return q && q.pending && typeof q.pending==="object" && !Array.isArray(q.pending) &&
      Number.isFinite(q.next) ? q : {broken:true};
  }
  catch { return {broken:true}; }
}
function earlyState(q,at,due) {
  if (!accelerated()) return "已保留旧版关闭选择";
  if (q.batch) return q.regularAt?"等待常规时段确认原批次":"等待上一批确认";
  if (!q.confirmed) return "等待首批常规回执";
  if (q.pending?.posts?.length) return "旧版帖子仍待迁移，等常规回传";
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
export function reportText(extension,model,at=Date.now(),runtime,alarm){
  const on=sharing(), enabled=posting();
  const q=on?read(QUEUE):{}, p=enabled?read(POST_QUEUE):{};
  const planned=on && !q.broken?dueAt(q,at):null;
  const plannedPost=enabled && !p.broken?postDeadline(p):null;
  const expected=planned==null?plannedPost:plannedPost==null?planned:Math.min(planned,plannedPost);
  const client=reportingClient(globalThis.navigator);
  const rows=["人乎 · 回传诊断（北京时间） "+stamp(at),
    "插件 "+version(extension)+" · 目标模型 "+version(model)+" · "+({chrome:"Chrome",edge:"Edge",firefox:"Firefox"}[client]??"其他浏览器"),
    ...(runtime?runtimeLines(runtime,globalThis.navigator):[]),
    "", "使用统计 · "+(on?"开启":firefoxConsent.counts()?"关闭":"未获 Firefox 授权")];
  if (on && q.broken) rows.push("本机统计队列无法读取");
  else if (on) {
    const n=count(q.pending?.detections), due=planned;
    const confirmed=q.lastSuccess??(q.lastReply==="conflict"?null:q.confirmed);
    const dated=Array.isArray(q.pending?.daily)?q.pending.daily.slice(0,8).reduce((sum,row)=>sum+count(row?.[1]),0):0;
    const versioned=Array.isArray(q.pending?.versions)?q.pending.versions.slice(0,4).reduce((sum,row)=>sum+count(row?.count),0):0;
    const first=!q.confirmed && !q.batch;
    const ordinary=q.confirmed>at-24*HOUR?"已用":"未用";
    const extra=q.extraUntil>at?"已用":q.suppressed?"本轮暂停":!accelerated() || !q.earlyAvailable?"未获准":"未用";
    rows.push("待发 "+n+" 次 · 待确认 "+count(q.batch?.detections)+" 次",
      "待发中可分日 "+Math.min(n,dated)+" 次 · 可分版本 "+Math.min(n,versioned)+" 次 · 分平台 "+yes(platformSharing()),
      "上次成功 "+stamp(confirmed)+(q.lastKind==="early"?"（提前）":confirmed?"（常规）":"")+
        (count(q.lastConfirmedCount)?" · "+count(q.lastConfirmedCount)+" 次":""),
      requestLine(q,at),
      "最近状态 "+reply(q)+(q.capped?" · 已达到本批上限":""),
      "提前回传 "+earlyState(q,at,due),
      "近 24 小时估计 · 常规"+ordinary+" · 提前"+extra,
      "下次"+(q.batch?"重试":due<q.next && due!=null?"提前":first?"首批":"常规")+" "+next(at,due)+
        (due==null && n<MIN_DETECTIONS?"，还差 "+(MIN_DETECTIONS-n)+" 次":""));
    if (q.batch) rows.push("待确认批次生成于 "+stamp(q.frozen)+(q.batch.schema===6?" · 旧版混合":""));
    if (unreachable(q)) rows.push("连续多批未收到回执，已降至每天重试");
    if (q.confirmed) rows.push("常规周期起点 "+stamp(q.confirmed)+" · 提前资格 "+yes(q.earlyAvailable));
    if (q.candidate && !q.suppressed && !q.batch) rows.push("合并等待至 "+stamp(q.candidate)+" · 最小间隔至 "+stamp(q.confirmed+2*HOUR));
    if (q.extraUntil>at) rows.push("提前名额冷却至 "+stamp(q.extraUntil));
    if (q.regularAt || due!=null && due<q.next) rows.push("常规时段 "+stamp(q.regularAt||q.next));
  }
  rows.push("", "帖子分享 · "+(enabled?standalone()?"独立开启":"沿用旧版授权": !firefoxConsent.posts()?"未获 Firefox 授权":"关闭"));
  if (enabled && p.broken) rows.push("本机帖子队列无法读取");
  else if (enabled) {
    rows.push("待发 "+nposts(p.pending)+" 条 · 待确认 "+nposts(p.batch)+" 条",
      "上次成功 "+stamp(p.lastSuccess)+(p.lastSuccess?" · 收到 "+count(p.receivedPosts)+" 条":""),
      requestLine(p,at),"最近状态 "+reply(p)+(nposts(p.pending)>=LIMITS.posts?" · 待发已满":""),"下次"+(p.batch?"重试 ":"发送 ")+next(at,postDeadline(p)));
    if (p.batch) rows.push("待确认批次生成于 "+stamp(p.frozen));
    if (nposts(q.pending)+nposts(q.batch)) rows.push("另有旧版待处理 "+(nposts(q.pending)+nposts(q.batch))+" 条");
  }
  if (on || enabled) rows.push("","后台调度",
    q.broken || p.broken ? "队列无法读取，不能核对唤醒时间" : alarmLine(alarm,expected,at));
  return rows.join("\n");
}

export function mountReport(extension,model,runtime) {
  const button=document.getElementById("report-copy"), status=document.getElementById("report-status");
  document.getElementById("report-diagnostics").hidden=false;
  let timer;
  button.onclick=async()=>{
    if (button.disabled) return;
    button.disabled=true;
    clearTimeout(timer);
    status.removeAttribute("data-failed");
    status.textContent="";
    let generated=false;
    try {
      const alarm=await readAlarm();
      const text=reportText(extension,model,Date.now(),runtime?.(),alarm);
      generated=true;
      await navigator.clipboard.writeText(text);
      status.textContent="已复制";
    } catch {
      status.setAttribute("data-failed","");
      status.textContent=generated?"未能复制，请检查剪贴板权限后重试。":"诊断生成失败，请重新打开侧栏。";
    } finally {
      button.disabled=false;
      timer=setTimeout(()=>{status.textContent="";},5000);
    }
  };
}
