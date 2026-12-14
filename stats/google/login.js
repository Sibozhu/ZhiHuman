const $=q=>document.querySelector(q);
const form=$("form"), input=$("#code"), status=$("#status");
const show=(msg)=>{status.textContent=msg;};
let active,expiry;
function lock(){
  clearTimeout(expiry);
  active?.abort();
  active=null;
  report=selected=null;
  $("#metrics").replaceChildren();
  $("#trend").replaceChildren();
  $("#scores").replaceChildren();
  $("#data").hidden=true;
  $("#filters").hidden=true;
  form.hidden=false;
  form.querySelector("button").disabled=false;
  form.reset();
  show("");
}
async function unlock(event){
  event.preventDefault();
  const request=new AbortController();
  active=request;
  const value=input.value;
  input.value="";
  form.querySelector("button").disabled=true;
  show("正在验证访问码…");
  try{
    const enc=new TextEncoder();
    const key=await crypto.subtle.importKey("raw",enc.encode(value),"PBKDF2",false,["deriveBits"]);
    const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:enc.encode(form.dataset.salt),iterations:600000,hash:"SHA-256"},key,256);
    const proof=Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,"0")).join("");
    const response=await fetch(form.dataset.endpoint,{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",
      body:JSON.stringify({proof}),signal:AbortSignal.any([request.signal,AbortSignal.timeout(25000)])});
    if(!response.ok) throw Error();
    const reply=await response.json();
    if(active!==request) return;
    if(reply.error==="limited") return show("尝试次数过多，请 5 分钟后再试。");
    if(reply.error==="denied") return show("访问码不正确，请重新输入。");
    if(reply.error || !(reply.waiting || Array.isArray(reply.days))) throw Error();
    form.hidden=true;
    $("#filters").hidden=false;
    expiry=setTimeout(lock,15*60*1000);
    if(reply.waiting) {
      $("#range").hidden=true;
      show("已登录 · 等待首次同步。接收端尚未提供汇总。");
      return;
    }
    $("#range").hidden=false;
    const keys=["detections","manual","automatic","activeDays","chars","batches",...Array.from({length:101},(_,i)=>"score"+i)];
    report={time:reply.time,total:Object.fromEntries(keys.map(k=>[k,0])),days:reply.days.map(d=>({date:d.date,...Object.fromEntries(keys.map(k=>[k,d[k]??0]))})),samples:[]};
    render();
  } catch {
    if(active===request) show("验证服务暂不可用，请稍后重试。");
  } finally {
    if(active===request) form.querySelector("button").disabled=false;
  }
}
form.addEventListener("submit",unlock);
$("#logout").onclick=lock;
window.addEventListener("pagehide",lock);
