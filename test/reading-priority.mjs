// Exercise real DOM focus, hover and request order with a controlled model.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer";
import { questionUrl, questionHtml, answers } from "./question-fixture.mjs";
import { readingOrder } from "../src/reading_priority.js";

const pick = readingOrder();
const pool = [{value:1,since:1,rank:0},{value:2,since:2,rank:1},{value:3,since:3,rank:2}];
assert.equal(pick(pool,7000).value,3);
pick(pool,7000).commit();
assert.equal(pick(pool,7001).value,1);
const browser = await puppeteer.launch({args:["--no-sandbox"]});
const ids=[1,2,3,4,5];
const content = id => "编号" + id + "一场电影结束之后，观众们在大厅里谈起了最后一幕。".repeat(11);
try {
  for(const site of ["zhihu","douban"]){
    const zh = site==="zhihu", limit=zh?2:1;
    const p=await browser.newPage();
    await p.setViewport({width:960,height:950});
    const html=zh?questionHtml(ids.map(i=>({...answers[0], id:200+i, text:content(i)}))):
      '<!doctype html><div id="content"><div class="article">'+ids.map(i=>'<div class="comment-item" data-cid="'+i+'"><h3><span class="comment-info">观众</span></h3><div class="comment"><p class="comment-content"><span class="short">'+content(i)+'</span></p></div></div>').join("")+'</div></div>';
    await p.setRequestInterception(true);
    p.on("request",r=>r.respond({contentType:"text/html; charset=utf-8",body:html}));
    await p.bringToFront();
    await p.goto(zh?questionUrl:"https://movie.douban.com/subject/6078003/");
    await p.addStyleTag({content:".AnswerItem,.comment-item{height:95px!important;overflow:hidden!important}"});
    const selector=zh?".AnswerItem":".comment-item";
    await p.$$eval(selector,els=>els.forEach(e=>e.tabIndex=0));
    const code=buildSync({entryPoints:["src/"+site+"_feed.js"],bundle:true,write:false,format:"iife",globalName:"Preview"}).outputFiles[0].text;
    await p.addScriptTag({content:code});
    await p.evaluate(zh=>{
      window.calls=[];window.withdrawals=0;
      const port={onMessage:{addListener:f=>{window.say=f;setTimeout(()=>f({type:"hello",enabled:true}),10);}},onDisconnect:{addListener(){}},disconnect(){},
        postMessage(m) {
          if(m.type==="score-withdraw")window.withdrawals++;
          if(m.type!=="score")return;
          calls.push({key:m.key,id:Number(m.paragraphs.join("").match(/编号(\d)/)[1])});
          setTimeout(()=>say({type:"running",key:m.key}),0);
        }};
      const start=zh?Preview.startZhihuFeed:Preview.startDoubanFeed;
      window.feed=start(()=>port,{wake:async()=>true});
      window.finish=i=>say({type:"result",key:calls[i].key,result:{pct:35,pAi:0.3,aiThr:0.5,strong:1,level:"some",sents:4,flagged:1,chars:250}});
    },zh);
    const until=n=>p.waitForFunction(n=>calls.length>=n,{timeout:5500},n);
    await until(limit);
    const cards=await p.$$(selector);
    const hoverFifth = async () => {
      await p.mouse.move(2,2);
      await p.mouse.move(180,await cards[4].evaluate(c=>c.getBoundingClientRect().top+20));
      await p.waitForFunction(s=>document.querySelectorAll(s)[4].matches(":hover"),{timeout:2000},selector);
    };
    await hoverFifth();
    await cards[3].focus();
    await p.evaluate(()=>finish(0));
    await until(limit+1);
    assert.equal(await p.evaluate(n=>calls[n].id,limit),4);
    // The first result can move the remaining cards. Hover their current position.
    await hoverFifth();
    await p.evaluate(()=>finish(1));
    await until(limit+2);
    assert.equal(await p.evaluate(n=>calls[n+1].id,limit),5);
    for(let i=2;i<5;i++){await until(i+1);await p.evaluate(i=>finish(i),i);}
    const result=await p.evaluate(()=>({order:calls.map(c=>c.id),withdrawals}));
    assert.deepEqual([...result.order].sort(),ids);
    assert.equal(result.withdrawals,0);
    console.log("PASS",site,result);
    await p.close();
  }
} finally {await browser.close();}
