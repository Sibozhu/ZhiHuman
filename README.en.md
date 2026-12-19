<p align="center">
  <a href="https://zhihuman.web.app/"><img src="site/hero/readme-en.svg" alt="ZhiHuman · See AI writing signals as you read."></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="https://img.shields.io/chrome-web-store/v/lpipdnncdhocbkjcdcmdbfnfmcbogdio?label=Chrome%20Web%20Store&color=2563eb&style=flat-square&cacheSeconds=300" alt="Chrome Web Store"></a>
  <!-- edge:begin --><a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fbihdgkdhgfdmdonaigiopfidkcfbhgpo&query=%24.version&prefix=v&label=Microsoft%20Edge%20Add-ons&color=087f83&style=flat-square&cacheSeconds=300" alt="Microsoft Edge Add-ons"></a><!-- edge:end -->
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-238636?style=flat-square" alt="MIT"></a>
</p>

> **ZhiHuman is not meant for screening academic papers or coursework.** It can still check a paper, but its results are only a reading aid and cannot be used to establish academic misconduct.

<p align="center">
  <strong>On-device</strong> · 200+ characters · ~653 MB
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="site/hero/chrome-en.svg" alt="Add to Chrome"></a>&nbsp;
  <a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="site/hero/edge-en.svg" alt="Add to Edge"></a>&nbsp;
  <a href="https://zhihuman.web.app/install/chrome/#manual-install"><img src="site/hero/zip-en.svg" alt="Install ZIP"></a>
</p>

<p align="center">
  <a href="#microsoft-edge">Edge setup</a> ·
  <a href="#firefox">Firefox</a> ·
  <a href="#tampermonkey">Tampermonkey</a> ·
  <a href="#dsh-web">DSH&nbsp;Web</a> ·
  <a href="https://zhihuman.web.app/install/macos/">macOS</a>
</p>

---

<p align="center">
  <a href="https://zhihuman.web.app/">Site</a> ·
  <a href="https://github.com/Sibozhu/ZhiHuman/releases">Releases</a> ·
  <a href="#platform-and-language-progress">Tasks</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <sub><strong>Core contributors</strong> · Alphabetical by GitHub username</sub><br>
  <sub><a href="https://github.com/LC1332">@LC1332</a> &nbsp; <a href="https://github.com/saltyfishtree">@saltyfishtree</a> &nbsp; <a href="https://github.com/Sibozhu">@Sibozhu</a> &nbsp; <a href="https://github.com/SirlyDreamer">@SirlyDreamer</a></sub>
</p>

<!-- roadmap:begin -->
## Supported platforms

Illustrations use fictional content and example scores. Select an image to enlarge it.

**Zhihu**　See answer badges and early scores for long posts. Authorize Zhihu Columns in Chrome to see article badges. [Usage guide](#browse-zhihu-answers)

[![An example question page with a badge beside an answer](docs/assets/zhihu-preview.webp)](docs/assets/zhihu-preview.webp)

**Bilibili**　Check Chinese subtitles. Chrome shows badges on the homepage, creator profiles and search results. [Usage guide](#bilibili-videos)

[![Video covers show a subtitle score and three processing dots](docs/assets/bilibili-preview.webp)](docs/assets/bilibili-preview.webp)

**Douban reviews and community posts**　Check movie, book, music, game and theatre reviews, plus supported community posts. [Usage guide](#browse-douban-reviews)

[![A score next to a film review and a short comment marked too short](docs/assets/douban-preview.webp)](docs/assets/douban-preview.webp)

**Reading the badges** · The dots move continuously through queuing, reading and inference. Hover for progress. A score like `67% AI…` is provisional. If processing stops early, `仅开头 67% AI` covers only the opening portion.

## Platform and language progress

| Status | Work | Progress |
| --- | --- | --- |
| Released | Available on Microsoft Edge Add-ons | [v1.6.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.6.1) |
| Released | ZhiHuman 0.9 and subtitle scores on Bilibili | [v1.6.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.6.0) |
| Released | One-step site access | [v1.5.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.5.0) |
| Released | One control for usage statistics | [v1.4.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.4.1) |
| Released | Daily counts in Beijing time | [v1.4.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.4.0) |
| Released | Optional usage totals by platform | [v1.3.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.3.0) |
| Released | Prioritize what you’re reading and download the model in the background | [v1.2.2](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.2.2) |
| Released | Try sample answers while the model downloads | [v1.1.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.1.0) |
| Released | Browser extensions now use the ZhiHuman 0.8 model | [v1.0.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.0.0) |
| Released | All three signal ranges at a glance | [v0.24.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.24.1) |
| Released | Signal distribution in your activity | [v0.24.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.24.0) |
| Released | Usage statistics and the appeals board | [v0.23.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.23.0) |
| Released | Seven-day trend card and local activity | [v0.21.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.21.0) |
| Released | Douban works and community pages | [v0.20.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.20.0) |
| Released | One place for platform badges | [v0.19.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.19.0) |
| Pull request | Pick Bilibili subtitles by language | [PR #55](https://github.com/Sibozhu/ZhiHuman/pull/55) |
| Help wanted | Support public article pages | [Juejin](https://github.com/Sibozhu/ZhiHuman/issues/63) · [CSDN](https://github.com/Sibozhu/ZhiHuman/issues/64) · [Xiaohongshu](https://github.com/Sibozhu/ZhiHuman/issues/68) |
| Evaluation | English false-positive testing | [Share samples](https://github.com/Sibozhu/ZhiHuman/issues/66) |

Detection currently supports Chinese. English detection is paused while we evaluate false positives. Public samples in English and other languages are welcome.

[Full roadmap in Chinese](ROADMAP.md) · [Progress on the project website](https://zhihuman.web.app/roadmap/)
<!-- roadmap:end -->

## Install and get started

Every channel except the macOS desktop app runs the model in the browser. The first model download is about 653 MB. Text under 200 characters is marked **字数不足** (Too short).

### Chrome extension

If the store is unavailable, [install the official ZIP](https://zhihuman.web.app/install/chrome/#manual-install). [Try the examples](https://zhihuman.web.app/#install)

1. In Chrome 121 or newer, open the [Chrome Web Store listing](https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio), select **Add to Chrome**, and confirm.
2. Starting with v1.1.0, the model (about 653 MB) downloads automatically from ModelScope on first install. In v1.5.0 or later, select **一键授权** on the welcome page to grant access to Zhihu Columns and Bilibili together. Skipping keeps the main Zhihu site and Douban available. In v1.2.2 or later, open **ZhiHuman** from the toolbar to check progress or pause the download. Closing both the welcome page and the sidebar keeps the download running. After a browser restart, select **继续下载** (Resume) in the sidebar.
3. Check a page, a selection, or pasted text. On Zhihu, badges appear beside answers without the side panel open. To highlight flagged sentences, turn on **在网页中高亮** (Highlight on the page) in the side panel. Then expand a scored answer (阅读全文) or click its badge. To score Zhihu only while the side panel is open, turn off **关闭侧边栏后继续检测** (Also check with the side panel closed).

> If the browser reports data saver, a cellular connection or offline status, select **下载模型** (Download model) when online. Some phone hotspots may go undetected. In v1.0.0, select **打开侧边栏并下载** (Open the side panel and download).

Select **今日检测** (Today) at the top of the side panel to see the count and share of full checks in each AI signal range. The table shows all three counts for each platform and highlights the most frequent ranges, including ties. The chart appears after 20 full checks in the selected 7 or 28 days. These counts by day, platform and range stay on this device and start with v0.24.0. You can also see manual and automatic checks by count, sources and a 13-week activity calendar. You can clear these local counters at any time. Private windows are excluded.

From v0.23.0, basic usage statistics are on by default in the Chrome extension. You can turn them off from the notice card in the side panel or in settings. About half an hour after you start using it, once five checks have accumulated, it sends the first batch of totals for checks, manual checks, characters, active days and the score distribution to the ZhiHuman statistics service (which runs on Google's cloud). Each subsequent regular batch contains at least five checks and goes out at most once every 24 hours. Starting in v1.0.0, each batch also includes the Beijing calendar date of its latest check to distinguish same-day activity from delayed reports. The time of day is omitted. Every batch carries a random batch ID and this installation's random ID, used only to recognise a batch that is sent again, enforce delivery limits and count daily active installations. Turning statistics off deletes the installation ID together with any unsent counts. Basic statistics never include your account, text or URLs, nor post IDs or reading actions.

From 1.4.0, usage statistics are on by default and include two separate breakdowns. One contains daily check counts and a first-contribution flag per installation for the current and previous seven Beijing dates. The other contains counts and sums of AI signal scores for Zhihu, Bilibili, Douban and other sources across the batch. No individual timestamps or past local history are added. Existing opt-outs are respected. Turning usage statistics off clears pending data. [Details](https://zhihuman.web.app/privacy/#platforms)

From v1.4.1 on Chrome and Edge, usage statistics include early delivery by default. Previous opt-outs are preserved. Cloudflare forwards aggregate-only batches to Google. Once the service confirms eligibility in a regular receipt, 50 new checks trigger a 15–30 minute wait. At most one extra batch can be sent in 24 hours, at least two hours apart from any other batch. Sharing post information pauses early delivery.

The separate option "分享检测过的帖子信息" (share information about detected posts) is off by default, and the side panel asks about it separately. If you agree, the same batch also carries a record for each post that was detected automatically. Its main fields are: platform, post ID, title, author, publish time, counts such as likes and comments, the score and the number of characters scored, whether you expanded or opened the post, and a fingerprint from which the text cannot be recovered (anyone who has the same text can compute the same fingerprint); the privacy policy has the full list. Records never include the text, and nothing is recorded in private windows. ZhiHuman does not read the account you are signed in to; if the detected post is one you wrote yourself, the author field is you. Records leave in the same batch as the basic statistics, and that batch carries the installation ID; the statistics service does not store that ID with the post records. It does keep rate-limit entries and receipts, so for a while after a delivery a maintainer who can read its database could match a batch, by its time, to a digest of an installation's random ID; ZhiHuman does not do this and does not use it to identify anyone. Records are kept long-term, cannot be withdrawn per person once sent, and are summed up by author (only the maintainer can see that). Records waiting to be sent can be inspected and deleted one by one in settings under “查看并删除待发记录”. Authors can ask for records about their posts to be deleted by email to [siboz1995@gmail.com](mailto:siboz1995@gmail.com) (not public) or in this project's issues (public); the maintainer then also adds the author to a do-not-record list. [Privacy policy (Chinese)](https://zhihuman.web.app/privacy/#stats)

Test builds once collected a small set of records in an older format, without title or author. New versions no longer send them and the statistics service no longer accepts them; the ones already received remain stored there and are not shown.

Chrome automatically updates the store version. [Full Chrome guide (Chinese)](https://zhihuman.web.app/install/chrome/) · [Manual ZIP installation (Chinese)](https://zhihuman.web.app/install/chrome/#manual-install)

### Microsoft Edge

[Install ZhiHuman from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo) for automatic updates. If you already use the ZIP, disable the unpacked copy at `edge://extensions` first to avoid duplicate badges.

[Edge guide (Chinese)](https://zhihuman.web.app/install/edge/) · [Download the Edge ZIP](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-edge.zip) · [Edge privacy](https://zhihuman.web.app/privacy/edge/#english)

**Manual installation**  Extract the ZIP. Open `edge://extensions`, enable **Developer mode**, select **Load unpacked** and choose the folder containing `manifest.json`. Update manual installations yourself.

### Tampermonkey

1. [Allow user scripts](https://www.tampermonkey.net/faq.php?locale=en&q=Q209) in the Tampermonkey extension settings.
2. In **Dashboard → Utilities → Import from URL**, paste the [script URL](https://zhihuman.web.app/downloads/zhihuman-zhihu.user.js) and confirm.
3. On Zhihu, select **人乎** (ZhiHuman) in the bottom right and then **准备模型** (Prepare model). Badges appear as you browse.

[Full Tampermonkey guide (Chinese)](https://zhihuman.web.app/install/tampermonkey/)

### Firefox

1. In Firefox 128 or newer, download the [Firefox package](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-firefox.zip). Do not unzip it.
2. Open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and choose the ZIP.
3. The model downloads automatically from ModelScope on first install. Open **ZhiHuman** from the toolbar to check progress, pause or resume in the sidebar. If the download has not started, select **下载模型** (Download model).
4. Check a page, a selection, or pasted text. On Zhihu, badges appear beside answers.

The Firefox build is not on addons.mozilla.org yet. A temporary add-on has to be loaded again (step 2) after Firefox restarts; the downloaded model is kept. Inference runs on a single CPU thread and is slower than the GPU path in Chrome. Clicking a 下载模型 or 未检测 badge on Zhihu cannot open the sidebar: click the toolbar icon instead. [Full Firefox guide (Chinese)](https://zhihuman.web.app/install/firefox/)

### DSH Web

1. Have a DeepSeek Harness Web profile ready. Follow the [full guide](https://zhihuman.web.app/install/dsh/) to create one. Tested with DSH `0.2.2-rc.5`.
2. Run these commands with your Web profile name in place of `zhihuman-web`.

   ```sh
   dsh plugin --profile zhihuman-web add https://zhihuman.web.app/downloads/zhihuman-dsh.tgz
   dsh --profile zhihuman-web
   ```

3. Open **人乎 · ZhiHuman** in the DSH Web sidebar. Select **准备模型** (Prepare model), paste text, and select **检测文字** (Check text).

[Full DSH Web guide and package (Chinese)](https://zhihuman.web.app/install/dsh/)

### macOS desktop app

Download the DMG and drag ZhiHuman to Applications. Check selections, screenshots and pasted text on macOS 13 or newer. See the [installation and permissions guide](https://zhihuman.web.app/install/macos/).

## PDFs and papers

Open a PDF in Chrome (an `arxiv.org/pdf/…` paper, for example), click the ZhiHuman toolbar icon, then **检测当前页面**. The side panel reads the whole file (the first 80 pages, up to 60 MB), rebuilds its paragraphs from the layout, leaves out running heads, page numbers, equations, tables, figure text and the reference list, and scores the rest like an article. Results are shown in the side panel only; nothing is highlighted inside the PDF. Scanned PDFs without a text layer cannot be checked.

A PDF embedded in a web page (a paper's preview page, for example) can be checked too: when the page has under 200 characters of its own, the extension reads the embedded PDF instead. If the PDF comes from another site that does not allow it to be read, open it in its own tab and check it there.

For a PDF on your computer, click **打开 PDF** under the text box or drop the file on the side panel. arXiv's HTML version (`arxiv.org/html/…`) is read as a web page, without authors, equations, tables, footnotes and references, and can be highlighted.

## Bilibili videos

Scores labeled **字幕** refer to subtitle text. A red **B 站标注 · 含 AI** badge shows Bilibili’s video declaration. Hover to see the subtitle score. On video pages, hover near the view count to access appeals.

Open a Bilibili video page (`www.bilibili.com/video/BV…`), click the ZhiHuman toolbar icon, then **检测当前页面**. The side panel reads the video's subtitles and scores them: a Chinese track the uploader provided if there is one, otherwise Bilibili's AI subtitles (automatic speech recognition). Chinese subtitles that Bilibili machine-translated from another language are not checked: machine-translated text is AI-written whoever spoke. For a video in several parts, the part being shown is checked. Click a flagged passage to take the video there.

- **Chrome and Edge cover badges**. Open **自动标记** (Automatic badges) in the side panel, enable **哔哩哔哩** and grant access to the main site, creator spaces and search. If the toolbar shows **缺** after an update, click the extension icon and select **补齐授权**. Open Bilibili pages pick up the change without a reload. Visible videos are checked in turn using the beginning of their subtitles. All tabs share one rate limit.
- Only videos with subtitles can be checked. Bilibili gives subtitles to logged-in users only; when you are not logged in, the side panel asks you to log in first.
- Bilibili's AI subtitles have no punctuation, so their results are given per passage (about 80 to 300 characters); punctuated uploaded subtitles are scored per sentence. Nothing is highlighted on the page.
- Only the subtitle text is checked: a video read from an AI-written script is more likely to show AI signals; unscripted speech usually does not. Recognition errors in AI subtitles affect the result.
- Select text on a video page (the description, for example) and check the page to score only that text.

## Browse Zhihu answers

In Chrome, access to Zhihu columns is part of the Zhihu switch under **自动标记** (Automatic badges): switching Zhihu on asks for it, and so does the first click on **检测当前页面** on a column article; once allowed, badges also appear next to column titles. Long answers show a preview before the score for the analyzed portion arrives.

The Chrome extension and Tampermonkey show a badge per Zhihu answer. The home feed and search results show badges to the right of card titles. Narrow cards can wrap the badge onto the next line. On question pages, badges are right-aligned below each answer's author row. More answers are queued as you scroll.

Checking requires at least **200 letters or digits**, including Han characters. Short inputs show **字数不足** (Too short). Hover for the score and the portion of text checked. A collapsed card may expose only an excerpt. Expand it to check more of the text. For long answers, the badge indicates how much of the beginning was checked.

The percentage is the share of checked text covered by flagged sentences. Use the result as a reading aid. The model can miss AI writing and flag human writing. In the Chrome extension, select an answer's text and check the page to see sentence-level details.

## Browse Douban reviews

After preparing the model, open a movie, book, album, game or theatre production on Douban, or its comments or reviews page. Comments on screen are checked first. Open a review to see its badge beside the title. If the review text matches, the detail page reuses the list result.

Reviews over 6,000 characters (2,400 when another visible review is waiting) get a preliminary score that updates once the full review has been checked. Text under 200 letters or digits is marked **字数不足** (Too short). For folded reviews, the extension requests public text from the same Douban section at a limited rate. If access is restricted, requests to that section pause. Game guides and reviews get separate badges. Search supports direct and wrapped links, plus dynamically loaded excerpts. Plain catalog entries are skipped. Cross-site links are never fetched automatically. **摘要** marks an excerpt score.

Group lists prioritize visible public topics. A post that explicitly requires login shows **全文不可用**. Site limits and repeated failures show **暂缓读取** with an estimated resume time on hover. On a guest-readable topic page, the post and long replies are checked separately. If public access cannot be confirmed while signed in, select text manually. Supported layouts include reading notes, diaries, status updates, the home feed, event descriptions and Doulist recommendations. Short replies and short updates stay unmarked. Marked-up quotes and reposts are skipped, but plain-text quotations can still influence the result.

The sidebar settings let you turn off **自动标记 → 豆瓣** (Douban badges) and see how long detection took under **检测速度** (Detection speed). When updating to v0.20.0, your browser may ask for access to `book.douban.com`, `music.douban.com` and `www.douban.com`.

## Appeals board (申诉公示)

If you think ZhiHuman wrongly flagged a post as AI-written, put it on the [appeals board](https://zhihuman.web.app/allowlist/) and let readers vote on their impression. ZhiHuman does not rate appeals or draw conclusions, and votes never change detection. The rules are on the board.

- Zhihu answers and column articles, Bilibili videos, and Douban film, book, music and long reviews can be appealed. Appeals are anonymous and the submitter writes nothing: only an excerpt of at most 300 characters and the link to the original.
- From 0.23.0, the extension shows **认为误报？去申诉** (Think it is a false positive? Appeal) beside the result for such a post while the board takes one-click appeals. It opens the submit page in a new tab with the post's link and an excerpt from the start of the checked text filled in; nothing is sent until you confirm. You can also paste a link and an excerpt on the [submit page](https://zhihuman.web.app/review/new/).
- Appealed posts are still checked. A badge on the page shows only its score; with the pointer on it (or the keyboard), one small chip comes out: **有人申诉** (Appealed) for an appealed post, opening its appeal page, or **申诉** (Appeal) for a post that can be appealed in one click, opening the submit page. In the side panel these entries show below a result without hovering.

## Local inference and privacy

- Checked text stays in the browser; for statistics, see above. The Chrome extension uses WebGPU when available and falls back to WASM on the CPU.
- The extension downloads ZhiHuman 0.9 from ModelScope and can resume interrupted downloads. Starting in v1.6.0, installed models update in the background. The update from 0.8 to 0.9 downloads about 618 MB. When offline or using a detected cellular network or data saver, start the update later in the sidebar. Chrome verifies the files with SHA-256. You can remove the model from the side panel.
- At most once a day the extension downloads the public list of appealed posts from the project website. It holds only truncated hashes of post IDs and is matched locally against the posts you see. The request comes from the extension's own pages, omits credentials and the referring URL, and says nothing about what you read. A web page opens only when you click **有人申诉** or **认为误报**; what **认为误报** carries is put after the `#` of the address, which is not sent to any server, and is sent only after you confirm on the page. That address, excerpt included, stays in your browser history.
- To check a PDF, the extension requests the file once more from the site that serves it (the same request the browser made to open it) and parses it in the side panel. The file is not sent anywhere else.
- To check a Bilibili video, the extension asks Bilibili for the video's details and subtitles from the video page (the same requests the player makes to show subtitles, with your Bilibili login). Subtitles are processed locally, including in the background when cover badges are enabled.
- The toolbar action grants access to the current page. Badges use site access for `www.zhihu.com`, `movie.douban.com`, `book.douban.com`, `music.douban.com` and `www.douban.com`. Requests for public reviews, reading notes, diaries and group posts go directly to Douban at a limited rate, with credentials and the referring URL omitted.

[Privacy policy (Chinese)](https://zhihuman.web.app/privacy/)

## Build from source

[Development, testing and packaging guide](BUILD.en.md)

## License

The original extension source is MIT-licensed. The ZIP includes the inference graph. Model parameters and the tokenizer are downloaded on first use and retain their upstream terms. [MIT license](LICENSE) · [Third-party notices and model attribution](THIRD_PARTY_NOTICES.md)
