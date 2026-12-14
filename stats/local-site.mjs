import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";

import { createHmac, randomBytes } from "node:crypto";
import { report } from "./report.mjs";
export function preview({adminKey,project}={}) {
  const root = new URL("../release/pulse-site/", import.meta.url);
  const types = {".html":"text/html", ".css":"text/css", ".js":"text/javascript", ".svg":"image/svg+xml", ".webp":"image/webp"};
  return createServer(async (req,res)=>{
    if (req.url.startsWith("/admin")) {
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      res.setHeader("Referrer-Policy","no-referrer");
      if (!adminKey || req.method!=="GET" || req.headers.host!=="127.0.0.1:"+req.socket.localPort ||
          !["none","same-origin",undefined].includes(req.headers["sec-fetch-site"])) {
        res.writeHead(403); return res.end();
      }
      if(req.headers.authorization!=="Basic "+Buffer.from("admin:"+adminKey).toString("base64")){
        res.writeHead(401,{"WWW-Authenticate":'Basic realm="ZhiHuman local"'});return res.end();
      }
      try {
        if(req.url==="/admin/report"){
          const data=await report(project,undefined,undefined,true);
          if (process.env.PULSE_SECRET) {
            const status=await fetch("http://127.0.0.1:8787/status",{redirect:"error",signal:AbortSignal.timeout(1000),
              headers:{authorization:"Bearer "+createHmac("sha256",process.env.PULSE_SECRET).update("gateway-status").digest("hex")}}).catch(()=>null);
            if (status?.ok) data.status=await status.json();
          }
          res.writeHead(200,{"Content-Type":"application/json"});return res.end(JSON.stringify(data));
        }
        const file=new Map([["/admin","index.html"],["/admin/","index.html"],["/admin/app.js","app.js"],["/admin/style.css","style.css"]]).get(req.url);
        if(file){
          const bytes=await readFile(new URL("admin/"+file,import.meta.url));
          res.writeHead(200,{"Content-Type":types[extname(file)]});return res.end(bytes);
        }
      } catch { res.writeHead(503);return res.end(); }
    }
    const name = req.url === "/" ? "index.html" : req.url.slice(1);
    if (req.method === "GET" && /^(index\.html|assets\/[\w.-]+)$/.test(name) && types[extname(name)]) {
      try {
        const bytes = await readFile(new URL(name,root));
        res.writeHead(200,{"Content-Type":types[extname(name)],"Cache-Control":"no-store"});
        return res.end(bytes);
      } catch {}
    }
    res.writeHead(404);
    res.end();
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
{
  const adminKey=randomBytes(16).toString("hex");
  preview({adminKey}).listen(8788,"127.0.0.1",()=>console.log("http://127.0.0.1:8788/admin  用户名 admin  本次密码 "+adminKey));
}
