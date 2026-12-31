<p align="center">
  <a href="https://zhihuman.web.app/"><img src="site/hero/readme-en.webp" alt="ZhiHuman · See AI writing signals as you read."></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="https://img.shields.io/chrome-web-store/v/lpipdnncdhocbkjcdcmdbfnfmcbogdio?label=Chrome%20Web%20Store&color=2563eb&style=flat-square&cacheSeconds=300" alt="Chrome Web Store"></a>
  <!-- edge:begin --><a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fbihdgkdhgfdmdonaigiopfidkcfbhgpo&query=%24.version&prefix=v&label=Microsoft%20Edge%20Add-ons&color=087f83&style=flat-square&cacheSeconds=300" alt="Microsoft Edge Add-ons"></a><!-- edge:end -->
  <a href="https://addons.mozilla.org/en-US/firefox/addon/%E4%BA%BA%E4%B9%8E/"><img src="https://img.shields.io/amo/v/3174543?label=Firefox%20Add-ons&color=7c3aed&style=flat-square&cacheSeconds=300" alt="Firefox Add-ons"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-238636?style=flat-square" alt="MIT"></a>
</p>

> **ZhiHuman is not meant for screening academic papers or coursework.** It can still check a paper, but its results are only a reading aid and cannot be used to establish academic misconduct.

<p align="center">
  <strong>Chinese · On-device</strong> · 200+ characters · ~653&nbsp;MB model
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="site/hero/chrome-en.svg" alt="Add to Chrome"></a>&nbsp;
  <a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="site/hero/edge-en.svg" alt="Add to Edge"></a>&nbsp;
  <a href="https://addons.mozilla.org/en-US/firefox/addon/%E4%BA%BA%E4%B9%8E/"><img src="site/hero/firefox-en.svg" alt="Add to Firefox"></a>
</p>

<p align="center">
  <a href="https://zhihuman.web.app/install/chrome/#manual-install">Install ZIP</a> ·
  <a href="#tampermonkey">Tampermonkey</a> ·
  <a href="#dsh-web">DSH&nbsp;Web</a> ·
  <a href="https://zhihuman.web.app/install/macos/">macOS</a>
</p>

---

<p align="center">
  <a href="https://zhihuman.web.app/">Site</a> ·
  <a href="https://github.com/Sibozhu/ZhiHuman/releases">GitHub releases</a> ·
  <a href="#supported-platforms">Examples</a> ·
  <!-- research:begin --><a href="https://github.com/LC1332/zhihuman-ai-detect">Model &amp; data</a><!-- research:end --> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <sub><strong>Core contributors</strong> · Alphabetical by GitHub username</sub><br>
  <sub><a href="https://github.com/LC1332">@LC1332</a> &nbsp; <a href="https://github.com/saltyfishtree">@saltyfishtree</a> &nbsp; <a href="https://github.com/Sibozhu">@Sibozhu</a> &nbsp; <a href="https://github.com/SirlyDreamer">@SirlyDreamer</a></sub>
</p>

## Install and get started

<a id="pdfs-and-papers"></a>

### Chrome extension

1. [Install on desktop Chrome](https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio) (121 or later). The welcome page normally starts the ModelScope download. Click the toolbar icon to see progress, pause or resume in the side panel.
2. Zhihu’s main site and Douban are enabled by default. Choose **一键授权** on the welcome page to add Zhihu Columns and Bilibili. A **缺** badge means a permission is missing. Grant it under **自动标记** in the side panel and refresh the page.
3. Once the model is ready, open the Zhihu feed. The panel can also check a page, a selection, pasted Chinese text, [text-based PDFs](https://zhihuman.web.app/install/chrome/#pdf) and [OpenReview discussions](https://zhihuman.web.app/install/chrome/#openreview).

If the browser reports a cellular connection, data saver or offline mode, start the download manually when ready. Closing the welcome page or panel keeps the download running. After a browser restart, resume from the panel. [Chrome guide and ZIP installation](https://zhihuman.web.app/install/chrome/)

### Microsoft Edge

[Install from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo) and follow the same setup steps. The store handles updates. If the store is unavailable, use the [Edge ZIP](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-edge.zip) and [update manually](https://zhihuman.web.app/install/edge/).

### Firefox

[Install from Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/%E4%BA%BA%E4%B9%8E/) on desktop Firefox 140 or later. Firefox handles updates and keeps the extension installed across restarts. Click the toolbar icon to check model progress in the sidebar. The Firefox build runs on the CPU and automatically marks Zhihu and Douban posts. For Bilibili, sign in and check Chinese subtitles from the sidebar on a video page.

On Firefox 128 or later you can also load the [temporary ZIP](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-firefox.zip). Reload it after each browser restart. [Firefox installation and usage guide](https://zhihuman.web.app/install/firefox/)

## Reading a score

**56% AI** means that sentences with AI writing signals contain about 56% of the characters checked. A score cannot establish authorship. Three dots mean processing is underway. An ellipsis after a score indicates an interim result. **仅开头** means the check stopped after the opening portion.

On Chrome and Edge, grant access and sign in to Bilibili for subtitle scores on video covers. **字幕 0% AI** means no signal was found in the subtitles checked. **B 站标注 · 含 AI** is Bilibili’s own AI disclosure. Hover over it to see the subtitle score. English detection is paused due to false positives.

<!-- roadmap:begin -->
## Supported platforms

These are mock feeds with text scored locally by ZhiHuman 0.9. [Try the interactive examples](https://zhihuman.web.app/#platforms)

<a id="browse-zhihu-answers"></a>

### Zhihu

Read scores beside answers and highlight flagged sentences in an expanded answer. [Guide in Chinese](https://zhihuman.web.app/install/chrome/#zhihu)

[![Two answers in the Zhihu feed, with a score and a signal bar beside each title](docs/assets/zhihu-preview.webp)](docs/assets/zhihu-preview.webp)

<a id="bilibili-videos"></a>

### Bilibili

The first video shows a subtitle score. The second simulates a platform disclosure. In the extension, hover over it for the subtitle score. [Guide in Chinese](https://zhihuman.web.app/install/chrome/#bilibili)

[![One video with a subtitle score and one with a simulated AI disclosure from Bilibili](docs/assets/bilibili-preview.webp)](docs/assets/bilibili-preview.webp)

<a id="browse-douban-reviews"></a>

### Douban reviews and community posts

Compare scores on reviews and community posts. A 摘要 badge means only the visible excerpt was checked. [Guide in Chinese](https://zhihuman.web.app/install/chrome/#douban)

[![Two Douban film reviews and a comment too short to score](docs/assets/douban-preview.webp)](docs/assets/douban-preview.webp)

## About the project

- [为了搞清楚知乎上到底有多少 AI，我自己忍不住训了个人机检测模型](https://zhuanlan.zhihu.com/p/2112117115834712900)　<sub>李鲁鲁(cheng) · 知乎 · 2026.12.04</sub>
- [人乎：实用开源 SOTA 中文 AI 文本检测模型 & 在线 AI 内容检测插件](https://zhuanlan.zhihu.com/p/2117180157077230208)　<sub>李鲁鲁(cheng) · 知乎 · 2026.12.18</sub>

**Research**　[Repository and citation](https://github.com/LC1332/zhihuman-ai-detect) · [Extension weights](https://modelscope.cn/models/LuoTuo2023/zhihuman-AI-text-detect-0.9) · [Public dataset](https://huggingface.co/datasets/chengli-thu/detect-ai-aligned-pairs)

## Platform and language progress

[GitHub v1.11.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.11.1)　[Changelog](https://zhihuman.web.app/changelog/)

Contribute to [Juejin](https://github.com/Sibozhu/ZhiHuman/issues/63) · [CSDN](https://github.com/Sibozhu/ZhiHuman/issues/64) · [Xiaohongshu](https://github.com/Sibozhu/ZhiHuman/issues/68) · [English evaluation](https://github.com/Sibozhu/ZhiHuman/issues/66)

[Roadmap](ROADMAP.md) · [Suggest a platform](https://github.com/Sibozhu/ZhiHuman/issues/new?title=%E5%B9%B3%E5%8F%B0%E9%80%82%E9%85%8D%E5%BB%BA%E8%AE%AE+%C2%B7+&body=%E5%B9%B3%E5%8F%B0%E4%B8%8E%E9%A1%B5%E9%9D%A2%E7%B1%BB%E5%9E%8B%0A%0A%E5%85%AC%E5%BC%80%E6%A0%B7%E6%9C%AC%E9%93%BE%E6%8E%A5%0A%0A%E5%B8%8C%E6%9C%9B%E5%9C%A8%E5%93%AA%E7%9C%8B%E5%88%B0%E6%A0%87%E8%AE%B0%0A%0A%E6%98%AF%E5%90%A6%E6%84%BF%E6%84%8F%E8%AE%A4%E9%A2%86)

<!-- roadmap:end -->

## More ways to install

### Tampermonkey

[Use the Zhihu userscript](https://zhihuman.web.app/install/tampermonkey/). Choose **人乎 → 准备模型** in the lower right corner to download the model.

### DSH Web

[Install for DeepSeek Harness Web](https://zhihuman.web.app/install/dsh/) to check pasted Chinese text in the panel.

### macOS desktop app

[Download the Mac app](https://zhihuman.web.app/install/macos/) to check selected text or text on screen. Desktop releases have their own schedule. [Mac privacy details](https://zhihuman.web.app/privacy/#macos)

## Appeals board (申诉公示)

If a score looks wrong, hover over the badge and choose **申诉** or [submit a link manually](https://zhihuman.web.app/review/new/). Your confirmation makes the link, an excerpt of up to 300 characters and any attached score public. Choose **有人申诉** to see existing votes on the [appeals board](https://zhihuman.web.app/allowlist/). Votes do not affect scores.

## Local inference and privacy

- The model runs locally. Chrome and Edge prefer WebGPU. The extension downloads and verifies the model from ModelScope and requests subtitles and PDFs from their original sites. Installed models normally update in the background.
- Reading history under **今日检测** stays on your device. [Usage reporting](https://zhihuman.web.app/privacy/#stats) is on by default in the official Chrome and Edge builds. Reports include counts, character totals, score distributions, daily and platform summaries, random installation and batch IDs, and a browser category in supported versions. Builds with version reporting also include check counts by extension and model version. Reports exclude text and URLs. Heavy use can trigger one extra batch per 24 hours. Disable usage reporting in the side panel to clear queued totals.
- **Post sharing is off by default.** If enabled separately, it may send post identifiers, titles, authors, engagement metrics, content fingerprints, scores and records of clicks or expansions. Independent sharing sends at most one batch per 24 hours and can stay on with usage reporting off. A legacy opt-in still turns off with usage reporting.
- Dated minute counts follow the corresponding sharing switch. New installations start with usage statistics on and post sharing off, subject to browser permissions. Updates retain existing choices. If dated counts were off, minute totals stay undated until you switch that sharing option off and back on. Each batch needs at least five eligible samples. Posts count once per batch. Dated post counts require at least five records per day and travel separately at most once per 24 hours. Time bins use Beijing time and carry no post IDs, but may reveal usage patterns. Dated totals are kept for 90 days.
- Builds supporting independent sharing let you copy diagnostics with one click under **使用统计与帖子信息** in settings. The local report includes runtime, model, controls and recent delivery and scheduling status. It excludes URLs, posts and identifiers.
- The temporary Firefox ZIP, userscript, DSH Web and Mac app send neither report. The Firefox store build also requires [browser permission](https://zhihuman.web.app/privacy/#firefox).

[Privacy policy](https://zhihuman.web.app/privacy/) · [Edge privacy summary](https://zhihuman.web.app/privacy/edge/#english) · [Early reporting conditions](https://zhihuman.web.app/privacy/#adaptive)

<details>
<summary>Records retained from early test builds</summary>

Test builds once collected a small set of records in an older format, without title or author. New versions no longer send them and the statistics service no longer accepts them; the ones already received remain stored there and are not shown.

</details>

## Build from source

[Development, testing and packaging guide](BUILD.en.md)

## License

The original extension source is MIT-licensed. The ZIP includes the inference graph. Model parameters and the tokenizer are downloaded on first use and retain their upstream terms. [MIT license](LICENSE) · [Third-party notices and model attribution](THIRD_PARTY_NOTICES.md)
