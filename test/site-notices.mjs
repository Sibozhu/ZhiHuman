// Two things the owner set on 2026-12-16, checked in the built website and in a real browser (offline):
//
// 1. /privacy/ by the minimum principle: 「一眼看懂」 first (one sentence a point), then each section in a sentence or
//    two, the details behind 「细节」 (closed until opened, and at most 6,000 characters with all of them open); the
//    Limited Use statement in sight; no version history, nothing about when batches leave beyond the rhythm; every
//    anchor other pages and the extension link to still there.
// 2. 「不用于学术审查」 in four places: the home page under the install links (to install/chrome/#academic), every
//    page's footer, the long notice in the Chrome guide before 讨论页 and PDF, and both READMEs under the badges.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs";
import { ACADEMIC } from "../scripts/site.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log(`ok   ${name}`); };
const site = mkdtempSync(join(tmpdir(), "zh-site-notices-"));
process.on("exit", () => rmSync(site, { recursive: true, force: true }));
{
  const { SITE_URL, SITE_BASE, APPEALS_DEPLOYMENT, TURNSTILE_SITEKEY, PULSE_DEPLOYMENT, ...rest } = process.env;
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "site.mjs"), site], { encoding: "utf8", env: { ...rest, SITE_URL: "https://zhihuman.web.app/", SITE_BASE: "/" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
}
const read = (f) => readFileSync(join(site, f), "utf8");
const POLICY = readFileSync(join(ROOT, "site", "privacy.html"), "utf8");
const text = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();

await test("Search Console verification is present once in the static homepage head", () => {
  const home = read("index.html");
  const tag = '<meta name="google-site-verification" content="jXZ6Ix_XFqH8UAVKYGkX7DMToBJYHYrC9HbAYMaylXM" />';
  assert.equal(home.split('name="google-site-verification"').length, 2);
  assert.ok(home.match(/<head>([^]*?)<\/head>\s*<body>/)?.[1].includes(tag));
  for (const file of ["install/chrome/index.html", "privacy/index.html", "review/new/index.html"])
    assert.ok(!read(file).includes("google-site-verification"), file);
});

await test("了解人乎 links to the same published works from the home page and the README", () => {
  const home = read("index.html");
  const section = home.match(/<section [^>]*id="reading"[^>]*>([^]*?)<\/section>/)?.[1];
  assert.ok(section?.includes('id="reading-title">了解人乎</h2>'));
  assert.ok(home.indexOf('id="progress"') < home.indexOf('id="reading"'));
  for (const [file, base] of [["index.html", ""], ["roadmap/index.html", "../"], ["install/chrome/index.html", "../../"]]) {
    const html = read(file);
    for (const tag of ["nav", "footer"]) {
      const block = html.match(new RegExp(`<${tag}\\b[^>]*>([^]*?)</${tag}>`))[1];
      assert.ok(block.includes(`href="${base}#reading">了解人乎</a>`), file + " " + tag);
    }
  }
  const md = readFileSync(join(ROOT, "README.md"), "utf8");
  assert.ok(md.includes('href="#了解人乎">了解人乎</a>'));
  const list = md.split("## 了解人乎\n")[1].split("\n## ")[0];
  const links = [...section.matchAll(/class="work" href="(https:\/\/[^"]+)"/g)].map(m => m[1].replaceAll("&amp;", "&"));
  assert.ok(links.length && new Set(links).size === links.length);
  assert.deepEqual(links, [...list.matchAll(/^- \[.*?\]\((https:\/\/[^\s)]+)\)/gm)].map(m => m[1]));
  const works = JSON.parse(readFileSync(join(ROOT, "site/about.json"), "utf8"));
  const dates = [...section.matchAll(/<time datetime="([^"]+)">([^<]+)<\/time>/g)];
  assert.equal(dates.length, links.length);
  assert.equal(links.length, works.length);
  assert.equal(links[0], works.find(w => w.pinned).url);
  const rest = works.filter(w => !w.pinned).map(w => w.published).sort().reverse();
  assert.deepEqual(dates.slice(1).map(m => m[1]), rest);
  for (const [i, url] of links.entries()) {
    const { published } = works.find(w => w.url === url);
    const label = published.replaceAll("-", ".");
    assert.deepEqual(dates[i].slice(1), [published, label]);
    assert.ok(list.split("\n").some(line => line.includes(`](${url})`) && line.endsWith(` · ${label}</sub>`)));
  }
});

await test("Project credits precede the articles and match both README contributor lists", () => {
  const section = read("index.html").split('id="reading"')[1].split("</section>")[0];
  const credits = section.split("</h2>")[1].split("<ul>")[0];
  assert.ok(credits.includes("人乎项目核心贡献者") && credits.includes("按 GitHub 用户名的字母顺序排列"));
  const names = [...credits.matchAll(/href="https:\/\/github\.com\/([\w-]+)"/g)].map(m => m[1]);
  assert.ok(names.length > 0);
  assert.deepEqual(names, [...new Set(names)].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  for (const file of ["README.md", "README.en.md"]) {
    const md = readFileSync(join(ROOT, file), "utf8");
    const row = md.split(/<strong>(?:核心贡献者|Core contributors)<\/strong>/)[1].split("</p>")[0];
    assert.deepEqual(names, [...row.matchAll(/href="https:\/\/github\.com\/([\w-]+)">@\1<\/a>/g)].map(m => m[1]), file);
  }
  const avatars = [...credits.matchAll(/<img [^>]*src="(assets\/contributors\/[\w-]+\.(?:png|jpg))\?[^"]+"[^>]*>/g)];
  assert.equal(avatars.length, names.length);
  avatars.forEach(([img, path], i) => {
    assert.ok(img.includes('loading="lazy"') && path.startsWith("assets/contributors/" + names[i] + "."));
    assert.ok(statSync(join(site, path)).size > 0);
  });
});

await test("Research resources follow the articles and match the extension and both README files", () => {
  const section = read("index.html").split('id="reading"')[1].split("</section>")[0];
  const resources = section.split('class="research-index"')[1];
  assert.ok(section.indexOf("</ul>") < section.indexOf('class="research-index"'));
  const { name } = JSON.parse(readFileSync(join(ROOT, "models_ms/inference_config.json"), "utf8"));
  const expected = [
    "https://github.com/LC1332/zhihuman-ai-detect",
    "https://modelscope.cn/models/LuoTuo2023/" + name,
    "https://huggingface.co/datasets/chengli-thu/detect-ai-aligned-pairs",
  ];
  assert.deepEqual([...resources.matchAll(/href="([^"]+)"/g)].map(m => m[1]), expected);
  assert.ok(resources.includes("ModelScope · " + name.split("-").at(-1)));
  for (const [file, heading] of [["README.md", "了解人乎"], ["README.en.md", "About the project"]]) {
    const md = readFileSync(join(ROOT, file), "utf8");
    assert.ok(md.split("\n## ")[0].includes(`href="${expected[0]}"`), file + " shortcut");
    const body = md.split("## " + heading + "\n")[1].split("\n## ")[0];
    const row = body.split("\n").find(line => line.startsWith("**"));
    assert.deepEqual([...row.matchAll(/\]\((https:\/\/[^\s)]+)\)/g)].map(m => m[1]), expected, file);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 1. The privacy page.

await test("Edge privacy notice covers the store build and both existing extension entry points", () => {
  const edge = read("privacy/edge/index.html");
  const index = read("privacy/index.html");
  assert.ok(index.includes('href="edge/"') && index.includes('href="edge/#stats"'));
  assert.ok(edge.includes("Microsoft Edge 版隐私政策") && !edge.includes("Chrome 正式版"));
  for (const text of ["使用统计默认开启", "分享帖子信息默认关闭", "提前回传随使用统计默认开启", "1.4.0 起包含分日和分平台数据", "随机安装编号", "提前回传", "作者昵称", "长期保存", "删除", "Cloudflare", "Google", "ModelScope", "English summary"])
    assert.ok(edge.includes(text), text);
  for (const [, id] of edge.matchAll(/href="#([a-zA-Z0-9_-]+)"/g))
    assert.ok(edge.includes('id="' + id + '"'), id);
});

await test("privacy: 「一眼看懂」 comes first, 6–7 points of one sentence each, with what the owner asked for", () => {
  const at = POLICY.indexOf('<h2 id="glance">一眼看懂</h2>');
  assert.ok(at > 0 && at < POLICY.indexOf("<h2", at + 1) && POLICY.indexOf("<h2") === at, "the first heading");
  const list = /<h2 id="glance">一眼看懂<\/h2>\s*<ul class="glance">([\s\S]*?)<\/ul>/.exec(POLICY);
  assert.ok(list, "a list right under it");
  const points = [...list[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.ok(points.length >= 6 && points.length <= 7, `${points.length} points`);
  for (const p of points) {
    assert.match(p, /^<strong>[^<]+。<\/strong>/, "each point opens with its name");
    const said = text(p.replace(/^<strong>[^<]+<\/strong>/, "").replace(/<a href="#[a-z]+">细节<\/a>$/, ""));
    assert.equal(said.split("。").length, 2, `one sentence: ${said}`);
    assert.match(p, /<a href="#[a-z]+">细节<\/a>$/, "and leads to its section");
  }
  const all = points.map(text);
  const want = [
    [/检测在本机/, /正文不会上传（申诉时你确认发出的一段摘录除外）/],
    [/使用统计默认开启/, /首次计数起至少等 10 分钟、攒满 5 次检测才发第一批，之后每天最多一批/, /检测次数、字数和分数分布/, /为了了解人乎用得怎么样/, /「关闭」/],
    [/Firefox 商店版/, /允许分享技术与交互数据/],
    [/帖子信息默认关闭/, /单独同意/, /标题、作者/, /指纹/, /让人乎知道你刷到过哪些帖子/, /设置里关掉/],
    [/申诉公示是公开的/, /帖子链接、摘录、分数、申诉次数、第一次申诉的日期和票数所有人都能看到/, /Cloudflare/, /Google/],
    [/Hugging Face/, /ModelScope/],
    // Exactly what the side panel can delete, and uninstalling for the rest (the details say how).
    [/可在侧边栏删除检测足迹和模型，关闭相应分享可清空待发数据，卸载扩展会删除全部/, /siboz1995@gmail\.com（不公开）/, /GitHub Issues（公开）/],
  ];
  want.forEach((res, i) => { for (const re of res) assert.match(all[i], re, `point ${i + 1}: ${re}`); });
});

await test("privacy: every section is a sentence or two, then 「细节」 closed by default", () => {
  const body = POLICY.slice(POLICY.indexOf("</ul>", POLICY.indexOf('class="glance"')) + 5);
  // Sections and subsections: a heading, one or two paragraphs, then a closed 「细节」.
  const parts = body.split(/(?=<h[23] id=)/).filter((s) => s.trim());
  const ids = [];
  for (const part of parts) {
    const id = /^<h[23] id="([a-z-]+)"/.exec(part)?.[1];
    assert.ok(id, part.slice(0, 60));
    ids.push(id);
    // The two sharing items share one opening, with no 「细节」 of its own; it is counted like the others.
    const m = id === "stats" ? /^<h2 id="stats">使用统计与帖子信息<\/h2>\s*(<p>[^]*?<\/p>)\s*$/.exec(part)
      : /^<h[23] id="[a-z-]+">[^<]+<\/h[23]>\s*((?:<p>[\s\S]*?<\/p>\s*){1,2})<details>\s*<summary>细节<\/summary>[\s\S]*<\/details>\s*$/.exec(part);
    assert.ok(m, `${id}: a sentence or two, then 细节`);
    // One or two sentences: at most two 。, and nothing after the last one.
    const opening = text(m[1]).replace(/\s+/g, " ");
    assert.ok(opening.endsWith("。") && (opening.match(/。/g) ?? []).length <= 2, `${id}: one or two sentences: ${opening}`);
  }
  // The appeals section opens with what is public, the same as its point above.
  const appeals = /<h2 id="appeals">[^<]+<\/h2>\s*<p>([\s\S]*?)<\/p>/.exec(POLICY)[1];
  assert.match(text(appeals), /帖子链接、摘录、分数、申诉次数、第一次申诉的日期和票数公开显示/);
  // The Limited Use statement is in plain sight: the first sentence of 删除和联系, not behind its 「细节」.
  const contact = /<h2 id="contact">[^<]+<\/h2>\s*<p>([\s\S]*?)<\/p>\s*<details>/.exec(POLICY)[1];
  assert.match(text(contact), /^扩展对通过 Chrome API 获取的用户数据的使用遵守 Chrome 网上应用店用户数据政策及有限使用要求，这些数据只用于本页列出的检测、展示和统计功能。/);
  assert.ok(contact.includes('href="https://developer.chrome.com/docs/webstore/program-policies/limited-use"'));
  // Every party data goes to, the feedback form among them (src/sidepanel.js: a 飞书 form, prefilled).
  const parties = /<strong>会收到数据的其他方。<\/strong>([^\n]*)<\/p>/.exec(POLICY)?.[1] ?? "";
  for (const s of ["Google", "Cloudflare", "Hugging Face", "魔搭", "B 站", "豆瓣", "PDF 所在网站", "「反馈问题或建议」", "飞书", "版本、浏览器和运行方式"]) assert.ok(parties.includes(s), `parties: ${s}`);
  const panel = readFileSync(join(ROOT, "src", "sidepanel.js"), "utf8");
  assert.ok(panel.includes('"https://my.feishu.cn/share/base/form/') && /"版本": __VERSION__, "浏览器":[^\n]*"运行方式"/.test(panel), "what the page says of the form is what the panel does");
  assert.deepEqual(ids, ["local", "stats", "firefox", "adaptive", "sync-pilot", "usage", "dated-time", "platforms", "posts", "appeals", "models", "userscript", "macos", "contact"]);
  assert.equal((POLICY.match(/<details\b/g) ?? []).length, ids.length-1);
  const dated=POLICY.split('id="dated-time"')[1].split('id="platforms"')[0];
  for(const rule of [/随对应分享开关启停/, /升级保留原有选择/, /不补录历史/, /90 天/, /121 个北京日期/, /122 天/, /不在帖子上标注具体时刻/, /每 24 小时最多/, /满 5 条/, /不带帖子或安装编号/])assert.match(dated,rule);
  const adaptive = POLICY.split('id="adaptive"')[1].split('id="sync-pilot"')[0];
  for(const rule of [/提前回传随使用统计默认开启/, /Cloudflare/, /50 次新检测/, /5～10 分钟/, /150 次/, /1～3 分钟/, /独立分享的版本中，帖子分享不影响提前回传/, /15～30 分钟/, /每 24 小时最多额外一批/, /至少相隔 2 小时/, /分享帖子信息期间暂停/]) assert.match(adaptive,rule);
  assert.doesNotMatch(adaptive, /关掉提前回传|「允许提前回传一批」默认关闭/);
  for (const page of [POLICY, read("privacy/edge/index.html")]) {
    assert.doesNotMatch(page, /查看并删除待发记录|逐条删除|逐条或全部删除|or delete pending records/i);
    assert.match(page, /清除(?:本机)?待发帖子记录和独立编号/);
    for (const term of ["关闭使用统计后仍会分享","24～30 小时","回传诊断","不会自动发送"]) assert.ok(page.includes(term), term);
  }
  const pilot = POLICY.split('id="sync-pilot"')[1].split('id="usage"')[0];
  for (const s of ["都默认关闭", "Cloudflare", "正式汇总", 'href="#adaptive"', "试算和请求计数不上传"]) assert.ok(pilot.includes(s), s);
  assert.ok(!/<details[^>]*\sopen\b/.test(POLICY), "none opened in the source");
  // What a store's privacy policy must say is still there, inside.
  for (const s of ["保存多久", "长期保存", "卸载扩展会删除它在本机保存的全部数据", "B 站封面的本机检测结果和摘录", "Google LLC（美国）", "Cloudflare, Inc.（美国）", "卸载扩展", "不再记录", "有限使用", "mailto:siboz1995@gmail.com", "https://github.com/Sibozhu/ZhiHuman/issues"]) assert.ok(POLICY.includes(s), s);
  // How long (the owner, 2026-12-16): one phrase for what the statistics service keeps; on this computer no counts and
  // no days, and the B 站 cover results go once a week, for everyone (src/cover_store.js).
  for (const s of ["发到统计服务的数据长期保存，不设删除期限", "保存在你的浏览器里，可以随时删除，卸载扩展会全部删除", "B 站封面的检测结果每周清空一次"]) assert.ok(POLICY.includes(s), s);
  for (const s of ["25 小时", "14 天", "91 天", "400 条", "80 条", "保留 14", "目前没有设定删除期限", "七日趋势", "每次发送使用统计后清空", "每天清空"]) assert.ok(!POLICY.includes(s), `not: ${s}`);
  // The side panel's own names: the switch and the card.
  const panelHtml = readFileSync(join(ROOT, "static", "sidepanel.html"), "utf8");
  assert.ok(POLICY.includes("打开「切换页面时自动检测」并授权后，还有你切换到的每个网页的正文（随时可以关掉）") && panelHtml.includes("<span>切换页面时自动检测<small>"));
  assert.ok(POLICY.includes("点侧边栏的「今日检测」卡片") && panelHtml.includes("今日检测</span>"));
  // PRIVACY.md points at the page itself, not at the redirect under docs/.
  assert.equal(readFileSync(join(ROOT, "PRIVACY.md"), "utf8").trim(), "# 人乎（ZhiHuman）隐私政策\n\n[查看政策原文](https://zhihuman.web.app/privacy/)");
});

await test("privacy: no version history, no timing beyond the rhythm, the side panel's names", () => {
  assert.doesNotMatch(POLICY, /\bv?\d+\.\d+\.\d+\b/, "no version numbers");
  assert.doesNotMatch(POLICY, /自 v|版本起|以前的扩展|更早的版本|更名前/, "no version history");
  assert.ok(POLICY.includes("当天和此前 120 天内各检测日的次数"), "the aggregation window is disclosed");
  for (const s of ["24 到 30", "随机时刻", "连续两批", "每天只试一次", "十几秒", "两小时内有效", "定时器"]) assert.ok(!POLICY.includes(s), s);
  for (const s of ["使用统计", "帖子信息", "申诉公示"]) assert.ok(POLICY.includes(s), s);
  for (const s of ["分享统计", "统计分享", "白名单"]) assert.ok(!POLICY.includes(s), s);
});

await test("privacy: the anchors that pages, the extension and the READMEs link to are on the page", () => {
  const ids = new Set([...POLICY.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  assert.equal(ids.size, [...POLICY.matchAll(/\sid="/g)].length, "no id twice");
  const used = new Map();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const f = join(dir, name);
      if (statSync(f).isDirectory()) { if (!["node_modules", "dist", "dist-firefox", "docs"].includes(name)) walk(f); continue; }
      if (![".js", ".mjs", ".html", ".md", ".json"].includes(extname(f))) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/privacy\/#([A-Za-z0-9_-]+)/g)) used.set(m[1], [...(used.get(m[1]) ?? []), relative(ROOT, f)]);
    }
  };
  for (const d of ["src", "static", "site", "scripts", "desktop", "integrations"]) if (existsSync(join(ROOT, d))) walk(join(ROOT, d));
  for (const f of ["README.md", "README.en.md", "PRIVACY.md"]) for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/privacy\/#([A-Za-z0-9_-]+)/g)) used.set(m[1], [...(used.get(m[1]) ?? []), f]);
  for (const id of ["stats", "appeals", "macos"]) assert.ok(used.has(id), `#${id} is linked to (the scan works)`);
  for (const [id, where] of used) assert.ok(ids.has(id), `#${id} (from ${where.join(", ")})`);
  // The page's own links.
  for (const m of POLICY.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(m[1]), `#${m[1]} on the page`);
  // Every built page links its footer to #appeals.
  assert.ok(read("index.html").includes('href="./privacy/#appeals"'));
});

// ---------------------------------------------------------------------------------------------------------------
// 2. 「不用于学术审查」.

const PAGES = ["", "roadmap/", "install/", "install/chrome/", "install/edge/", "install/firefox/", "install/tampermonkey/", "install/dsh/", "install/macos/", "allowlist/", "review/new/", "privacy/", "privacy/edge/", "changelog/"];
await test("academic: the home page's line under the install links, and nothing else on it", () => {
  const home = read("index.html");
  const line = `<p class="academic-note"><svg class="cap" viewBox="0 0 24 24"`;
  assert.equal(home.split(line).length, 2, "once");
  const note = /<p class="academic-note">[\s\S]*?<\/p>/.exec(home)[0];
  assert.equal(text(note), ACADEMIC.short + "为什么 →");
  assert.ok(note.includes('<a href="install/chrome/#academic">为什么 →</a>'));
  assert.ok(note.includes('aria-hidden="true"'), "the icon is not read out");
  assert.match(home, /<p class="home-note"><a href="install\/chrome\/#manual-install">商店打不开？用 ZIP 安装<\/a>[^\n]*?<\/p>\s*<details class="setup">[^]*?<\/details>\s*<p class="academic-note">/, "with the install links and setup instructions");
});

await test("Edge: a working ZIP before publication, the real store version afterwards", async () => {
  const { edgeBadge, edgeListing, roadmap } = await import("../scripts/roadmap.mjs");
  const site = "https://zhihuman.web.app/";
  const store = roadmap.edgeStore;
  const guide = read("install/edge/index.html");
  assert.ok(read("index.html").includes('href="install/edge/"'));
  assert.ok(read("install/index.html").includes('href="edge/"'));
  assert.ok(guide.includes("/releases/latest/download/zhihuman-edge.zip"));
  for (const phrase of ["edge://extensions", "manifest.json", "../../privacy/edge/", "重新加载"]) assert.ok(guide.includes(phrase));
  assert.equal(guide.includes("microsoftedge.microsoft.com/addons/detail/"), store.published);
  assert.equal(guide.includes("暂未上架"), !store.published);
  assert.ok(read("privacy/edge/index.html").includes('id="platforms"'));
  for (const [file, lang] of [["README.md", "zh"], ["README.en.md", "en"]]) {
    const md = readFileSync(join(ROOT, file), "utf8");
    assert.ok(md.includes(edgeBadge(lang, site)));
    if (store.published) {
      const button = "site/hero/edge-" + lang + ".svg";
      const url = edgeListing(store);
      assert.ok(guide.includes('href="' + url + '"'));
      assert.ok(md.includes('<a href="' + url + '"><img src="' + button + '"'));
      assert.ok(md.split("### Microsoft Edge")[1].includes("](" + url + ")"));
      assert.ok(readFileSync(join(ROOT, button), "utf8").includes("Edge"));
    }
    assert.ok(md.includes("chrome-web-store/v/") && md.includes("label=Chrome%20Web%20Store&"));
    const pending = edgeBadge(lang, site, { ...store, published: false });
    assert.ok(pending.includes(site + "install/edge/") && !pending.includes(store.id));
    const published = { ...store, published: true };
    const live = edgeBadge(lang, site, published);
    assert.ok(live.includes(edgeListing(published)) && live.includes("query=%24.version"));
    assert.ok(edgeListing(published).endsWith("/detail/" + store.id));
  }
});

await test("Firefox: both READMEs and the desktop guide promote AMO, with a separate temporary ZIP", async () => {
  const { toFirefoxManifest } = await import("../scripts/firefox.mjs");
  const manifest = { action: {}, side_panel: { default_path: "panel.html" } };
  const minimum = reporting => parseInt(toFirefoxManifest(manifest, reporting).browser_specific_settings.gecko.strict_min_version, 10);
  const listing = locale => "https://addons.mozilla.org/" + locale + "/firefox/addon/" + encodeURIComponent("人乎") + "/";
  const guide = read("install/firefox/index.html");
  assert.ok(read("index.html").includes('data-firefox="' + listing("zh-CN") + '"'));
  assert.ok(guide.includes('class="btn primary" href="' + listing("zh-CN") + '"'));
  assert.ok(guide.includes('href="../../privacy/#firefox"'));
  const [store, zip] = guide.split('<h2 id="manual-install">');
  assert.ok(store.includes("Firefox " + minimum(true)) && store.includes("无需重新载入"));
  assert.ok(zip.includes("Firefox " + minimum(false)) && zip.includes("about:debugging"));
  assert.ok(zip.includes("/releases/latest/download/zhihuman-firefox.zip"));
  for (const [file, lang, locale] of [["README.md", "zh", "zh-CN"], ["README.en.md", "en", "en-US"]]) {
    const md = readFileSync(join(ROOT, file), "utf8");
    const button = "site/hero/firefox-" + lang + ".svg";
    const anchor = '<a href="' + listing(locale) + '"><img src="';
    assert.ok(md.includes(anchor + button + '"'));
    assert.ok(md.includes(anchor + "https://img.shields.io/amo/v/3174543?"));
    assert.ok(md.includes("](" + listing(locale) + ")"));
    assert.ok(md.includes("Firefox " + minimum(true)) && md.includes("Firefox " + minimum(false)));
    assert.ok(readFileSync(join(ROOT, button), "utf8").includes("Firefox"));
  }
});

await test("Chrome: installation options and first use are distinct and accessible", () => {
  const guide = read("install/chrome/index.html");
  const home = read("index.html");
  for (const page of [home, guide]) assert.match(page, /检测中文[^<]*魔搭[^<]*653 MB/);
  for (const html of [guide, read("install/firefox/index.html")]) {
    const steps = text(html);
    assert.match(steps, /首次安装.*自动从魔搭下载.*653 MB/);
    assert.match(steps, /侧边栏查看进度.*关闭引导页和侧边栏后仍会下载.*退出浏览器后.*继续下载/);
    for (const term of ["省流", "蜂窝网络", "离线", "暂停", "续传", "手机热点"]) assert.ok(steps.includes(term), term);
  }
  for (const html of [guide, read("install/edge/index.html")]) {
    assert.match(text(html), /一键授权.*个人空间.*搜索页/);
    assert.match(text(html), /补齐授权/);
    assert.doesNotMatch(text(html), /点引导页里的示例分数/);
  }
  assert.doesNotMatch(text(read("install/firefox/index.html")), /一键授权/);
  assert.doesNotMatch(text(guide), /打开侧边栏并下载/);
  assert.match(text(guide), /一键授权.*试读官网示例/s);
  assert.ok(guide.includes('href="#manual-install"'));
  assert.equal(guide.split('id="manual-install"').length, 2);
  const section = guide.slice(guide.indexOf('id="manual-install"'), guide.indexOf('id="first-use"'));
  assert.ok(section.includes("https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-chrome.zip"));
  for (const part of ["chrome://extensions", "dist/", "manifest.json", 'href="#update"']) assert.ok(section.includes(part), part);
  assert.ok(guide.includes('href="../../#install"') && guide.includes('href="https://www.zhihu.com/"'));
});

await test("academic: the long notice (#academic) in the Chrome guide, before 讨论页 and PDF", () => {
  const guide = read("install/chrome/index.html");
  const at = guide.indexOf('<p class="notice academic" id="academic">');
  assert.ok(at > 0 && guide.split('id="academic"').length === 2);
  assert.ok(at < guide.indexOf('<h2 id="openreview">讨论页</h2>') && at < guide.indexOf('<h2 id="pdf">'));
  assert.ok(at > guide.indexOf("<strong>英文检测暂时关闭。</strong>"));
  assert.ok(guide.slice(at).startsWith(`<p class="notice academic" id="academic"><svg class="cap"`));
  assert.ok(guide.includes(`<span>${ACADEMIC.guide}</span></p>`));
});

await test("academic: the footer sentence on every page", () => {
  for (const f of [...PAGES.map((p) => p + "index.html"), "404.html", "review/claim.html"]) {
    const html = read(f);
    assert.ok(html.includes(`<p class="pull">${ACADEMIC.footer}</p>`), f);
    assert.ok(!html.includes("请不要把它当作指控任何人的依据。</p>"), `${f}: not the shorter sentence`);
  }
  assert.equal(ACADEMIC.footer, "检测结果只是阅读参考，请不要把它当作指控任何人的依据，也不要用来审查学术论文和作业。");
  assert.equal(ACADEMIC.short, "人乎不支持用于学术论文和作业的审查，检测结果不能作为认定学术不端的依据。");
});

await test("academic: both READMEs, a blockquote under the badges", () => {
  for (const [f, quote] of [
    ["README.md", "> <strong>人乎不支持用于学术论文和作业的审查。</strong>论文照样能检测，但结果不能作为认定学术不端的依据。"],
    ["README.en.md", "> **ZhiHuman is not meant for screening academic papers or coursework.** It can still check a paper, but its results are only a reading aid and cannot be used to establish academic misconduct."],
  ]) {
    const md = readFileSync(join(ROOT, f), "utf8");
    assert.equal(md.split(quote).length, 2, f);
    assert.ok(md.includes(`alt="MIT"></a>\n</p>\n\n${quote}\n\n<p align="center">\n  <strong>`), `${f}: between the badges and the line under them`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// In a browser: the pages as zhihuman.web.app serves them, from the build; nothing else answers.

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json" };
const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", OFFLINE] });
try {
  const open = async (path, width) => {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.origin !== "https://zhihuman.web.app") return r.abort();
      let f = join(site, decodeURIComponent(u.pathname));
      if (u.pathname.endsWith("/")) f = join(f, "index.html");
      if (!f.startsWith(site) || !existsSync(f)) return r.respond({ status: 404, body: "" });
      r.respond({ status: 200, contentType: TYPES[extname(f)] ?? "application/octet-stream", body: readFileSync(f) });
    });
    await page.goto("https://zhihuman.web.app/" + path, { waitUntil: "load" });
    return page;
  };
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await test("browser: on /privacy/ every 「细节」 is closed, its text hidden, and opens from the keyboard", async () => {
    for (const width of [1440, 390]) {
      const page = await open("privacy/", width);
      const state = await page.$$eval("main details", (ds) => ds.map((d) => ({ open: d.open, hidden: [...d.children].filter((c) => c.tagName !== "SUMMARY").every((c) => !c.checkVisibility()), summary: d.firstElementChild.tagName + " " + d.firstElementChild.textContent, h: d.firstElementChild.getBoundingClientRect().height })));
      assert.equal(state.length, 13);
      for (const s of state) {
        assert.deepEqual([s.open, s.hidden, s.summary], [false, true, "SUMMARY 细节"]);
        assert.ok(s.h >= 44, `a 44 px target (${s.h})`);
      }
      assert.ok(await page.$eval("ul.glance", (u) => u.checkVisibility()), "the points are shown");
      assert.equal(await fits(page), true, `${width}: no sideways scroll`);
      assert.ok(await page.$eval('#contact + p a[href$="/limited-use"]', (a) => a.checkVisibility()), "the Limited Use statement is shown with everything closed");
      // Short also when every 「细节」 is open: well under the 8,300 characters of the page it replaced.
      const closed = await page.$eval("main", (m) => m.innerText.length);
      await page.$$eval("main details", (ds) => ds.forEach((d) => { d.open = true; }));
      const opened = await page.$eval("main", (m) => m.innerText.length);
      assert.ok(closed < 2000 && opened <= 6500, `${width}: ${closed} characters shown, ${opened} with every 「细节」 open`);
      assert.equal(await fits(page), true, `${width}: no sideways scroll, opened`);
      await page.$$eval("main details", (ds) => ds.forEach((d) => { d.open = false; }));
      // Tab to the first 「细节」 and open it with Enter, close it with Space.
      await page.$eval("#local + p + details > summary", (s) => s.focus());
      await page.keyboard.press("Enter");
      assert.equal(await page.$eval("#local + p + details", (d) => d.open && d.querySelector("ul").checkVisibility()), true, "Enter opens it");
      await page.keyboard.press("Space");
      assert.equal(await page.$eval("#local + p + details", (d) => d.open), false, "Space closes it");
      await page.close();
    }
    // An address with an anchor still lands on its section: #stats from the side panel, #macos from the macOS guide.
    const page = await open("privacy/#stats", 390);
    await page.waitForFunction(() => { const r = document.getElementById("stats").getBoundingClientRect(); return scrollY > 0 && r.top >= 0 && r.top < innerHeight / 2; }, { timeout: 5000 });
    await page.close();
  });

  await test("browser: the home page's line fits at 390 and 1440 and leads to the Chrome guide's notice", async () => {
    for (const width of [1440, 390]) {
      const page = await open("", width);
      const box = await page.$eval(".academic-note", (p) => { const r = p.getBoundingClientRect(); return { left: r.left, right: r.right, shown: p.checkVisibility() }; });
      assert.ok(box.shown && box.left >= 0 && box.right <= width, JSON.stringify(box));
      assert.equal(await fits(page), true);
      assert.ok(await page.$eval(".academic-note", (p) => p.matches(".home-note + .setup + .academic-note")));
      await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click(".academic-note a")]);
      assert.equal(page.url(), "https://zhihuman.web.app/install/chrome/#academic");
      await page.waitForFunction(() => { const r = document.getElementById("academic").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, { timeout: 5000 });
      assert.equal(await fits(page), true, "the guide too");
      await page.close();
    }
  });
} finally { await browser.close(); }
console.log(`${n} passed`);
