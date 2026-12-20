// Use the actual site layout, the shipped badge CSS and a static frame of the
// home page. Do not contact any platform or include user data in the captures.
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import puppeteer from "puppeteer";
import { previewDigest } from "./preview-digest.mjs";
import { roadmap } from "./roadmap.mjs";

const root = mkdtempSync(join(tmpdir(), "zhihuman-docs-"));
const site = join(root, "site");
const browser = await puppeteer.launch({args: ["--no-sandbox", "--allow-file-access-from-files", "--host-resolver-rules=MAP * ~NOTFOUND"]});
try {
  execFileSync(process.execPath, ["scripts/site.mjs", site], {
    env: {...process.env, SITE_URL:"https://zhihuman.web.app/", SITE_BASE:"/", SITE_LIVE:"0", PULSE_DEPLOYMENT:"", PULSE_TEST:"0", APPEALS_DEPLOYMENT:""},
  });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", r => /^(file|data):/.test(r.url()) ? r.continue() : r.abort());
  await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"},{name:"prefers-color-scheme",value:"light"}]);
  await page.setViewport({width:1360,height:1000,deviceScaleFactor:2});
  await page.goto(pathToFileURL(join(site,"index.html")).href);
  await page.evaluate(() => document.fonts.ready);
  const examples = JSON.parse(readFileSync("site/examples.json", "utf8"));
  const images = new Map();
  for (const {guide,image} of roadmap.platforms) {
    const key = guide[0];
    await page.click('[data-site="' + key + '"]');
    await page.waitForSelector('#platforms[data-phase="on"] .window');
    await page.mouse.move(0, 0);
    const panel = await page.$("#platforms .window");
    const labels = await panel.$$eval(".example-badge", badges => badges.map(el => [el.dataset.ref, el.dataset.subtitle || el.innerText.trim()]));
    assert.equal(labels.length, 2);
    for (const [id, text] of labels) {
      assert.equal(id[0], key);
      assert.equal(text, (key === "b" ? "字幕 " : "") + examples.scores[id].pct + "% AI");
    }
    if (key === "b") assert.equal(await panel.$eval("[data-subtitle]", el => el.innerText.trim()), "B 站标注 · 含 AI");
    if (key === "d") assert.equal(await panel.$eval("[data-state=short]", el => el.innerText.trim()), "字数不足");
    assert.ok(await panel.evaluate(el => el.scrollWidth === el.clientWidth));
    images.set("docs/assets/" + image, await panel.screenshot({type:"webp",quality:94}));
  }
  // Reuse the same answer, text highlights and badge inside the question-page layout.
  await page.click('[data-site="z"]');
  await page.click(".z-more");
  await page.evaluate(() => {
    const panel = document.querySelector(".w-z");
    const card = panel.querySelector(".feed-card");
    const author = card.querySelector(".z-writer");
    const title = card.querySelector(".ContentItem-title");
    const badge = card.querySelector(".zhai-badge");
    const line = document.createElement("div");
    line.className = "zhai-answer-badge-row";
    line.append(badge);
    const row = document.createElement("div");
    row.innerHTML = '<b></b><span style="color:white;background:#1772ff;padding:4px 16px;border-radius:5px">＋ 关注</span>';
    row.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-top:16px";
    row.firstChild.textContent = author.textContent.replace(/：$/, "");
    author.remove();
    title.after(row, line);
    panel.replaceChildren(card);
  });
  const question = await page.$(".w-z");
  images.set("docs/assets/zhihu-answer.webp", await question.screenshot({type:"webp",quality:94}));
  await page.click('[data-site="b"]');
  await page.click('[data-site="z"]');
  await page.evaluate(() => {
    const titles = [...document.querySelectorAll(".feed-card .ContentItem-title")];
    const list = document.createElement("div");
    list.className = "compare";
    for (const h of titles) {
      h.querySelector("button[data-read]").replaceWith(h.querySelector("button[data-read]").textContent);
      h.className = "sample-title";
      list.append(h);
    }
    const title = document.querySelector("#hero-title");
    const scene = document.createElement("div");
    scene.className = "landscape";
    const caption = document.createElement("p");
    caption.id = "caption";
    document.body.replaceChildren(scene);
    scene.append(title, caption, list);
  });
  await page.addStyleTag({content:`
    .landscape{height:100vh;background:linear-gradient(white 15%,#f0f5ff);border:0}
    .landscape::before{inset:-12% 0 -10%;background:linear-gradient(90deg,#254de4,transparent 35%,transparent 65%,#13244a),linear-gradient(transparent 55%,#6083e4a6)}
    #hero-title{font-size:9.3vw;margin-top:-2.2vw}
    #caption{font:500 2.15vw/1.5 var(--sans);color:#344d75;letter-spacing:.04em;margin:2vw 0 0}
    #caption:lang(en){font-size:2vw;letter-spacing:0}
    .compare{display:none}
    @media(max-aspect-ratio:2/1){
      #hero-title{font-size:96px;margin:0}
      #caption{margin:18px 0 43px;font-size:26px}
      .compare{display:block;width:808px;padding:5px 34px;margin:0 auto;background:#fff;border:1px solid #dbe4ef;border-radius:22px;box-shadow:0 20px 48px -20px #29497135}
      .compare h3{display:flex;justify-content:space-between;align-items:center;height:90px;margin:0;font:600 26px/1.4 var(--sans);color:#172845}
      .compare h3+h3{border-top:1px solid #e3eaf5}
      .compare .zhai-badge{margin:0;font-size:19px;padding:0 13px;min-height:36px;border-radius:30px}
      .compare .zhai-bar{width:65px;height:9px;border-radius:6px}
    }
    @media(min-aspect-ratio:3/1){#hero-title{font-size:8vw;margin-top:-1vw}#caption{margin-top:1.5vw}}
  `});
  for (const [lang,path,width,height,scale] of [
    ["zh","docs/assets/share-zh.jpg",1200,630,1],
    ["zh","site/hero/readme-zh.webp",1000,266,2],
    ["en","site/hero/readme-en.webp",1000,266,2],
  ]) {
    await page.setViewport({width,height,deviceScaleFactor:scale});
    await page.$eval("#caption", (el, lang) => {
      el.lang = lang;
      el.textContent = lang === "zh" ? (innerHeight > 300 ? "先看 AI 写作信号，再决定读哪条。" : "在知乎、B 站和豆瓣查看中文 AI 写作信号") :
        "Spot AI writing signals in Chinese on Zhihu, Bilibili and Douban";
    }, lang);
    await page.evaluate(() => document.fonts.ready);
    if (height === 630) {
      const aligned = await page.$$eval(".sample-title", rows => rows.length === 2 && rows.every(row => {
        const label = row.querySelector(".zhai-badge").getBoundingClientRect();
        const line = row.getBoundingClientRect();
        return label.right <= line.right + 1 && Math.abs(label.top + label.height / 2 - line.top - line.height / 2) < 2;
      }));
      assert.ok(aligned, "Both share-card badges should align to their titles");
    }
    images.set(path, await page.screenshot({type:path.endsWith("jpg") ? "jpeg" : "webp",quality:94}));
  }
  for (const [file, data] of images) writeFileSync(file, data);
  writeFileSync("site/preview.sha256", previewDigest() + "\n");
} finally {
  await browser.close();
  rmSync(root,{recursive:true,force:true});
}
