<div align="center">
  <img src="static/icons/icon128.png" width="76" height="76" alt="人乎图标">
  <h1>人乎</h1>
  <p><strong>在本机查看文字的 AI 写作信号。</strong></p>
</div>

<p align="center">
  <strong>核心贡献者</strong>（按 GitHub 用户名的字母顺序排列）<br>
  <a href="https://github.com/LC1332">@LC1332</a> · <a href="https://github.com/saltyfishtree">@saltyfishtree</a> · <a href="https://github.com/Sibozhu">@Sibozhu</a> · <a href="https://github.com/SirlyDreamer">@SirlyDreamer</a>
</p>

<p align="center">
  <a href="https://sibozhu.github.io/ZhiHuman/">项目网站</a> ·
  <a href="https://github.com/Sibozhu/ZhiHuman/releases">版本记录</a> ·
  <a href="ROADMAP.md">路线图</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><strong>从 Chrome 商店安装</strong></a> ·
  <a href="https://sibozhu.github.io/ZhiHuman/install/chrome/#manual-install">手动安装 ZIP</a>
  <br>
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="https://img.shields.io/chrome-web-store/v/lpipdnncdhocbkjcdcmdbfnfmcbogdio?label=Chrome%20Extension&color=2ea44f" alt="Chrome 应用商店当前版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-238636" alt="MIT"></a>
</p>

<p align="center">
  <a href="#firefox">Firefox 安装</a> ·
  <a href="#油猴">油猴安装</a> ·
  <a href="#dsh-web">DSH Web 安装</a> ·
  <a href="https://sibozhu.github.io/ZhiHuman/install/macos/">macOS 安装</a>
</p>

<!-- roadmap:begin -->
## 已适配的平台

<table><tr>
<td width="33%"><a href="docs/assets/zhihu-preview.webp"><img src="docs/assets/zhihu-preview.webp" width="280" alt="示例问题页的回答旁显示检测标签"></a><br><strong>知乎</strong><br>回答逐条标记，长文先出预览。Chrome 授权后支持专栏文章页。<br><a href="#在知乎使用">使用说明</a></td>
<td width="33%"><a href="docs/assets/bilibili-preview.webp"><img src="docs/assets/bilibili-preview.webp" width="280" alt="B 站测试页面的视频封面上显示示例字幕分数"></a><br><strong>B 站</strong><br>检测中文字幕。Chrome 支持首页、个人空间和搜索页等视频封面。<br><a href="#在-b站视频上使用">使用说明</a></td>
<td width="33%"><a href="docs/assets/douban-preview.webp"><img src="docs/assets/douban-preview.webp" width="280" alt="豆瓣电影测试页面的长评旁显示示例分数，短评显示字数不足"></a><br><strong>豆瓣电影</strong><br>作品页、短评页和影评列表逐条标记，单篇影评的标题旁也有标签。<br><a href="#在豆瓣使用">使用说明</a></td>
</tr></table>

截图来自扩展的演示页面，分数为示例。点击图片可查看原图。

## 平台与语种进展

| 状态 | 条目 | 进展 |
| --- | --- | --- |
| 已发布 | 平台标记集中管理 | [v0.19.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.19.0) |
| 已发布 | 豆瓣电影已适配 | [v0.18.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.18.0) |
| 已提 PR | B 站按语言选字幕 | [PR #55](https://github.com/Sibozhu/ZhiHuman/pull/55) |
| 待认领 | 公开单篇适配 | [掘金](https://github.com/Sibozhu/ZhiHuman/issues/63) · [CSDN](https://github.com/Sibozhu/ZhiHuman/issues/64) · [小红书](https://github.com/Sibozhu/ZhiHuman/issues/68) |
| 待评测 | 英文误报评测 | [提供样本](https://github.com/Sibozhu/ZhiHuman/issues/66) |

当前提供中文检测。英文检测暂时关闭，欢迎提供可公开复测的英文及其他语种样本。

[完整路线图](ROADMAP.md) · [查看官网进度](https://sibozhu.github.io/ZhiHuman/roadmap/)
<!-- roadmap:end -->

## 安装与首次使用

除 macOS 桌面版外，以上渠道都在浏览器里进行检测。首次准备模型需下载约 653 MB，少于 200 字会显示「字数不足」。

### Chrome 扩展

1. 用 Chrome 121 或更新版本打开[商店页面](https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio)，点**添加至 Chrome**，确认安装。
2. 安装后会打开一个引导页，点**打开侧边栏并下载**。也可以在 Chrome 工具栏的扩展程序菜单打开**人乎**，在侧边栏里点**下载模型**。
3. 准备好后，可以检测当前页面、选区或粘贴文字。刷知乎时不用开着侧边栏，回答旁会自动出现检测标记。

商店版由 Chrome 自动更新。[Chrome 完整指南](https://sibozhu.github.io/ZhiHuman/install/chrome/) · [手动安装 ZIP](https://sibozhu.github.io/ZhiHuman/install/chrome/#manual-install)

### 油猴

1. 在油猴的扩展详情里[开启用户脚本权限](https://www.tampermonkey.net/faq.php?locale=zh_CN&q=Q209)。
2. 在**管理面板 → 实用工具 → 从 URL 导入**粘贴[脚本地址](https://sibozhu.github.io/ZhiHuman/downloads/zhihuman-zhihu.user.js)，确认安装。
3. 在知乎右下角点**人乎 → 准备模型**。模型就绪后继续浏览，回答会逐条标记。

[油猴完整指南](https://sibozhu.github.io/ZhiHuman/install/tampermonkey/)

### Firefox

1. 用 Firefox 128 或更新版本，下载 [Firefox 安装包](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-firefox.zip)，不用解压。
2. 在地址栏打开 `about:debugging#/runtime/this-firefox`，点**临时载入附加组件**，选择下载的 ZIP。
3. 安装后会打开一个引导页，点**打开侧边栏并下载**。也可以点工具栏里的**人乎**图标，在侧边栏里点**下载模型**。
4. 准备好后，可以检测当前页面、选区或粘贴文字。刷知乎时回答旁会自动出现检测标记。

Firefox 版还没有上架附加组件商店，临时载入的附加组件在重启 Firefox 后需要按第 2 步重新载入，已下载的模型会保留。检测以单线程 CPU 运行，比 Chrome 上的显卡路径慢。点知乎上的「下载模型」或「未检测」标记不能直接打开侧边栏，需要点工具栏里的人乎图标。[Firefox 完整指南](https://sibozhu.github.io/ZhiHuman/install/firefox/)

### DSH Web

1. 准备一个 DeepSeek Harness Web 配置。新建配置可按[官网指南](https://sibozhu.github.io/ZhiHuman/install/dsh/)操作。已验证 DSH `0.2.2-rc.5`。
2. 在终端执行下列命令，把 `zhihuman-web` 换成你正在使用的 Web 配置名。

   ```sh
   dsh plugin --profile zhihuman-web add https://sibozhu.github.io/ZhiHuman/downloads/zhihuman-dsh.tgz
   dsh --profile zhihuman-web
   ```

3. 在 DSH Web 左侧打开**人乎 · ZhiHuman**，点**准备模型**，再粘贴文字并点击**检测文字**。

[DSH Web 完整指南与安装包](https://sibozhu.github.io/ZhiHuman/install/dsh/)

> **英文检测暂时关闭。** 当前模型在英文上误报偏高（大语言模型出现之前的英文论文也会被大面积标记），所以主要不是中文的文字目前不检测，改进后会重新开放。下面两节里的 OpenReview 和 arXiv 例子多为英文，现在会提示「英文检测暂时关闭」；中文的讨论页和 PDF 照常检测。

### macOS 桌面版

菜单栏里的小组件，用来检测浏览器以外的文字：微信、备忘录、Word、PDF 阅读器里选中的内容，或者屏幕上不能复制的文字。用的是同一个模型，检测全部在这台 Mac 上完成，文字不会上传；英文检测同样暂时关闭。

[下载安装包（Apple 芯片 / Intel）](https://sibozhu.github.io/ZhiHuman/install/macos/#download)。打开 `.dmg`，把**人乎**拖进**应用程序**。

| 需要什么 | 说明 |
| --- | --- |
| 系统 | 需要 macOS 13 或更新版本，Apple 芯片和 Intel 的 Mac 都可以 |
| 下载与空间 | 模型约 653 MB，下载后在本机转换，期间需要约 1.3 GB 可用空间。装过浏览器扩展并下载过模型的话直接用那一份，不再下载 |
| 两项权限，都可以不开 | **辅助功能**：直接读取其他应用里选中的文字，不开时快捷键改为检测剪贴板。**屏幕录制**（新版系统里叫「录屏与系统录音」）：框选屏幕上的文字。粘贴文字或拖入 .txt / .md 文件不需要权限 |
| 第一次打开要放行一次 | 桌面版没有付费的 Apple 开发者签名，也没有经过 Apple 公证，macOS 第一次会拦下。在**系统设置 → 隐私与安全性**里点**仍要打开**即可，步骤见下面的指南。源码是公开的 |

- <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>D</kbd>：检测选中的文字，结果弹在鼠标旁边。
- <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>S</kbd>：框选屏幕上的一块区域，在本机识别出文字再检测。

[macOS 完整指南（安装、放行、授权、更新和卸载）](https://sibozhu.github.io/ZhiHuman/install/macos/) · [desktop/README.md](desktop/README.md)

## 在讨论页使用

在 OpenReview 的论文页点**检测当前页面**，扩展会把投稿正文、每份 review、每条回复和 AC 评论分开检测，侧边栏按发言各自汇总，网页里的高亮覆盖整个讨论区。不足 200 字的发言不检测。

## 在 PDF 和论文页使用

在 Chrome 里打开 PDF（比如 `arxiv.org/pdf/…`），点工具栏的人乎图标，再点**检测当前页面**。侧边栏会读取整个 PDF（最多前 80 页、60 MB），按版面还原段落，略过页眉页脚、页码、公式、表格、图中文字和参考文献，再按普通文章检测。结果只显示在侧边栏，PDF 里不高亮。扫描件没有文字层，无法检测。

网页里嵌入的 PDF（比如论文预览页）也能检测：网页自身的文字不足 200 字时，扩展改为读取嵌入的 PDF。嵌入的 PDF 来自其他网站、而这个网站不允许读取时，在新标签页单独打开这个 PDF 再检测。

电脑上的 PDF 可以点输入框下方的**打开 PDF**，或者直接拖进侧边栏。arXiv 的 HTML 全文（`arxiv.org/html/…`）按网页检测，同样略过作者、公式、表格、脚注和参考文献，可以在网页里高亮。

## 在 B站视频上使用

打开 B站视频页（`www.bilibili.com/video/BV…`），点工具栏的人乎图标，再点**检测当前页面**。侧边栏读取这个视频的字幕再检测：优先用 UP 主上传的中文字幕，没有就用 B站的 AI 字幕（语音自动识别）。B站用 AI 从其他语言翻译成中文的字幕不检测：机器翻译的文字本身就是 AI 写的。多 P 视频检测当前这一 P。点被标记的段落，视频会跳到那里。

- **Chrome 批量检测**。在侧边栏开启「自动标记 → 哔哩哔哩」，授权主站、个人空间和搜索页。旧版已开启的用户可点击「补齐个人空间和搜索页授权」。停留在视野内的视频会依次检测字幕开头，多个标签页共用限速。
- 只检测有字幕的视频。B站只向登录用户提供字幕，没登录时侧边栏会提示先登录。
- AI 字幕没有标点，结果按段（约 80～300 字）给出；带标点的上传字幕按句给出。结果不在网页里高亮。
- 检测的只是字幕文字：照着 AI 写的稿子念的视频更可能有 AI 信号，即兴说话一般不会。AI 字幕里的错字会影响结果。
- 在视频页选中文字（比如简介）再点检测，只检测选中的文字。

## 在知乎使用

Chrome 中点侧边栏的**自动标记**，即可管理三个平台。知乎专栏需要单独授权，点知乎下的**授权专栏文章页**后，文章标题旁也会显示标记。分块检测时先显示初步分数，随后更新为本次检测范围的分数。

新版自动标记中，「…」表示等待或处理中，悬停可查看具体阶段。「67% AI…」表示初步分数，还会更新。「仅开头 67% AI」表示后续检测中断，分数只覆盖已检测的开头。

Chrome 扩展和油猴都按回答逐条标记。首页和搜索结果的标签位于标题右侧，窄卡片会自动换行。问题页的标签在各回答的作者区下方靠右显示。继续滚动时，新加载的回答会逐条进入检测队列。

使用浏览器扩展时，先在侧栏开启**在网页中高亮**。点**阅读全文**展开一条已检测的回答，有 AI 信号的句子会自动高亮。回答已展开时，点检测标记即可高亮，再点一次取消。长回答的标记只看开头约 2400 字，点击后会多检测一段（最多约 12000 字）。

Chrome 扩展的模型在后台运行，关掉侧边栏也会继续标记。十分钟没有检测就释放模型占用的内存。不想在后台检测，可以在侧边栏关闭**关闭侧边栏后继续检测**。

模型至少需要 **200 字**，只计文字和数字。较短的内容显示「字数不足」。如果折叠卡片只提供了摘要，悬停可查看检测范围，展开后会按可读取的全文重新检查。浏览长回答时，标记会注明检测覆盖的开头范围。

标记上的百分比表示有 AI 信号的句子占已检测文字的比例。悬停可查看分类分数和信号详情。检测会漏报或误报，适合做阅读参考。在 Chrome 扩展中要看单条回答的逐句结果，可选中它的正文再点击检测。

## 在豆瓣使用

模型准备好后，打开豆瓣电影的作品页、短评页或影评列表，屏幕里的评论会优先检测。点进单篇影评后，标题旁会显示同款标签。正文相同时，详情页会复用列表里的检测结果。

超过 6000 字符的长评，或同屏有其他评论等待检测时超过 2400 字符的长评，先显示初步分数，全文检测完自动更新。少于 200 字会显示「字数不足」。书评、乐评和公开小组主帖可以用侧边栏的**检测当前页面**检测。

可以在侧边栏关闭**自动标记 → 豆瓣电影**，也可以通过**检测速度**查看读取和推理耗时。升级到 v0.18.0 时，Chrome 可能提示允许访问 `movie.douban.com`。

## 白名单与误报申诉

内容被误报时，可以提交可核对的证据[申请加入白名单](https://sibozhu.github.io/ZhiHuman/submit/)。审核通过后，Chrome 扩展会显示「已核验」，油猴版也会在知乎匹配[白名单](https://sibozhu.github.io/ZhiHuman/allowlist/)。在侧边栏可点击**仍然检测**查看模型结果。

- 单篇内容（知乎回答、知乎文章、其他网页）任何人都可以申请，需要附上能核对的证据，比如 2022 年 11 月 30 日以前的存档快照。
- 作者或网站本人可以申请覆盖自己在某个日期及以前发布的内容，需要证明身份。之后发布的内容照常检测，标记上会注明“作者已核验”。
- Chrome 扩展可在检测结果下方打开预填了网址和标题的申请表。也可以在 [`allowlist/entries/`](allowlist/entries/) 新建记录并提交 PR。格式和审核规则见 [allowlist/README.md](allowlist/README.md)。

## 本地推理与隐私

- 检测文字和结果留在浏览器。Chrome 扩展优先使用 WebGPU，可用时通过 GPU 运行，其他情况下使用 WASM 在 CPU 上运行。
- 检测 PDF 时，扩展向 PDF 所在的网站再请求一次这个文件（和浏览器打开它时的请求相同），在侧边栏里解析，不发往别处。
- 检测 B站视频时，扩展在视频页面里向 B站请求这个视频的信息和字幕（和播放器打开字幕时的请求相同，带着你在 B站的登录），字幕只在侧边栏里检测，不发往别处。
- 模型下载可在 Hugging Face 和魔搭之间选择并续传。浏览器对下载文件做 SHA-256 校验。可从侧边栏底部删除模型。
- 扩展自带白名单，并每天最多下载一次最新名单。匹配在本机完成。点击预填的白名单申请会把检测页的网址和标题传给 GitHub。
- 点击图标会授权扩展读取当前页面。知乎和豆瓣电影的标记分别使用 `www.zhihu.com` 和 `movie.douban.com` 的站点权限。豆瓣电影列表只限速请求公开影评，省略站点凭据和来源页地址。

[隐私政策](https://sibozhu.github.io/ZhiHuman/privacy/)

## 从源码构建

使用 Node.js 22.12 或更新版本。

```bash
npm ci
npm run build
npm test
```

`npm run build` 生成可加载的 `dist/`，`npm run build:firefox` 生成 Firefox 用的 `dist-firefox/`（侧边栏用 `sidebar_action`，后台是事件页，检测模型运行在后台页面里），白名单 `allowlist/entries/` 会编进侧边栏。`npm run site` 在 `_site/` 生成预览。网站从 `main` 的 `docs/` 发布。更新网站或白名单时，维护者运行 `npm run site:docs` 并将生成的文件纳入 PR，合并后 GitHub Pages 会发布。`npm test` 检查白名单的格式与匹配，在 Chrome 中验证问题页逐条检测和滚动加载，并运行哈希与数值转换测试。维护者可运行 `python3 scripts/package.py`，把正式构建打包为 GitHub 发行用的 `release/zhihuman-chrome.zip` 和 Chrome 商店用的 `release/zhihuman-chrome-web-store.zip`。`npm run store:check` 查询商店当前版本并检查商店包能否提交，`npm run store:submit -- --confirm` 上传并送审，凭据的放法见 `scripts/publish-store.mjs` 开头。

遇到问题时，请附 Chrome 版本、扩展版本和复现步骤。 [提交 Issue](https://github.com/Sibozhu/ZhiHuman/issues/new)

更换检测模型时，将新文件发布到 Hugging Face 和魔搭，再更新 `models_ms/` 里的 `model_manifest.json`（各文件的大小、SHA-256 和固定版本的下载地址）、计算图和自检参考。已安装的用户升级后只重新下载哈希有变化的文件，新文件校验通过后才替换旧文件。

运行 `npm run integrations` 可重新生成官网推理页面、油猴脚本和 DSH 安装包。发新版时先更新 `integrations/dsh/package.json` 里的接入版本，再将生成的 `docs/` 提交到项目仓库。

## 许可证

原创扩展源码采用 MIT。安装包包含推理计算图，模型参数和分词器由浏览器首次使用时下载，适用各自的上游条款。 [MIT 许可证](LICENSE) · [第三方许可与模型来源](THIRD_PARTY_NOTICES.md)
