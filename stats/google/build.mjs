import {readFileSync,mkdirSync,writeFileSync,existsSync,unlinkSync} from "node:fs";
import {resolve} from "node:path";
import {googleEndpoint} from "../../scripts/pulse-endpoint.mjs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const config=process.env.PULSE_SECRET_FILE ? JSON.parse(readFileSync(process.env.PULSE_SECRET_FILE,"utf8")) : null;
const url=googleEndpoint(process.env.PULSE_ADMIN);
if(config && (!url || ![config.key,config.verifier].every(s=>/^[a-f0-9]{64}$/.test(s)))) throw Error("Invalid access configuration");
for(const role of ["collector","admin"]){
  const dir=resolve(config?"release/google":"release/google-test",role);
  mkdirSync(dir,{recursive:true});
  const write=(name,data)=>writeFileSync(resolve(dir,name),data,{mode:0o600});
  const scopes=role==="admin"?[]:["datastore","script.external_request","script.scriptapp"];
  write("appsscript.json",JSON.stringify({timeZone:"Etc/UTC",runtimeVersion:"V8",exceptionLogging:"NONE",
    oauthScopes:scopes.map(s=>"https://www.googleapis.com/auth/"+s),
    webapp:{executeAs:"USER_DEPLOYING",access:"ANYONE_ANONYMOUS"}},null,2));
  if(role==="admin"){
    const stale=resolve(dir,"Dashboard.html");
    if(existsSync(stale)) unlinkSync(stale);
    write("Code.js","const CONFIG="+JSON.stringify(config?{key:config.key,verifier:config.verifier}:{})+";\n"+read("admin.js"));
  }else{
    write("Code.js","const TARGET="+JSON.stringify(config?{key:config.key,url}:{})+";\n"+read("fire.js")+"\n"+read("collector.js")+"\n"+read("report.js"));
  }
}
