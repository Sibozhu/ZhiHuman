// PDF support: rebuilding paragraphs from a PDF's text layer, and reading a PDF tab, a picked PDF file and an
// arXiv-style HTML paper from the side panel. Runs without the detection model: the panel stops at "download
// the model" and the test reads what it was about to score.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { OFFLINE } from "./offline.mjs"; // nothing reaches a live website (the appeals list, a collector)
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pageInput, pageLines, pdfParagraphs, pdfTitle } from "../src/pdf_text.js";
import { directPdfUrl, looksLikePdf, viewerPdfUrl } from "../src/pdf_url.js";
// The fixtures the panel reads are English. With English scoring off, the panel reads them and then declines to
// score them; what it read is still checked.
import { ENGLISH, ENGLISH_OFF_TEXT, MIN_HAN, hanShare } from "../src/language.js";

let passed = 0;
const ok = (what) => { passed++; console.log("ok  ", what); };

// ---- layout rules on hand-made text runs ----------------------------------------------------------------
// One run: text at (x, y) in a y-up page, 10 pt unless given, about half an em per character.
const run = (str, x, y, { size = 10, w, eol = true, rot = 0 } = {}) =>
  ({ str, width: w ?? str.length * size * 0.5, height: size, hasEOL: eol, transform: rot ? [0, size, -size, 0, x, y] : [size, 0, 0, size, x, y] });
const page = (items) => ({ width: 612, height: 792, items });
const lines = (texts, { x = 72, y = 700, lead = 12, size = 10, indentFirst = false } = {}) =>
  texts.map((t, i) => run(t, x + (indentFirst && i === 0 ? 12 : 0), y - i * lead, { size }));

{
  const p = page([
    ...lines(["Transformers changed how we build language models. Their success rests", "on attention, a simple idea that scales well with data and compute and", "lets every token look at every other token in the input sequence directly."], { indentFirst: true }),
    ...lines(["A second paragraph starts here after a blank gap and an indent, and it goes", "on for a while to describe the task-specific heads that sit on top of a repre-", "sentation shared by every task, which keeps fine-tuning cheap for all of them."], { y: 650, indentFirst: true }),
    ...lines(["Each representation is shared, and each task-", "specific head is small, so a new task-specific model costs little to train with 1-", "bit weights."], { y: 600, indentFirst: true }),
  ]);
  const { paragraphs } = pdfParagraphs([p]);
  assert.equal(paragraphs.length, 3);
  assert.match(paragraphs[0], /scales well with data and compute and lets every token/);
  assert.match(paragraphs[1], /on top of a representation shared by every task/);
  assert.match(paragraphs[2], /each task-specific head is small, .* with 1-bit weights\.$/);
  ok("lines join into paragraphs; a paragraph starts after a gap or an indent; repre-|sentation is rejoined, task-|specific and 1-|bit keep their hyphen");
}
{
  const text = [run("arXiv:2401.00001v1 [cs.CL] 1 Jan 2024", 20, 300, { rot: 1 }), run("Attention", 72, 700, { eol: false }), run("1", 117, 704, { size: 6, eol: false, w: 3 }),
    run(" is what we use throughout this work, as the rest of this paper explains in detail.", 120, 700)];
  const [line] = pageLines(text, { height: 792 });
  assert.equal(line.text, "Attention is what we use throughout this work, as the rest of this paper explains in detail.");
  assert.equal(pageLines(text, { height: 792 }).length, 1);
  ok("rotated margin text (the arXiv stamp) and raised footnote marks are left out");
}
{
  const body = (n) => lines([`Page ${n} carries body text that goes on long enough to be a paragraph of its own, and it ends here.`], { y: 600 });
  const pages = [1, 2, 3, 4].map((n) => page([run("Journal of Testing · Vol. 3", 72, 760), ...body(n), run(String(n), 300, 40)]));
  const { paragraphs } = pdfParagraphs(pages);
  assert.deepEqual(paragraphs, [1, 2, 3, 4].map((n) => `Page ${n} carries body text that goes on long enough to be a paragraph of its own, and it ends here.`));
  ok("running headers repeated across pages and bare page numbers are left out");
}
{
  const { paragraphs } = pdfParagraphs([page(lines(["这是一段从版面上还原出来的中文正文，排版时在", "行尾断开，读出来时应当直接接上，中间不加空格。", "第三行也一样，句子到这里结束。"]))]);
  assert.deepEqual(paragraphs, ["这是一段从版面上还原出来的中文正文，排版时在行尾断开，读出来时应当直接接上，中间不加空格。第三行也一样，句子到这里结束。"]);
  ok("CJK lines join without a space");
  const [line] = pageLines([run("⼀条街上的⼈⾛过⻆落，看⻅⻔⼝。", 72, 700)], { height: 792 });
  assert.equal(line.text, "一条街上的人走过角落，看见门口。");
  ok("radical code points that PDFs use for common characters (⼀ ⼈ ⻆ ⻅) are folded back; full-width punctuation stays");
}
{
  const sentence = (s) => `${s} This sentence is long enough to count as prose for the filter that drops fragments.`;
  const p = page([
    ...lines([sentence("Body before the references.")], { y: 700 }),
    run("x = y + z (1)", 250, 670),
    run("Model 0.91 0.88 0.73 0.65 1.2M 340M", 72, 650),
    run("References", 72, 620, { size: 12 }),
    ...lines(["[1] A. Author and B. Author. A paper about things, 2020.", "[2] C. Author. Another paper about other things, 2021."], { y: 600 }),
    run("A Proofs of the Lemmas", 72, 560, { size: 12 }),
    ...lines([sentence("Appendix text after the references.")], { y: 540 }),
  ]);
  const { paragraphs, references } = pdfParagraphs([p]);
  assert.equal(references, true);
  assert.deepEqual(paragraphs, [sentence("Body before the references."), sentence("Appendix text after the references.")]);
  ok("the reference list is skipped up to an appendix; equations and table rows are left out");
}
{
  // BERT with BASE set below it is a name: a lowered run stays, joined to the word; a raised mark does not.
  const [line] = pageLines([run("Both BERT", 72, 700, { eol: false, w: 45 }), run("BASE", 117, 697, { size: 6, eol: false, w: 15 }), run("2", 133, 704, { size: 6, eol: false, w: 3 }),
    run(" and BERT", 137, 700, { eol: false, w: 45 }), run("LARGE", 182, 697, { size: 6, eol: false, w: 18 }), run(" outperform all systems on all tasks by a margin.", 201, 700)], { height: 792 });
  assert.equal(line.text, "Both BERTBASE and BERTLARGE outperform all systems on all tasks by a margin.");
  ok("subscripts stay with the word before them (BERTBASE); superscript marks are still left out");
}
{
  const body = ["Learning widely applicable representations of words has been an active area of research for", "decades, including non-neural and neural methods, and it goes on here until the end of it."];
  const { paragraphs } = pdfParagraphs([page([
    run("The Era of 1-bit LLMs:", 150, 725, { size: 18 }),
    ...lines(["A first paragraph that sits under the title and goes on long enough to be prose of its own,", "and it ends here with a full stop like any other paragraph does."], { y: 700 }),
    run("2.1 Unsupervised Feature-based Approaches", 72, 660, { w: 200 }),
    ...lines(body, { y: 648 }),
  ])]);
  assert.deepEqual(paragraphs, ["A first paragraph that sits under the title and goes on long enough to be prose of its own, and it ends here with a full stop like any other paragraph does.", body.join(" ")]);
  ok("a numbered heading on its own line is not glued to the paragraph below it; a large title is left out even when it ends in a colon");
}
assert.equal(pdfTitle({ Title: "Microsoft Word - draft_v3.docx" }, null), "draft_v3");
assert.equal(pdfTitle({ Title: "" }, page([run("A Big Title", 100, 700, { size: 18 }), ...lines(["Some body text that is set in a smaller size than the title is."], { y: 650 })])), "A Big Title");
ok("the title comes from the PDF's metadata, or else from the largest line at the top of page 1");

// ---- PDFs printed by Chrome, read back with pdf.js ---------------------------------------------------------
const ZH = [
  "城市的清晨总是从早点摊开始的。蒸笼掀开的一瞬间，白气扑面而来，排队的人缩着脖子，手里攥着零钱，眼睛盯着锅里翻滚的馄饨。摊主一边招呼熟客，一边把刚出锅的油条码在竹筐里，动作快得像是练过很多年。",
  "我住的那条街上有一家开了二十年的修鞋铺。老板话不多，手上的活却从不含糊。鞋跟磨歪了，他会先看你走路的样子，再决定从哪一边补起。他说鞋子坏在哪里，往往说明人走路的习惯出了什么问题。",
  "后来街道改造，修鞋铺搬到了菜市场的角落。新的位置更窄，光线也暗，但老顾客还是一个个找了过去。有人拎着皮鞋，有人抱着孩子的书包，排在小板凳前面，像是在等一个不会改变的约定。",
  "这些年我搬过好几次家，每到一个新的地方，第一件事就是去找附近的早点摊和修鞋铺。它们不起眼，却让一条街有了温度，也让一个外来的人慢慢觉得，这里也可以算作自己的地方。",
];
const EN = [
  "Small libraries in rural towns often do far more than lend books. They host tax clinics in the spring, run reading hours for toddlers on weekday mornings, and keep the only public printer for miles. When a branch closes, the loss is rarely measured in circulation numbers alone.",
  "We visited nine such branches over two winters and asked the staff what they would protect first if their budget were cut in half. Almost none of them named the collection. Most named a person, a program, or simply the hours during which the doors stayed open.",
  "This paper describes what we saw, what the staff told us, and how the numbers that funding bodies collect leave out much of the work. We close with a short proposal for counting it, written with the librarians who helped us and tested against their own records.",
];
const REFS = ["[1] A. Writer. Counting what libraries do. Library Quarterly, 2019.", "[2] B. Reader and C. Clerk. Rural branches in winter. Journal of Places, 2021."];
const html = (lang, paras, { columns = 1 } = {}) => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
  body { margin: 0; font: 11pt/1.6 ${lang === "zh" ? '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif' : "Georgia, serif"}; }
  main { column-count: ${columns}; column-gap: 24pt; } p { margin: 0 0 8pt; text-indent: 2em; text-align: justify; }
  h1 { font-size: 20pt; margin: 0 0 16pt; } h2 { font-size: 13pt; margin: 12pt 0 6pt; }
</style><h1>${lang === "zh" ? "一条街的温度" : "What Small Libraries Do"}</h1><main>
${paras.map((p) => `<p>${p}</p>`).join("\n")}
<h2>${lang === "zh" ? "参考文献" : "References"}</h2>${REFS.map((r) => `<p style="text-indent:0">${r}</p>`).join("")}
</main>`;

{
  for (const url of ["https://example.org/a/paper.pdf", "https://example.org/paper.PDF?download=1", "https://example.org/paper.pdf#page=2", "https://arxiv.org/pdf/1706.03762", "https://arxiv.org/pdf/1706.03762v5.pdf", "https://export.arxiv.org/pdf/cs/0112017"]) assert.ok(looksLikePdf(url), url);
  // A PDF.js viewer page names the file in its query; the page itself is HTML.
  for (const url of ["https://example.org/viewer.html?file=/paper.pdf", "https://arxiv.org/abs/1706.03762", "https://notarxiv.org/pdf/1706.03762", "https://example.org/pdf/1", "about:blank", ""]) assert.ok(!looksLikePdf(url), url);
  assert.equal(directPdfUrl("https://arxiv.org/pdf/1706.03762v5.pdf"), "https://arxiv.org/pdf/1706.03762v5");
  assert.equal(directPdfUrl("https://arxiv.org/pdf/1706.03762.pdf#page=3"), "https://arxiv.org/pdf/1706.03762#page=3");
  for (const url of ["https://arxiv.org/pdf/1706.03762", "https://example.org/pdf/paper.pdf", "file:///tmp/paper.pdf"]) assert.equal(directPdfUrl(url), url);
  ok("a PDF is told by its address: a .pdf path or an arXiv /pdf/ address, not a viewer page; arXiv's .pdf form is downloaded from the address it redirects to");
  assert.equal(ENGLISH, false);
  assert.ok(hanShare("Anomaly detection is an important problem that has been well-studied.") < MIN_HAN);
  assert.ok(hanShare("提升社区图书馆的使用体验,可以从空间导览三个方面入手。") > 0.9);
  assert.ok(hanShare("我们用 Transformer 和 BERT 做了 fine-tuning 实验,效果比 baseline 好。") > MIN_HAN);
  ok("English scoring is off: text that is mostly not Chinese is under the threshold, Chinese with English terms is over it");
}

const scratch = mkdtempSync(join(tmpdir(), "zhihuman-pdf-"));
const browser = await puppeteer.launch({ headless: true, enableExtensions: true, pipe: true, args: ["--no-sandbox", OFFLINE] });
let server;
try {
  const printPdf = async (markup, file) => {
    const p = await browser.newPage();
    await p.setContent(markup);
    // Repeat the text so it runs over several pages, each with the same header and a page-number footer.
    await p.evaluate(() => { const refs = document.querySelector("main h2"), body = [...document.querySelectorAll("main p")].slice(0, -2); for (let i = 0; i < 3; i++) for (const el of body) refs.before(el.cloneNode(true)); });
    const bytes = await p.pdf({ format: "A4", margin: { top: "60px", bottom: "60px", left: "56px", right: "56px" }, displayHeaderFooter: true,
      headerTemplate: '<div style="font-size:8px;width:100%;text-align:center">Fixture Press · Volume 1</div>', footerTemplate: '<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span></div>' });
    await p.close();
    writeFileSync(join(scratch, file), bytes);
    return new Uint8Array(bytes);
  };
  const readBack = async (bytes) => {
    const task = getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }), doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i); pages.push(pageInput(pg.getViewport({ scale: 1 }), (await pg.getTextContent()).items)); }
    const { info } = await doc.getMetadata();
    await task.destroy();
    return { ...pdfParagraphs(pages), title: pdfTitle(info, pages[0]), pages: pages.length };
  };
  const want = (paras) => [...paras, ...paras, ...paras, ...paras];

  const zh = await readBack(await printPdf(html("zh", ZH, { columns: 2 }), "zh.pdf"));
  assert.ok(zh.pages >= 2, `the Chinese fixture spans pages (${zh.pages})`);
  assert.deepEqual(zh.paragraphs, want(ZH));
  assert.equal(zh.references, true);
  ok(`a two-column Chinese PDF over ${zh.pages} pages reads back paragraph by paragraph, without header, page numbers or references`);

  const en = await readBack(await printPdf(html("en", EN), "en.pdf"));
  assert.deepEqual(en.paragraphs, want(EN));
  assert.equal(en.references, true);
  ok(`an English PDF over ${en.pages} pages reads back paragraph by paragraph`);

  // ---- the extension: a PDF tab, a picked file and an arXiv HTML paper -------------------------------------
  const latexml = readFileSync(new URL("./latexml-fixture.html", import.meta.url), "utf8");
  // Where the last script request (not the viewer's own load) for /paper.pdf came from: same-origin is the page itself.
  let pdfFetchedFrom = null;
  server = createServer((req, res) => {
    if (req.url === "/paper.pdf" && req.headers["sec-fetch-dest"] === "empty") pdfFetchedFrom = req.headers["sec-fetch-site"];
    if (req.url === "/paper.pdf") { res.writeHead(200, { "content-type": "application/pdf" }); res.end(readFileSync(join(scratch, "en.pdf"))); return; }
    // Served to any origin, as arXiv does: readable from the panel without cookies.
    if (req.url === "/open.pdf") { res.writeHead(200, { "content-type": "application/pdf", "access-control-allow-origin": "*" }); res.end(readFileSync(join(scratch, "en.pdf"))); return; }
    // Pages that show a PDF inside them: a preview page with little text of its own (an iframe, an embed),
    // the same with the PDF from another site, and an article that also embeds one.
    const page = (body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><meta charset="utf-8"><title>Preview</title>${body}`); };
    const elsewhere = `http://localhost:${server.address().port}`;
    // What a tab looks like once another PDF viewer has taken the file over: the document is a nearly empty page,
    // while the address still serves the PDF to a script that asks for it. The address has no .pdf, as on arXiv.
    if (req.url === "/pdf/taken-over") {
      if (req.headers["sec-fetch-dest"] === "document") { page(`<div id="viewer">Another viewer</div>`); return; }
      res.writeHead(200, { "content-type": "application/pdf" }); res.end(readFileSync(join(scratch, "en.pdf"))); return;
    }
    // A site that hands the file over once: the tab gets the PDF, a script asking again gets a verification page.
    if (req.url === "/once.pdf") {
      if (req.headers["sec-fetch-dest"] === "document") { res.writeHead(200, { "content-type": "application/pdf" }); res.end(readFileSync(join(scratch, "en.pdf"))); return; }
      page(`<h1>安全验证</h1>`); return;
    }
    // The same site with another viewer showing the PDF: the document is a nearly empty page too.
    if (req.url === "/once-taken-over.pdf") { page(`<div id="viewer"></div>`); return; }
    if (req.url === "/short.html") { page(`<p>Just a few words.</p>`); return; }
    if (req.url === "/preview.html") { page(`<h1>Paper preview</h1><iframe src="/paper.pdf" width="800" height="600"></iframe>`); return; }
    if (req.url === "/embed.html") { page(`<embed src="/paper.pdf" type="application/pdf" width="800" height="600">`); return; }
    if (req.url === "/elsewhere.html") { page(`<h1>Paper preview</h1><iframe src="${elsewhere}/paper.pdf" width="800" height="600"></iframe>`); return; }
    if (req.url === "/elsewhere-open.html") { page(`<h1>Paper preview</h1><iframe src="${elsewhere}/open.pdf" width="800" height="600"></iframe>`); return; }
    // A frame that has not loaded when the page is checked: below the fold with loading="lazy".
    if (req.url === "/lazy.html") { page(`<h1>Paper preview</h1><div style="height:6000px"></div><iframe src="/paper.pdf" width="800" height="600" loading="lazy"></iframe>`); return; }
    if (req.url === "/lazy-other.html") { page(`<h1>Short page</h1><div style="height:6000px"></div><iframe src="/html/2401.00001" width="800" height="600" loading="lazy"></iframe>`); return; }
    // A PDF.js viewer page in a frame: an HTML page whose address ends in the file's name.
    if (req.url === "/viewer.html?file=/paper.pdf") { page(`<div id="viewer">Loading…</div>`); return; }
    if (req.url === "/viewer-page.html") { page(`<h1>Paper preview</h1><iframe src="/viewer.html?file=/paper.pdf" width="800" height="600"></iframe>`); return; }
    if (req.url === "/article.html") { page(`<article><h1>What Small Libraries Do</h1>${EN.map((p) => `<p>${p}</p>`).join("")}</article><iframe src="/paper.pdf" width="800" height="600"></iframe>`); return; }
    if (req.url === "/html/2401.00001") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(latexml); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const id = await browser.installExtension(new URL("../dist", import.meta.url).pathname);
  const extension = (await browser.extensions()).get(id);
  const welcome = await browser.waitForTarget((t) => t.url().endsWith("welcome.html"));
  await (await welcome.asPage()).close();
  const tab = await browser.newPage();
  let panel = null;
  // Click the toolbar icon on the tab (which grants access to it), then 检测当前页面 in the side panel.
  const detect = async (url) => {
    await tab.goto(url, { waitUntil: "load" });
    await tab.bringToFront();
    await extension.triggerAction(tab);
    panel ??= await (await browser.waitForTarget((t) => t.url().endsWith("sidepanel.html"))).asPage();
    await panel.waitForSelector("#btn-page:not([disabled])");
    await panel.evaluate(() => { document.body.dataset.state = ""; });
    await panel.click("#btn-page");
    return finished();
  };
  const finished = async () => {
    await panel.waitForFunction(() => ["done", "error"].includes(document.body.dataset.state), { timeout: 60000 });
    return panel.evaluate(() => ({ status: document.getElementById("status").textContent, input: window.__zhAiDetect.lastInput }));
  };

  let out = await detect(`${origin}/paper.pdf`);
  assert.equal(out.status, ENGLISH ? "请先下载检测模型(见上方)。" : ENGLISH_OFF_TEXT);
  assert.equal(out.input.source, "pdf");
  assert.equal(out.input.locatable, false);
  assert.deepEqual(out.input.paragraphs, en.paragraphs);
  assert.ok(out.input.notes.includes("参考文献没有检测。"));
  ok("a PDF open in a tab is read by the side panel: the same paragraphs, references skipped, nothing to highlight");

  // Another extension showing the PDF (Adobe Acrobat's): the document is not a PDF, its address is.
  out = await detect(`${origin}/pdf/taken-over`);
  assert.equal(out.input.source, "pdf");
  assert.deepEqual(out.input.paragraphs, en.paragraphs);
  out = await detect(`${origin}/short.html`);
  assert.match(out.status, /字数不足/);
  assert.equal(viewerPdfUrl("chrome-extension://abcdefghijklmnop/viewer.html?pdfurl=https%3A%2F%2Farxiv.org%2Fpdf%2F1901.03407&pdffilename=x.pdf"), "https://arxiv.org/pdf/1901.03407");
  assert.equal(viewerPdfUrl("chrome-extension://abcdefghijklmnop/https://example.org/a.pdf"), "https://example.org/a.pdf");
  for (const url of ["https://example.org/viewer.html?pdfurl=https://x.org/a.pdf", "chrome-extension://abcdefghijklmnop/options.html", ""]) assert.equal(viewerPdfUrl(url), null);
  for (const path of ["/once.pdf", "/once-taken-over.pdf"]) {
    out = await detect(`${origin}${path}`);
    assert.match(out.status, /^这个网站没有把 PDF 再交给扩展.*打开 PDF/, path);
  }
  ok("a PDF tab that another viewer has taken over is read from its address; a short page that is not a PDF still says 字数不足; a viewer page's address gives the file's");

  // A PDF shown inside a page with little text of its own is read instead of the page: from its frame when it
  // is from the page's site, else downloaded by the panel when its site serves it to any origin.
  for (const path of ["/preview.html", "/embed.html", "/elsewhere-open.html"]) {
    pdfFetchedFrom = null;
    out = await detect(`${origin}${path}`);
    if (path !== "/elsewhere-open.html") assert.equal(pdfFetchedFrom, "same-origin", `${path}: the file is read inside its frame, not downloaded by the panel`);
    assert.equal(out.status, ENGLISH ? "请先下载检测模型(见上方)。" : ENGLISH_OFF_TEXT, path);
    assert.equal(out.input.source, "pdf-embed", path);
    assert.equal(out.input.locatable, false, path);
    assert.deepEqual(out.input.paragraphs, en.paragraphs, path);
    assert.equal(out.input.notes[0], "检测的是网页里嵌入的 PDF。", path);
  }
  ok("a PDF in an iframe or an embed on a page with little text is read in place of the page, also from another site that serves it to any origin");

  out = await detect(`${origin}/elsewhere.html`);
  assert.equal(out.status, "这个网页嵌入的 PDF 来自其他网站,扩展没有读取它的权限。可以在新标签页单独打开这个 PDF,再点「检测当前页面」。");
  out = await detect(`${origin}/article.html`);
  assert.notEqual(out.input.source, "pdf-embed");
  assert.match(out.input.paragraphs.join("\n"), /small libraries/i);
  assert.ok(out.input.notes.includes("这个网页里还嵌入了 PDF,这里只检测了网页上的文字。要检测 PDF,可以在新标签页单独打开它。"));
  ok("an embedded PDF from a site the extension may not read says to open it in its own tab; an article that also embeds a PDF is checked as an article, with a note");

  // A frame that has not loaded yet does not hold the check up: its PDF is downloaded by the panel, and a
  // short page with some other unloaded frame is still reported as too short.
  out = await detect(`${origin}/lazy.html`);
  assert.equal(out.input.source, "pdf-embed");
  assert.deepEqual(out.input.paragraphs, en.paragraphs);
  out = await detect(`${origin}/lazy-other.html`);
  assert.match(out.status, /^字数不足/);
  out = await detect(`${origin}/viewer-page.html`);
  assert.match(out.status, /^字数不足/);
  ok("a frame that has not loaded yet does not hold the check up; a viewer page in a frame is not taken for a PDF");

  // Where the tab cannot be scripted (Firefox's PDF viewer) the panel downloads the file itself, from an origin
  // it has no permission for (localhost was never granted, 127.0.0.1 was).
  const other = `http://localhost:${server.address().port}`;
  const read = (u) => panel.evaluate((u) => window.__zhAiDetect.pdfBytesFrom(u).then(String, (e) => `error: ${e.message}`), u);
  assert.equal(await read(`${other}/open.pdf`), String(readFileSync(join(scratch, "en.pdf")).length));
  assert.match(await read(`${other}/paper.pdf`), /^error: 无法下载这个 PDF/);
  ok("the direct download reads a PDF served to any origin (as arXiv serves them), and says so when the site does not allow it");

  await panel.evaluate(() => { document.body.dataset.state = ""; });
  const [chooser] = await Promise.all([panel.waitForFileChooser(), panel.click("#btn-pdf")]);
  await chooser.accept([join(scratch, "zh.pdf")]);
  out = await finished();
  assert.equal(out.input.source, "pdf-file");
  assert.equal(out.input.title, "一条街的温度");
  assert.deepEqual(out.input.paragraphs, zh.paragraphs);
  ok("a PDF file picked in the side panel is read the same way, titled by its largest heading");

  out = await detect(`${origin}/html/2401.00001`);
  assert.equal(out.input.source, "paper");
  assert.equal(out.input.title, "Counting the Work of Small Libraries");
  const text = out.input.paragraphs.join("\n");
  for (const gone of ["Alice Author", "E = m", "0.913", "Footnote text", "Bob Writer", "\\mathbf"]) assert.ok(!text.includes(gone), `left out: ${gone}`);
  assert.match(text, /We count the weight W of each visit/);
  assert.ok(out.input.notes.includes("参考文献没有检测。"));
  ok("an arXiv HTML (LaTeXML) paper is read without authors, equations, tables, footnotes or references");
} finally {
  await browser.close();
  server?.close();
  rmSync(scratch, { recursive: true, force: true });
}
console.log(`${passed} PDF tests passed`);
