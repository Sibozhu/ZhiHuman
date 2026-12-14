const $=q=>document.querySelector(q);
let report, selected;
function node(parent,tag,text=""){
  const el=document.createElement(tag);
  el.textContent=text;
  parent.append(el);
  return el;
}
function chart(selector,items){
  const target=$(selector);
  target.replaceChildren();
  if (!items.length) return node(target,"p","还没有收到统计批次");
  const max=Math.max(1,...items.map(([,a,b])=>a+b));
  for(const [label,a,b] of items){
    const row=node(target,"div");
    row.className="bar";
    node(row,"span",label);
    const track=node(row,"div");
    for(const value of [a,b]) node(track,"i").style.width=(100*value/max)+"%";
    node(row,"span",a+b);
    if(selector==="#trend") row.title="主动 "+a+" · 自动 "+b;
  }
}
function render(){
  if(!report) return;
  const from=$("#from").value,to=$("#to").value;
  $("#data").hidden=true;
  if(from && to && from>to) return $("#status").textContent="结束日期应晚于或等于起始日期。";
  const include=d=>(!from||d.date>=from)&&(!to||d.date<=to);
  const days=report.days.filter(include), samples=report.samples.filter(include);
  const sum=k=>days.reduce((a,d)=>a+d[k],0);
  const total=Object.fromEntries(Object.keys(report.total).map(k=>[k,sum(k)]));
  selected={timezone:"UTC",total,days,samples};
  const s=report.status;
  $("#status").textContent="UTC 收件日 · "+total.batches+" 批　"+(s ?
    "当前小时窗口入库尝试 "+s.attempts+"/100　启动以来拒绝 "+s.rejected+" 次，服务错误 "+s.errors+" 次" : "网关运行状态不可用");
  $("#metrics").replaceChildren();
  const share=total.detections?Math.round(total.automatic*100/total.detections)+"%":"—";
  for(const [label,n] of [["完成检测",total.detections],["检测字数",total.chars],["活跃设备日",total.activeDays],["自动检测占比",share]])
    node(node($("#metrics"),"article",label),"b",n.toLocaleString());
  chart("#trend",days.slice().reverse().map(d=>[d.date,d.manual,d.automatic]));
  chart("#scores",Array.from({length:5},(_,i)=>{
    const lo=i*20,hi=i===4?100:lo+19;
    let n=0;
    for(let k=lo;k<=hi;k++) n+=total["score"+k];
    return [lo+"–"+hi+"%",n,0];
  }));
  $("#count").textContent=samples.length+" 条";
  $("#empty").hidden=!!samples.length;
  const labels={answer:"知乎回答",article:"知乎文章",bili:"B 站视频",movie:"豆瓣影评",book:"豆瓣书评",music:"豆瓣乐评",www:"豆瓣长评",
    clicked:"点击链接",expanded:"从折叠到展开",unknown:"未知",detail:"详情页",collapsed:"折叠"};
  $("tbody").replaceChildren();
  for(const x of samples.sort((a,b)=>b.date.localeCompare(a.date))){
    const row=node($("tbody"),"tr");
    for(const v of [x.date,labels[x.type],x.id,x.topic,x.score+"%",x.likes??"未知",labels[x.action]]) node(row,"td",v);
  }
  $("#data").hidden=false;
}
async function refresh(){
  try{
    const res=await fetch("/admin/report",{cache:"no-store"});
    if (!res.ok) throw Error();
    report=await res.json();
    render();
  }catch{
    report=null;
    $("#data").hidden=true;
    $("#status").textContent="无法读取统计，请检查本机模拟器和登录状态后刷新。";
  }
}
function download(ext,body){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([body]));
  a.download="zhihuman-"+(ext==="csv"?"days":"private")+"."+ext;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
$("#json").onclick=()=>download("json",JSON.stringify(selected,null,2));
$("#csv").onclick=()=>{
  const keys=["date",...Object.keys(selected.total)];
  download("csv",[keys.join(","),...selected.days.map(d=>keys.map(k=>d[k]).join(","))].join("\r\n"));
};
$("#from").onchange=$("#to").onchange=render;
$("#refresh").onclick=refresh;
refresh();
