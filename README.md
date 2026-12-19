<p align="center">
  <a href="https://zhihuman.web.app/"><img src="site/hero/readme-zh.svg" alt="人乎 · ZhiHuman · 在原页面查看 AI 写作信号。"></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="https://img.shields.io/chrome-web-store/v/lpipdnncdhocbkjcdcmdbfnfmcbogdio?label=Chrome%20Web%20Store&color=2563eb&style=flat-square&cacheSeconds=300" alt="Chrome Web Store"></a>
  <!-- edge:begin --><a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fbihdgkdhgfdmdonaigiopfidkcfbhgpo&query=%24.version&prefix=v&label=Microsoft%20Edge%20Add-ons&color=087f83&style=flat-square&cacheSeconds=300" alt="Microsoft Edge Add-ons"></a><!-- edge:end -->
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-238636?style=flat-square" alt="MIT"></a>
</p>

> <strong>人乎不支持用于学术论文和作业的审查。</strong>论文照样能检测，但结果不能作为认定学术不端的依据。

<p align="center">
  <strong>本机推理</strong>　·　200 字起　·　首次下载约 653 MB
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="site/hero/chrome-zh.svg" alt="Chrome 商店安装"></a>&nbsp;
  <a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="site/hero/edge-zh.svg" alt="Edge 商店安装"></a>&nbsp;
  <a href="https://zhihuman.web.app/install/chrome/#manual-install"><img src="site/hero/zip-zh.svg" alt="手动安装 ZIP"></a>
</p>

<p align="center">
  <a href="#microsoft-edge">Edge 安装说明</a> ·
  <a href="#firefox">Firefox</a> ·
  <a href="#油猴">油猴</a> ·
  <a href="#dsh-web">DSH&nbsp;Web</a> ·
  <a href="https://zhihuman.web.app/install/macos/">macOS</a>
</p>

---

<p align="center">
  <a href="https://zhihuman.web.app/">官网</a> ·
  <a href="https://github.com/Sibozhu/ZhiHuman/releases">版本</a> ·
  <a href="#了解人乎">了解人乎</a> ·
  <a href="#平台与语种进展">认领任务</a> ·
  <a href="ROADMAP.md">路线图</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <sub><strong>核心贡献者</strong> · 按 GitHub 用户名字母顺序排列</sub><br>
  <sub><a href="https://github.com/LC1332">@LC1332</a> &nbsp; <a href="https://github.com/saltyfishtree">@saltyfishtree</a> &nbsp; <a href="https://github.com/Sibozhu">@Sibozhu</a> &nbsp; <a href="https://github.com/SirlyDreamer">@SirlyDreamer</a></sub>
</p>

<!-- roadmap:begin -->
## 了解人乎

- [为了搞清楚知乎上到底有多少 AI，我自己忍不住训了个人机检测模型](https://zhuanlan.zhihu.com/p/2112117115834712900)　<sub>李鲁鲁(cheng) · 知乎 · 2026.12.04</sub>
- [人乎：实用开源 SOTA 中文 AI 文本检测模型 & 在线 AI 内容检测插件](https://zhuanlan.zhihu.com/p/2117180157077230208)　<sub>李鲁鲁(cheng) · 知乎 · 2026.12.18</sub>

## 已适配的平台

下图为界面重绘，内容与分数均为示例。点击图片可放大。

**知乎**　回答逐条标记，长文先出预览。Chrome 授权后支持专栏文章页。 [使用说明](#在知乎使用)

[![知乎问题页的分数在关注按钮下方](docs/assets/zhihu-preview.webp)](docs/assets/zhihu-preview.webp)

**B 站**　检测中文字幕。Chrome 支持首页、个人空间和搜索页等视频封面。 [使用说明](#在-b站视频上使用)

[![封面左上角显示字幕分数或处理中的圆点](docs/assets/bilibili-preview.webp)](docs/assets/bilibili-preview.webp)

**豆瓣作品与社区**　电影、读书、音乐、游戏和舞台剧逐条看评论。社区长文在页面内显示分数。 [使用说明](#在豆瓣使用)

[![豆瓣影评标题旁显示分数，短评显示字数不足](docs/assets/douban-preview.webp)](docs/assets/douban-preview.webp)

**怎么看标签？** 从排队到检测结束，三个圆点持续起伏。悬停可看进度。`67% AI…` 是初步分数，还会更新。`仅开头 67% AI` 表示检测中断，分数只覆盖开头。

## 平台与语种进展

| 状态 | 条目 | 进展 |
| --- | --- | --- |
| 已发布 | Microsoft Edge 商店上架 | [v1.6.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.6.1) |
| 已发布 | 人乎 0.9 和 B 站字幕标记 | [v1.6.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.6.0) |
| 已发布 | 安装时一键授权 | [v1.5.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.5.0) |
| 已发布 | 统一使用统计开关 | [v1.4.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.4.1) |
| 已发布 | 按北京日期统计检测次数 | [v1.4.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.4.0) |
| 已发布 | 可单独选择分享分平台汇总 | [v1.3.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.3.0) |
| 已发布 | 优先检测正在看的内容，模型可在后台下载 | [v1.2.2](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.2.2) |
| 已发布 | 首次安装自动下载模型，边下边看示例 | [v1.1.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.1.0) |
| 已发布 | 浏览器扩展升级至人乎 0.8 模型 | [v1.0.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.0.0) |
| 已发布 | 检测足迹同时展示三档结果 | [v0.24.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.24.1) |
| 已发布 | 检测足迹里的信号分布 | [v0.24.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.24.0) |
| 已发布 | 使用统计与申诉公示 | [v0.23.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.23.0) |
| 已发布 | 七日趋势卡与检测足迹 | [v0.21.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.21.0) |
| 已发布 | 豆瓣作品与社区 | [v0.20.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.20.0) |
| 已发布 | 平台标记集中管理 | [v0.19.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.19.0) |
| 已提 PR | B 站按语言选字幕 | [PR #55](https://github.com/Sibozhu/ZhiHuman/pull/55) |
| 待认领 | 公开单篇适配 | [掘金](https://github.com/Sibozhu/ZhiHuman/issues/63) · [CSDN](https://github.com/Sibozhu/ZhiHuman/issues/64) · [小红书](https://github.com/Sibozhu/ZhiHuman/issues/68) |
| 待评测 | 英文误报评测 | [提供样本](https://github.com/Sibozhu/ZhiHuman/issues/66) |

当前提供中文检测。英文检测暂时关闭，欢迎提供可公开复测的英文及其他语种样本。

[完整路线图](ROADMAP.md) · [查看官网进度](https://zhihuman.web.app/roadmap/)
<!-- roadmap:end -->

## 安装与首次使用

除 macOS 桌面版外，以上渠道都在浏览器里进行检测。首次准备模型需下载约 653 MB，少于 200 字会显示「字数不足」。

### Chrome 扩展

商店打不开时，可以[用正式版 ZIP 手动安装](https://zhihuman.web.app/install/chrome/#manual-install)。[先看示例](https://zhihuman.web.app/#install)

1. 用 Chrome 121 或更新版本打开[商店页面](https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio)，点**添加至 Chrome**，确认安装。
2. 从 v1.1.0 起，首次安装时会自动从魔搭下载约 653 MB 的模型。从 v1.5.0 起，可在引导页点**一键授权**，同时开启知乎专栏和 B 站封面标记。选择**稍后再说**仍可使用知乎主站和豆瓣。从 v1.2.2 起，点工具栏的**人乎**，在侧边栏查看进度、暂停或继续。关闭引导页和侧边栏后仍会下载。退出浏览器后，重新打开侧边栏点**继续下载**。
3. 准备好后，可以检测当前页面、选区或粘贴文字。刷知乎时不用开着侧边栏，回答旁会自动出现检测标记。

> 浏览器报告省流模式、蜂窝网络或离线时，请联网后点**下载模型**。部分手机热点无法识别，使用热点时请留意流量。若装到的是 v1.0.0，点**打开侧边栏并下载**。

点击侧边栏顶部的**今日检测**，可查看近 7 天或 28 天各档 AI 信号的检测次数和占比。下方按平台列出三档次数，突出每个平台最常见的结果。所选时段内在知乎、B 站和豆瓣累计完成 20 次全文检测后显示。分布从 v0.24.0 起在本机按天、平台和档位汇总，不上传这份汇总。还可以查看累计字数、来源、主动和自动检测次数，以及近 13 周的检测日历。检测足迹仅保存在本机，可随时清空。无痕窗口不计入。

从 v0.23.0 起，Chrome 正式版默认开启使用统计，可以在侧边栏或设置里关闭。开始使用约半小时后，攒满 5 次检测就向人乎的统计服务（运行在 Google 的云服务上）发送第一批汇总，包括检测次数、主动检测次数、字数、活跃天数和分数分布。从 v1.0.0 起，每批还包含该批最近一次检测的北京日期，用来区分当天使用和补报，不含具体时刻。之后每 24 小时最多一批常规汇总，每批至少 5 次检测。随机批次号用于认出重复发来的同一批，随机安装编号的哈希用于短期限流和当日活跃设备去重。关闭会删除安装编号和待发数据。使用统计不含账号、正文和网址，也不发送帖子编号或阅读动作。

从 1.4.0 起，使用统计默认包含两组独立汇总。按北京时间发送当天和此前 7 天内各检测日的次数、该安装当天是否首次计入，以及按知乎、B 站、豆瓣和其他来源汇总的次数和 AI 信号分数总和。两组数据随原批次发送，不提供逐次时刻，不补传旧足迹。关闭使用统计会删除待发数据。原已关闭的统计和明确关闭的分平台分享保持关闭。[汇总说明](https://zhihuman.web.app/privacy/#platforms)

从 Chrome 和 Edge v1.4.1 起，提前回传随使用统计默认开启，保留原有关闭选择。纯汇总通过 Cloudflare 转交 Google。常规回执确认后，满 50 次新检测再等 15～30 分钟，每 24 小时最多额外一批，两批至少间隔 2 小时。分享帖子信息期间暂停。[提前回传说明](https://zhihuman.web.app/privacy/#adaptive)

单独安装的「人乎 · 回传内测」默认不分享统计。经同意后，汇总通过 Cloudflare 转交给 Google。观察期只按常规频率回传。试发开放且你另行同意后，每 24 小时最多额外发送一批纯汇总，分享帖子信息期间暂停。不同门槛的试算仅留在本机。[内测与隐私说明](https://zhihuman.web.app/privacy/#sync-pilot)

另有一项「分享检测过的帖子信息」，默认关闭，侧边栏会单独问一次。同意后，同一批里会带上自动检测过的帖子的记录，主要有：平台、帖子编号、标题、作者、发布时间、赞和评论等数字、检测分数和字数、你有没有展开或点开它，以及一个不能还原出正文的指纹（手里有同一段文字的人能算出同样的指纹）；完整清单见隐私政策。不含正文，无痕窗口里的不记。人乎不读取你的登录账号；如果被检测的是你自己发的帖子，作者一栏就是你。记录和使用统计同一批发出，那一批带着安装编号；统计服务不把这个编号和帖子记录存在一起；它另有限流记录和回执，能读数据库的维护者在送达后的一段时间内，可以凭时间把一批对上某个安装的随机编号的摘要，人乎不这样做，也不用它识别任何人。记录长期保存，发出后无法按人撤回，会按作者汇总（只有维护者能看到）。等待发送的记录可以在设置里展开「查看并删除待发记录」逐条查看和删除。帖子作者可以发邮件到 [siboz1995@gmail.com](mailto:siboz1995@gmail.com)（不公开），或者在本项目的 Issues 里（公开）要求删除有关自己的记录，维护者同时把作者加入不再记录的名单。[隐私政策](https://zhihuman.web.app/privacy/#stats)

测试版曾收集过一小批不带标题和作者的旧格式记录。新版不再发送这种记录，统计服务也不再接受；已经收到的仍保存在统计服务里，不显示出来。

商店版由 Chrome 自动更新。[Chrome 完整指南](https://zhihuman.web.app/install/chrome/) · [手动安装 ZIP](https://zhihuman.web.app/install/chrome/#manual-install)

### Microsoft Edge

[从 Microsoft Edge 加载项商店安装人乎](https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo)，后续由 Edge 自动更新。如果已安装 ZIP 版，请先在 `edge://extensions` 停用手动版，避免重复标记。

[Edge 安装指南](https://zhihuman.web.app/install/edge/) · [下载 Edge ZIP](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-edge.zip) · [Edge 隐私政策](https://zhihuman.web.app/privacy/edge/)

**手动安装**　解压后打开 `edge://extensions`，开启「开发人员模式」，点「加载解压缩的扩展」，选择直接包含 `manifest.json` 的文件夹。手动版需自行更新。

### 油猴

1. 在油猴的扩展详情里[开启用户脚本权限](https://www.tampermonkey.net/faq.php?locale=zh_CN&q=Q209)。
2. 在**管理面板 → 实用工具 → 从 URL 导入**粘贴[脚本地址](https://zhihuman.web.app/downloads/zhihuman-zhihu.user.js)，确认安装。
3. 在知乎右下角点**人乎 → 准备模型**。模型就绪后继续浏览，回答会逐条标记。

[油猴完整指南](https://zhihuman.web.app/install/tampermonkey/)

### Firefox

1. 用 Firefox 128 或更新版本，下载 [Firefox 安装包](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-firefox.zip)，不用解压。
2. 在地址栏打开 `about:debugging#/runtime/this-firefox`，点**临时载入附加组件**，选择下载的 ZIP。
3. 首次安装时会自动从魔搭下载模型。点工具栏的**人乎**，在侧边栏查看进度、暂停或继续。若未开始，可在侧边栏点**下载模型**。
4. 准备好后，可以检测当前页面、选区或粘贴文字。刷知乎时回答旁会自动出现检测标记。

Firefox 版还没有上架附加组件商店，临时载入的附加组件在重启 Firefox 后需要按第 2 步重新载入，已下载的模型会保留。检测以单线程 CPU 运行，比 Chrome 上的显卡路径慢。点知乎上的「下载模型」或「未检测」标记不能直接打开侧边栏，需要点工具栏里的人乎图标。[Firefox 完整指南](https://zhihuman.web.app/install/firefox/)

### DSH Web

1. 准备一个 DeepSeek Harness Web 配置。新建配置可按[官网指南](https://zhihuman.web.app/install/dsh/)操作。已验证 DSH `0.2.2-rc.5`。
2. 在终端执行下列命令，把 `zhihuman-web` 换成你正在使用的 Web 配置名。

   ```sh
   dsh plugin --profile zhihuman-web add https://zhihuman.web.app/downloads/zhihuman-dsh.tgz
   dsh --profile zhihuman-web
   ```

3. 在 DSH Web 左侧打开**人乎 · ZhiHuman**，点**准备模型**，再粘贴文字并点击**检测文字**。

[DSH Web 完整指南与安装包](https://zhihuman.web.app/install/dsh/)

### macOS 桌面版

下载 DMG，将「人乎」拖入「应用程序」。支持 macOS 13 及以上版本，可检测选区、截图和粘贴的文字。首次打开请阅读[安装及权限说明](https://zhihuman.web.app/install/macos/)。

## 在讨论页使用

在 OpenReview 的论文页点**检测当前页面**，扩展会把投稿正文、每份 review、每条回复和 AC 评论分开检测，侧边栏按发言各自汇总，网页里的高亮覆盖整个讨论区。不足 200 字的发言不检测。

## 在 PDF 和论文页使用

在 Chrome 里打开 PDF（比如 `arxiv.org/pdf/…`），点工具栏的人乎图标，再点**检测当前页面**。侧边栏会读取整个 PDF（最多前 80 页、60 MB），按版面还原段落，略过页眉页脚、页码、公式、表格、图中文字和参考文献，再按普通文章检测。结果只显示在侧边栏，PDF 里不高亮。扫描件没有文字层，无法检测。

网页里嵌入的 PDF（比如论文预览页）也能检测：网页自身的文字不足 200 字时，扩展改为读取嵌入的 PDF。嵌入的 PDF 来自其他网站、而这个网站不允许读取时，在新标签页单独打开这个 PDF 再检测。

电脑上的 PDF 可以点输入框下方的**打开 PDF**，或者直接拖进侧边栏。arXiv 的 HTML 全文（`arxiv.org/html/…`）按网页检测，同样略过作者、公式、表格、脚注和参考文献，可以在网页里高亮。

## 在 B站视频上使用

打开 B站视频页（`www.bilibili.com/video/BV…`），点工具栏的人乎图标，再点**检测当前页面**。侧边栏读取这个视频的字幕再检测：优先用 UP 主上传的中文字幕，没有就用 B站的 AI 字幕（语音自动识别）。B站用 AI 从其他语言翻译成中文的字幕不检测：机器翻译的文字本身就是 AI 写的。多 P 视频检测当前这一 P。点被标记的段落，视频会跳到那里。

- **Chrome 和 Edge 批量检测**。引导页跳过授权后，可在侧边栏开启「自动标记 → 哔哩哔哩」，授权主站、个人空间和搜索页。升级后若工具栏显示「缺」，点人乎图标，再点「补齐授权」。已打开的页面无需刷新。停留在视野内的视频会依次检测字幕开头，多个标签页共用限速。
- 「字幕 32% AI」表示检测到的字幕中，带有 AI 写作信号的句段约占 32% 的字数。视频标注含 AI 时，优先显示红色「B 站标注 · 含 AI」。悬停可看字幕实测分。播放页标记在播放量和发布时间旁，悬停可申诉。
- 只检测有字幕的视频。B站只向登录用户提供字幕，没登录时侧边栏会提示先登录。
- AI 字幕没有标点，结果按段（约 80～300 字）给出；带标点的上传字幕按句给出。结果不在网页里高亮。
- 检测的只是字幕文字：照着 AI 写的稿子念的视频更可能有 AI 信号，即兴说话一般不会。AI 字幕里的错字会影响结果。
- 在视频页选中文字（比如简介）再点检测，只检测选中的文字。

## 在知乎使用

Chrome 中点侧边栏的**自动标记**，即可管理三个平台。知乎专栏的授权并在知乎开关里：打开知乎时一并请求，或在专栏文章页第一次点**检测当前页面**时请求，同意后文章标题旁也会显示标记。分块检测时先显示初步分数，随后更新为本次检测范围的分数。

Chrome 扩展和油猴都按回答逐条标记。首页和搜索结果的标签位于标题右侧，窄卡片会自动换行。问题页的标签在各回答的作者区下方靠右显示。继续滚动时，新加载的回答会逐条进入检测队列。

使用浏览器扩展时，先在侧栏开启**在网页中高亮**。点**阅读全文**展开一条已检测的回答，有 AI 信号的句子会自动高亮。回答已展开时，点检测标记即可高亮，再点一次取消。长回答的标记只看开头约 2400 字，点击后会多检测一段（最多约 12000 字）。

Chrome 扩展的模型在后台运行，关掉侧边栏也会继续标记。十分钟没有检测就释放模型占用的内存。不想在后台检测，可以在侧边栏关闭**关闭侧边栏后继续检测**。

模型至少需要 **200 字**，只计文字和数字。较短的内容显示「字数不足」。如果折叠卡片只提供了摘要，悬停可查看检测范围，展开后会按可读取的全文重新检查。浏览长回答时，标记会注明检测覆盖的开头范围。

标记上的百分比表示有 AI 信号的句子占已检测文字的比例。悬停可查看分类分数和信号详情。检测会漏报或误报，适合做阅读参考。在 Chrome 扩展中要看单条回答的逐句结果，可选中它的正文再点击检测。

## 在豆瓣使用

模型准备好后，打开豆瓣电影、读书、音乐、游戏或舞台剧的作品页、短评页或长评列表，屏幕里的评论会优先检测。游戏攻略与评测分别标记。点进单篇攻略、长评或读书笔记后，标题旁会显示同款标签。正文相同时，详情页会复用列表里的检测结果。

超过 6000 字符的长评，或同屏有其他评论等待检测时超过 2400 字符的长评，先显示初步分数，全文检测完自动更新。少于 200 字会显示「字数不足」。列表里只有摘要时，扩展会限速读取同一板块的公开长评全文。遇到访问限制会暂停该板块的请求。全站搜索可识别部分长评、日记和小组帖，也支持动态加载的文字摘要。普通作品结果不评分。跨站链接不自动读取，标为「摘要」的分数仅覆盖已显示的文字。

小组列表优先读取屏幕内的公开主帖。「全文不可用」表示单帖不允许访客阅读，其他帖子继续检测。「暂缓读取」表示站点限流或连续读取失败，可悬停查看预计恢复时间。详情页需要能确认访客可读，主帖和长回复分别计分。登录后无法确认时可以手动选中文字。日记、广播、首页动态、同城活动详情、豆列介绍和评语按可识别的正文检测。短回复和短动态不显示标签。可识别的引文、摘录和转发内容会被跳过，手工粘贴的引文仍可能影响结果。

可以在侧边栏关闭**自动标记 → 豆瓣**，也可以通过**检测速度**查看读取和推理耗时。升级到 v0.20.0 时，浏览器可能提示允许访问 `book.douban.com`、`music.douban.com` 和 `www.douban.com`。

## 申诉公示

觉得人乎把一篇帖子误判成了 AI，可以把它放到[申诉公示](https://zhihuman.web.app/allowlist/)，请读者凭感觉投票。人乎不评价、不下结论，投票也不会改变检测。规则写在公示页上。

- 可以申诉知乎回答和专栏文章、B 站视频、豆瓣影评、书评、乐评和长评。提交是匿名的，提交人不写任何文字，只附一段不超过 300 字的摘录和原文链接。
- 0.23.0 起，扩展在这些帖子的检测结果旁有**认为误报？去申诉**（公示开放一键提交时才显示）：在新标签页打开提交页，预先填好帖子链接和从检测正文开头取出的摘录，你确认后才发送。也可以直接在[提交页](https://zhihuman.web.app/review/new/)贴链接和摘录。
- 被申诉过的帖子照常检测。页面上的检测标记平时只显示分数；指针停在标记上（或用键盘移到它上面）时露出一个小标：被申诉过的写「有人申诉」，点开是它的申诉页；没被申诉过、可以一键申诉的写「申诉」，打开提交页。侧边栏的检测结果下方不用悬停，直接显示这些入口。

## 本地推理与隐私

- 检测的文字留在浏览器；统计见上。Chrome 扩展优先使用 WebGPU，可用时通过 GPU 运行，其他情况下使用 WASM 在 CPU 上运行。
- 检测 PDF 时，扩展向 PDF 所在的网站再请求一次这个文件（和浏览器打开它时的请求相同），在侧边栏里解析，不发往别处。
- 检测 B站视频时，扩展在视频页面里向 B站请求这个视频的信息和字幕（和播放器打开字幕时的请求相同，带着你在 B站的登录），字幕在本机检测，开启封面标记后也可在后台检测。
- 扩展从魔搭 ModelScope 下载人乎 0.9 模型，支持断点续传。从 v1.6.0 起，已装好旧模型的用户会自动在后台更新模型。从人乎 0.8 升级到 0.9 约需下载 618 MB，进度、暂停和续传都在侧边栏。离线、检测到省流模式或蜂窝网络时，请稍后手动更新。浏览器对下载文件做 SHA-256 校验。可从侧边栏底部删除模型。
- 扩展每天最多从项目网站下载一次被申诉帖子的公开名单，里面只有帖子编号的截短哈希，在本机和你看到的帖子比对，请求只由扩展自己的页面发出，不带站点凭据和来源页地址，内容与你在读什么无关。只有你点了「有人申诉」或「认为误报」才会打开网页；「认为误报」带去的内容放在网址 `#` 后面，不会发给任何服务器，你在网页上确认后才发送，这个网址（含摘录）会留在浏览器的历史记录里。
- 点击图标会授权扩展读取当前页面。知乎和豆瓣的标记使用 `www.zhihu.com`、`movie.douban.com`、`book.douban.com`、`music.douban.com` 和 `www.douban.com` 的站点权限。豆瓣列表只限速请求同站公开长评、笔记、日记和小组主帖，省略站点凭据和来源页地址。

[隐私政策](https://zhihuman.web.app/privacy/)

## 从源码构建

[开发、测试与打包指南](BUILD.md)

## 许可证

原创扩展源码采用 MIT。安装包包含推理计算图，模型参数和分词器由浏览器首次使用时下载，适用各自的上游条款。 [MIT 许可证](LICENSE) · [第三方许可与模型来源](THIRD_PARTY_NOTICES.md)
