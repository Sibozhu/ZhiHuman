import { pathToFileURL } from "node:url";
import { validSample } from "../src/sample.js";
export async function report(project="demo-zhihuman",from="0000-01-01",to="9999-12-31",details=false) {
  if (!/^demo-[a-z0-9-]+$/.test(project)) throw Error("Invalid demo");
  const root="projects/"+project+"/databases/(default)/documents";
  const boundary=(day,before)=>({values:[{referenceValue:root+"/pulseDays/"+day}],before});
  const response=await fetch("http://127.0.0.1:8755/v1/"+root+":runQuery",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer owner","Content-Type":"application/json"},
    body:JSON.stringify({structuredQuery:{from:[{collectionId:"pulseDays"}],
      orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],
      startAt:boundary(from,true),endAt:boundary(to,false)}})
  }).catch(()=>{throw Error("无法连接本机 Firestore 模拟器（127.0.0.1:8755）。请在运行 start.sh 的电脑上另开终端查询。");});
  if (!response.ok) throw Error("本机查询失败，HTTP "+response.status);
  const rows=await response.json();
  const scores=Array.from({length:101},(_,i)=>"score"+i);
  const fields=["batches","detections","manual","automatic","chars","activeDays",...scores];
  const days=[];
  const total=Object.fromEntries(fields.map(k=>[k,0]));
  for(const row of rows) {
    if (row.error) throw Error("模拟器返回查询错误");
    if (!row.document) continue;
    const {name,fields:data}=row.document;
    const d={date:date(name.split("/").at(-1))};
    for(const k of fields) {
      d[k]=k==="automatic" ? d.detections-d.manual : Number(data[k]?.integerValue ?? (k.startsWith("score")?0:NaN));
      if(!Number.isSafeInteger(d[k]) || d[k]<0) throw Error(d.date+" 的 "+k+" 字段无效");
      total[k]+=d[k];
    }
    if(scores.reduce((n,k)=>n+d[k],0)!==d.detections) throw Error(d.date+" 的分数计数不一致");
    days.push(d);
  }
  const samples=[];
  if (details) {
    const r=await fetch("http://127.0.0.1:8755/v1/"+root+":runQuery",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer owner","Content-Type":"application/json"},
      body:JSON.stringify({structuredQuery:{from:[{collectionId:"pulseDetails"}]}})
    });
    if (!r.ok) throw Error("明细查询失败");
    for (const row of await r.json()) {
      if (row.error) throw Error("明细查询失败");
      if (!row.document) continue;
      const data=row.document.fields, day=date(data.day.stringValue);
      const sample=JSON.parse(data.sample.stringValue);
      if (day>=from && day<=to && validSample(sample)) samples.push({date:day,...sample});
    }
  }
  return {days,total,samples};
}
// Read-only local trial report. No cloud credentials or access to IP limits/receipts.
import { writeFile } from "node:fs/promises";
const usage = `node stats/report.mjs [--csv | --json] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--out FILE]
按 UTC 收件日期查询，包含起止日。默认显示全部合计和最近 7 个有数据的日期。
--csv 和 --json 包含每日 0 至 100 分的计数。--out 写入新文件，不覆盖已有文件。`;
function date(s) {
  if (!/^\d{4}-\d\d-\d\d$/.test(s) || !Number.isFinite(Date.parse(s)) ||
      new Date(s).toISOString().slice(0,10)!==s) throw Error("日期无效，请使用 YYYY-MM-DD");
  return s;
}
async function main(args) {
  let from="0000-01-01", to="9999-12-31", format="", out;
  while(args.length) {
    const flag=args.shift();
    if (flag==="--help") return console.log(usage);
    if (flag==="--from") from=date(args.shift());
    else if (flag==="--to") to=date(args.shift());
    else if (flag==="--out" && args[0] && !args[0].startsWith("--")) out=args.shift();
    else if (!format && ["--csv","--json"].includes(flag)) format=flag;
    else throw Error(usage);
  }
  if (from>to) throw Error("起始日期不得晚于结束日期");
  const {days,total}=await report(undefined,from,to);
  const fields=Object.keys(total);
  let text;
  if(format==="--json") text=JSON.stringify({timezone:"UTC",total,days},null,2);
  else if(format==="--csv") {
    const cols=["date",...fields];
    text=[cols.join(","),...days.map(d=>cols.map(k=>d[k]).join(","))].join("\r\n");
  } else if(!days.length) text="模拟器已连接，所选日期没有收到统计批次。";
  else {
    const summary=d=>d.detections+" 次（主动 "+d.manual+" / 自动 "+d.automatic+"） · "+d.chars+" 字 · "+d.activeDays+" 活跃设备日 · "+d.batches+" 批";
    text=["人乎 · 本机试运行 · UTC 收件日期","合计  "+summary(total),
      ...days.slice(-7).map(d=>d.date+"  "+summary(d))].join("\n");
  }
  if(out) {
    await writeFile(out,text+"\n",{flag:"wx",mode:0o600});
    console.error("已导出 "+days.length+" 天的数据至 "+out);
  } else console.log(text);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch(err=>{
  console.error(err.code==="EEXIST"?"目标文件已存在，请换一个文件名。":err.message);
  process.exitCode=1;
});
