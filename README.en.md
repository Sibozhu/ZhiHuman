<div align="center">
  <img src="static/icons/icon128.png" width="76" height="76" alt="ZhiHuman icon">
  <h1>ZhiHuman</h1>
  <p><strong>Check text for AI-writing signals on your own computer.</strong></p>
</div>

<p align="center">
  <strong>Core Contributors</strong> (listed alphabetically by GitHub username)<br>
  <a href="https://github.com/LC1332">@LC1332</a> · <a href="https://github.com/saltyfishtree">@saltyfishtree</a> · <a href="https://github.com/Sibozhu">@Sibozhu</a> · <a href="https://github.com/SirlyDreamer">@SirlyDreamer</a>
</p>

<p align="center">
  <a href="https://sibozhu.github.io/ZhiHuman/">Website</a> ·
  <a href="https://github.com/Sibozhu/ZhiHuman/releases">Release notes</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><strong>Install from the Chrome Web Store</strong></a> ·
  <a href="https://sibozhu.github.io/ZhiHuman/install/chrome/#manual-install">Manual ZIP install</a>
  <br>
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="https://img.shields.io/chrome-web-store/v/lpipdnncdhocbkjcdcmdbfnfmcbogdio?label=Chrome%20Extension&color=2ea44f" alt="Current Chrome Web Store version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-238636" alt="MIT"></a>
</p>

<p align="center">
  <a href="#firefox">Firefox setup</a> ·
  <a href="#tampermonkey">Tampermonkey setup</a> ·
  <a href="#dsh-web">DSH Web setup</a> ·
  <a href="https://sibozhu.github.io/ZhiHuman/install/macos/">macOS setup</a>
</p>

<!-- roadmap:begin -->
## Supported platforms

<table><tr>
<td width="33%"><a href="docs/assets/zhihu-preview.webp"><img src="docs/assets/zhihu-preview.webp" width="280" alt="An example question page with a badge beside an answer"></a><br><strong>Zhihu</strong><br>See answer badges and early scores for long posts. Authorize Zhihu Columns in Chrome to see article badges.<br><a href="#browse-zhihu-answers">Usage guide</a></td>
<td width="33%"><a href="docs/assets/bilibili-preview.webp"><img src="docs/assets/bilibili-preview.webp" width="280" alt="Example subtitle scores shown on video covers in a test page"></a><br><strong>Bilibili</strong><br>Check Chinese subtitles. Chrome shows badges on the homepage, creator profiles and search results.<br><a href="#bilibili-videos">Usage guide</a></td>
<td width="33%"><a href="docs/assets/douban-preview.webp"><img src="docs/assets/douban-preview.webp" width="280" alt="A film review test page shows an example score and a too-short label"></a><br><strong>Douban Film</strong><br>See badges on comments and reviews in film pages and lists, or beside a review title when you open it.<br><a href="#browse-douban-film-reviews">Usage guide</a></td>
</tr></table>

Screenshots show the extension on demo pages with example scores. Select a screenshot to enlarge it.

## Platform and language progress

| Status | Work | Progress |
| --- | --- | --- |
| Released | One place for platform badges | [v0.19.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.19.0) |
| Released | Douban Film support shipped | [v0.18.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.18.0) |
| Pull request | Pick Bilibili subtitles by language | [PR #55](https://github.com/Sibozhu/ZhiHuman/pull/55) |
| Help wanted | Support public article pages | [Juejin](https://github.com/Sibozhu/ZhiHuman/issues/63) · [CSDN](https://github.com/Sibozhu/ZhiHuman/issues/64) · [Xiaohongshu](https://github.com/Sibozhu/ZhiHuman/issues/68) |
| Evaluation | English false-positive testing | [Share samples](https://github.com/Sibozhu/ZhiHuman/issues/66) |

Detection currently supports Chinese. English detection is paused while we evaluate false positives. Public samples in English and other languages are welcome.

[Full roadmap in Chinese](ROADMAP.md) · [Progress on the project website](https://sibozhu.github.io/ZhiHuman/roadmap/)
<!-- roadmap:end -->

## Install and get started

Every channel except the macOS desktop app runs the model in the browser. The first model download is about 653 MB. Text under 200 characters is marked **字数不足** (Too short).

### Chrome extension

1. In Chrome 121 or newer, open the [Chrome Web Store listing](https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio), select **Add to Chrome**, and confirm.
2. A welcome page opens after installation: select **打开侧边栏并下载** (Open the side panel and download). You can also open **ZhiHuman** from the Chrome toolbar's extensions menu and select **下载模型** (Download model) in the side panel.
3. Check a page, a selection, or pasted text. On Zhihu, badges appear beside answers without the side panel open. To highlight flagged sentences, turn on **在网页中高亮** (Highlight on the page) in the side panel. Then expand a scored answer (阅读全文) or click its badge. To score Zhihu only while the side panel is open, turn off **关闭侧边栏后继续检测** (Also check with the side panel closed).

Chrome automatically updates the store version. [Full Chrome guide (Chinese)](https://sibozhu.github.io/ZhiHuman/install/chrome/) · [Manual ZIP installation (Chinese)](https://sibozhu.github.io/ZhiHuman/install/chrome/#manual-install)

### Tampermonkey

1. [Allow user scripts](https://www.tampermonkey.net/faq.php?locale=en&q=Q209) in the Tampermonkey extension settings.
2. In **Dashboard → Utilities → Import from URL**, paste the [script URL](https://sibozhu.github.io/ZhiHuman/downloads/zhihuman-zhihu.user.js) and confirm.
3. On Zhihu, select **人乎** (ZhiHuman) in the bottom right and then **准备模型** (Prepare model). Badges appear as you browse.

[Full Tampermonkey guide (Chinese)](https://sibozhu.github.io/ZhiHuman/install/tampermonkey/)

### Firefox

1. In Firefox 128 or newer, download the [Firefox package](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-firefox.zip). Do not unzip it.
2. Open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and choose the ZIP.
3. A welcome page opens after installation: select **打开侧边栏并下载** (Open the sidebar and download). You can also click the **ZhiHuman** toolbar icon and select **下载模型** (Download model) in the sidebar.
4. Check a page, a selection, or pasted text. On Zhihu, badges appear beside answers.

The Firefox build is not on addons.mozilla.org yet. A temporary add-on has to be loaded again (step 2) after Firefox restarts; the downloaded model is kept. Inference runs on a single CPU thread and is slower than the GPU path in Chrome. Clicking a 下载模型 or 未检测 badge on Zhihu cannot open the sidebar: click the toolbar icon instead. [Full Firefox guide (Chinese)](https://sibozhu.github.io/ZhiHuman/install/firefox/)

### DSH Web

1. Have a DeepSeek Harness Web profile ready. Follow the [full guide](https://sibozhu.github.io/ZhiHuman/install/dsh/) to create one. Tested with DSH `0.2.2-rc.5`.
2. Run these commands with your Web profile name in place of `zhihuman-web`.

   ```sh
   dsh plugin --profile zhihuman-web add https://sibozhu.github.io/ZhiHuman/downloads/zhihuman-dsh.tgz
   dsh --profile zhihuman-web
   ```

3. Open **人乎 · ZhiHuman** in the DSH Web sidebar. Select **准备模型** (Prepare model), paste text, and select **检测文字** (Check text).

[Full DSH Web guide and package (Chinese)](https://sibozhu.github.io/ZhiHuman/install/dsh/)

> **English checking is switched off for now.** The current model flags a large share of human-written English, papers from before language models included, so text that is mostly not Chinese is not checked until an improved model ships. English papers and discussion pages show a message saying so; Chinese PDFs are checked as described below.

### macOS desktop app

A menu bar widget for text outside the browser: a selection in WeChat, Notes, Word or a PDF reader, or text on screen that cannot be copied. It uses the same model and runs entirely on the Mac; no text is uploaded. English checking is off, as in the extension.

[Download the installer (Apple silicon / Intel)](https://sibozhu.github.io/ZhiHuman/install/macos/#download). Open the `.dmg` and drag **人乎** into **Applications**.

| What it needs | Details |
| --- | --- |
| System | macOS 13 or later, on Apple silicon or Intel |
| Download and disk space | The model is about 653 MB and is converted on the Mac after downloading, which needs about 1.3 GB of free space while it runs. If the browser extension has already downloaded the model, the app uses that copy instead |
| Two permissions, both optional | **Accessibility**: read the text selected in other apps; without it the shortcut checks the clipboard instead. **Screen Recording** (named Screen & System Audio Recording on recent macOS): frame text on screen. Pasting text or dropping a .txt / .md file needs no permission |
| The first open has to be allowed once | The app has no paid Apple developer signature and is not notarised, so macOS blocks it the first time. Select **Open Anyway** in **System Settings → Privacy & Security**; the guide below has the steps. The source is public |

- <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>D</kbd>: check the selected text. The result opens next to the pointer.
- <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>S</kbd>: frame an area of the screen; the text in it is recognised on the Mac and checked.

[Full macOS guide: install, first open, permissions, updating and uninstalling (Chinese)](https://sibozhu.github.io/ZhiHuman/install/macos/) · [desktop/README.md](desktop/README.md) (Chinese)

## PDFs and papers

Open a PDF in Chrome (an `arxiv.org/pdf/…` paper, for example), click the ZhiHuman toolbar icon, then **检测当前页面**. The side panel reads the whole file (the first 80 pages, up to 60 MB), rebuilds its paragraphs from the layout, leaves out running heads, page numbers, equations, tables, figure text and the reference list, and scores the rest like an article. Results are shown in the side panel only; nothing is highlighted inside the PDF. Scanned PDFs without a text layer cannot be checked.

A PDF embedded in a web page (a paper's preview page, for example) can be checked too: when the page has under 200 characters of its own, the extension reads the embedded PDF instead. If the PDF comes from another site that does not allow it to be read, open it in its own tab and check it there.

For a PDF on your computer, click **打开 PDF** under the text box or drop the file on the side panel. arXiv's HTML version (`arxiv.org/html/…`) is read as a web page, without authors, equations, tables, footnotes and references, and can be highlighted.

## Bilibili videos

Open a Bilibili video page (`www.bilibili.com/video/BV…`), click the ZhiHuman toolbar icon, then **检测当前页面**. The side panel reads the video's subtitles and scores them: a Chinese track the uploader provided if there is one, otherwise Bilibili's AI subtitles (automatic speech recognition). Chinese subtitles that Bilibili machine-translated from another language are not checked: machine-translated text is AI-written whoever spoke. For a video in several parts, the part being shown is checked. Click a flagged passage to take the video there.

- **Chrome cover badges**. Open **自动标记** (Automatic badges) in the side panel, enable **哔哩哔哩** and grant access to the main site, creator spaces and search. If you enabled badges in an earlier version, use the extra permission button below the switch. Visible videos are checked in turn using the beginning of their subtitles. All tabs share one rate limit.
- Only videos with subtitles can be checked. Bilibili gives subtitles to logged-in users only; when you are not logged in, the side panel asks you to log in first.
- Bilibili's AI subtitles have no punctuation, so their results are given per passage (about 80 to 300 characters); punctuated uploaded subtitles are scored per sentence. Nothing is highlighted on the page.
- Only the subtitle text is checked: a video read from an AI-written script is more likely to show AI signals; unscripted speech usually does not. Recognition errors in AI subtitles affect the result.
- Select text on a video page (the description, for example) and check the page to score only that text.

## Browse Zhihu answers

In Chrome, open **自动标记** (Automatic badges) and select **授权专栏文章页** under Zhihu to enable badges next to column titles. Long answers show a preview before the score for the analyzed portion arrives.

In newer builds, `…` means waiting or processing. Hover for the current step. A score like `67% AI…` is provisional. If processing stops early, `仅开头 67% AI` covers only the opening portion.

The Chrome extension and Tampermonkey show a badge per Zhihu answer. The home feed and search results show badges to the right of card titles. Narrow cards can wrap the badge onto the next line. On question pages, badges are right-aligned below each answer's author row. More answers are queued as you scroll.

Checking requires at least **200 letters or digits**, including Han characters. Short inputs show **字数不足** (Too short). Hover for the score and the portion of text checked. A collapsed card may expose only an excerpt. Expand it to check more of the text. For long answers, the badge indicates how much of the beginning was checked.

The percentage is the share of checked text covered by flagged sentences. Use the result as a reading aid. The model can miss AI writing and flag human writing. In the Chrome extension, select an answer's text and check the page to see sentence-level details.

## Browse Douban film reviews

After preparing the model, open a Douban film, short-comment, or review list page. Comments on screen are checked first. Open a review to see its badge beside the title. If the review text matches, the detail page reuses the list result.

Reviews over 6,000 characters (2,400 when another visible review is waiting) get a preliminary score that updates once the full review has been checked. Text under 200 letters or digits is marked **字数不足** (Too short). Use **检测当前页面** (Check current page) in the sidebar for book reviews, music reviews, and public group posts.

The sidebar settings let you turn off **自动标记 → 豆瓣电影** (Douban film review badges) and see how long detection took under **检测速度** (Detection speed). When updating to v0.18.0, Chrome may prompt you to allow access to `movie.douban.com`.

## Allowlist and false positives

If you have evidence of a false positive, [submit an allowlist request](https://sibozhu.github.io/ZhiHuman/submit/). Approved content is marked **已核验** (Verified) in the Chrome extension. Tampermonkey also uses the [allowlist](https://sibozhu.github.io/ZhiHuman/allowlist/) on Zhihu. The side panel offers **仍然检测** (Check anyway).

- Anyone can nominate a single answer, article, or web page. The request needs evidence others can check, such as an archived copy from before November 30, 2022.
- Authors and site owners can cover their own writing up to a cut-off date after proving ownership. Later writing is still checked, and its badge notes that the author was reviewed.
- The Chrome extension links to a prefilled request form below a page result. You can also add a file under [`allowlist/entries/`](allowlist/entries/) and open a pull request. See [allowlist/README.md](allowlist/README.md) (in Chinese) for the format and review rules.

## Local inference and privacy

- Checked text and results stay in the browser. The Chrome extension uses WebGPU when available and falls back to WASM on the CPU.
- Model downloads can switch between Hugging Face and ModelScope and resume after an interruption. Chrome verifies the files with SHA-256. You can remove the model from the side panel.
- The extension includes the allowlist and downloads updates at most once a day. Matching happens locally. Opening the prefilled review form sends the detected page URL and title to GitHub.
- To check a PDF, the extension requests the file once more from the site that serves it (the same request the browser made to open it) and parses it in the side panel. The file is not sent anywhere else.
- To check a Bilibili video, the extension asks Bilibili for the video's details and subtitles from the video page (the same requests the player makes to show subtitles, with your Bilibili login). The subtitles are checked in the side panel and not sent anywhere else.
- The toolbar action grants access to the current page. Badges use site access for `www.zhihu.com` and `movie.douban.com`. Requests for public film reviews go directly to Douban at a limited rate, with credentials and the referring URL omitted.

[Privacy policy (Chinese)](https://sibozhu.github.io/ZhiHuman/privacy/)

## Build from source

Use Node.js 22.12 or newer.

```bash
npm ci
npm run build
npm test
```

The build produces an unpacked extension in `dist/` and compiles the allowlist in `allowlist/entries/` into the side panel. `npm run site` builds the preview into `_site/`. GitHub Pages publishes from `docs/` on `main`. For website or allowlist updates, a maintainer runs `npm run site:docs` and includes the generated files in the pull request before merging. The tests cover the allowlist, question-page badges, scroll loading, hashing, and numeric conversion. Maintainers can run `python3 scripts/package.py` to package a production build as `release/zhihuman-chrome.zip` for GitHub releases and `release/zhihuman-chrome-web-store.zip` for the Chrome Web Store. `npm run store:check` reports what the store currently has and whether the store ZIP can be submitted; `npm run store:submit -- --confirm` uploads it and submits it for review. See the top of `scripts/publish-store.mjs` for where credentials go.

Include your Chrome version, extension version, and steps to reproduce when reporting a bug. [Open an issue](https://github.com/Sibozhu/ZhiHuman/issues/new)

Run `npm run integrations` to rebuild the hosted detector, userscript, and DSH bundle. For a new integration release, bump the version in `integrations/dsh/package.json` and commit the generated `docs/` files.

## License

The original extension source is MIT-licensed. The ZIP includes the inference graph. Model parameters and the tokenizer are downloaded on first use and retain their upstream terms. [MIT license](LICENSE) · [Third-party notices and model attribution](THIRD_PARTY_NOTICES.md)
