import {readFileSync} from "node:fs";
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
export function accessPage(url,salt){
  if(!/^[a-f0-9]{32}$/.test(salt)) throw Error("Set PULSE_SALT to the public salt");
  const js=read("../admin/app.js");
  const code=read("login.js")+"\n"+js.slice(js.indexOf("function node"),js.indexOf("async function refresh"))
    .replace("网关运行状态不可用", '上次同步 "+new Date(report.time).toLocaleString()+"')
    +js.slice(js.indexOf("function download"),js.indexOf('$("#refresh").onclick'));
  return read("../admin/index.html")
    .replace(/<link .*?<\/script>/,'<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><style>'+read("../admin/style.css")+
      '[hidden]{display:none!important}form{max-width:390px;margin:10vh auto 16px;background:white;border-radius:20px;box-shadow:0 15px 48px #1832720d;padding:32px}form input,form button{display:block;width:100%;margin-top:12px;padding:13px;font-size:16px}form button{background:#254de4;color:white}form h1{margin:4px 0 26px;font-size:26px}form small{letter-spacing:2px}form:not([hidden])~p{text-align:center}button:disabled{opacity:.5}</style>')
    .replace("本机试运行　/　Firestore 模拟器","统计后台")
    .replace('<main><div class="row"><h1>检测概览</h1><div>', '<main><form data-salt="'+salt+'" data-endpoint="'+url+'"><small>ZHIHUMAN / ADMIN</small><h1>查看检测统计</h1><label for="code">访问码</label><input required type="password" id="code" autocomplete="current-password" maxlength="128" autofocus><button>进入后台</button></form><div id="filters" class="row" hidden><h1>检测概览</h1><div id="range">')
    .replace('<button id="refresh">刷新</button></div>','</div><button id="logout">退出</button>')
    .replace("正在连接本机服务…","")
    .replace(/自动采集的明细.*?<\/article>/s,'导出汇总</h2><div><button id="csv">每日 CSV</button> <button id="json">汇总 JSON</button></div></div><p>按 UTC 接收日筛选，最多显示近 366 天。</p><div hidden><span id="count"></span><p id="empty"></p><table><tbody></tbody></table></div></article>')
    .replace("</main>",()=>"</main><script>"+code+"</script>");
}
