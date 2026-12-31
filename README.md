<p align="center">
  <a href="https://zhihuman.web.app/"><img src="site/hero/readme-zh.webp" alt="人乎 · ZhiHuman · 在知乎、B 站和豆瓣查看中文 AI 写作信号。"></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="https://img.shields.io/chrome-web-store/v/lpipdnncdhocbkjcdcmdbfnfmcbogdio?label=Chrome%20Web%20Store&color=2563eb&style=flat-square&cacheSeconds=300" alt="Chrome Web Store"></a>
  <!-- edge:begin --><a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fbihdgkdhgfdmdonaigiopfidkcfbhgpo&query=%24.version&prefix=v&label=Microsoft%20Edge%20Add-ons&color=087f83&style=flat-square&cacheSeconds=300" alt="Microsoft Edge Add-ons"></a><!-- edge:end -->
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/%E4%BA%BA%E4%B9%8E/"><img src="https://img.shields.io/amo/v/3174543?label=Firefox%20Add-ons&color=7c3aed&style=flat-square&cacheSeconds=300" alt="Firefox Add-ons"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-238636?style=flat-square" alt="MIT"></a>
</p>

> <strong>人乎不支持用于学术论文和作业的审查。</strong>论文照样能检测，但结果不能作为认定学术不端的依据。

<p align="center">
  <strong>中文 · 本机检测</strong> · 200 字起 · 首次下载约 653&nbsp;MB
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio"><img src="site/hero/chrome-zh.svg" alt="Chrome 商店安装"></a>&nbsp;
  <a href="https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo"><img src="site/hero/edge-zh.svg" alt="Edge 商店安装"></a>&nbsp;
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/%E4%BA%BA%E4%B9%8E/"><img src="site/hero/firefox-zh.svg" alt="Firefox 商店安装"></a>
</p>

<p align="center">
  <a href="https://zhihuman.web.app/install/chrome/#manual-install">手动安装 ZIP</a> ·
  <a href="#油猴">油猴</a> ·
  <a href="#dsh-web">DSH&nbsp;Web</a> ·
  <a href="https://zhihuman.web.app/install/macos/">macOS</a>
</p>

---

<p align="center">
  <a href="https://zhihuman.web.app/">官网</a> ·
  <a href="https://github.com/Sibozhu/ZhiHuman/releases">GitHub 发布</a> ·
  <a href="#了解人乎">了解人乎</a> ·
  <a href="#已适配的平台">三站示例</a> ·
  <!-- research:begin --><a href="https://github.com/LC1332/zhihuman-ai-detect">模型与数据</a><!-- research:end --> ·
  <a href="ROADMAP.md">路线图</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <sub><strong>核心贡献者</strong> · 按 GitHub 用户名字母顺序排列</sub><br>
  <sub><a href="https://github.com/LC1332">@LC1332</a> &nbsp; <a href="https://github.com/saltyfishtree">@saltyfishtree</a> &nbsp; <a href="https://github.com/Sibozhu">@Sibozhu</a> &nbsp; <a href="https://github.com/SirlyDreamer">@SirlyDreamer</a></sub>
</p>

## 安装与首次使用

<a id="在讨论页使用"></a>
<a id="在-pdf-和论文页使用"></a>

### Chrome 扩展

1. 在电脑上[安装到 Chrome](https://chromewebstore.google.com/detail/lpipdnncdhocbkjcdcmdbfnfmcbogdio)（121 及以上）。首次打开引导页通常会从魔搭自动下载模型。点工具栏的人乎图标，可在侧边栏看进度、暂停或续传。
2. 知乎主站和豆瓣默认开启。想看知乎专栏和 B 站，在引导页点**一键授权**。若工具栏出现「缺」，在侧边栏的**自动标记**里补齐授权，再刷新原网页。
3. 模型就绪后，打开知乎推荐页看第一条分数。还可以检查当前页面、选区、粘贴的中文、[带文字层的 PDF](https://zhihuman.web.app/install/chrome/#pdf) 或 [OpenReview 讨论](https://zhihuman.web.app/install/chrome/#openreview)。

检测到省流模式、蜂窝网络或离线时，联网后在侧边栏手动下载。关闭引导页和侧边栏后下载仍会继续，退出浏览器后可在侧边栏恢复。[Chrome 指南与 ZIP 安装](https://zhihuman.web.app/install/chrome/)

### Microsoft Edge

[从 Microsoft Edge 加载项商店安装](https://microsoftedge.microsoft.com/addons/detail/bihdgkdhgfdmdonaigiopfidkcfbhgpo)，按上面的步骤准备模型和授权。商店版自动更新。商店打不开时可用 [Edge ZIP](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-edge.zip)，[手动安装和更新](https://zhihuman.web.app/install/edge/)。

### Firefox

[从 Firefox 附加组件商店安装](https://addons.mozilla.org/zh-CN/firefox/addon/%E4%BA%BA%E4%B9%8E/)（桌面 Firefox 140 及以上）。Firefox 会自动更新扩展，重启后无需重新载入。点工具栏里的人乎图标，可在侧栏查看模型进度。Firefox 版使用 CPU，在知乎和豆瓣自动标记。看 B 站视频时，登录后可在视频页通过侧栏检测中文字幕。

Firefox 128 及以上也可[临时载入 ZIP](https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-firefox.zip)，重启后需重新载入。[Firefox 安装与使用指南](https://zhihuman.web.app/install/firefox/)

## 怎么读分数

**56% AI** 表示已检测的文字中，约 56% 的字在出现 AI 写作信号的句子里。仅凭分数无法认定作者身份。三个圆点表示正在排队或处理，分数后带「…」表示还会更新，「仅开头」表示后续检测中断。

Chrome 和 Edge 授权并登录 B 站后，视频封面会显示字幕分数。**字幕 0% AI** 表示已检测的字幕里没有出现信号，画面和声音不参与检测。红色的 **B 站标注 · 含 AI** 来自平台，悬停可看字幕实测分。英文检测因误报偏多暂时关闭。

<!-- roadmap:begin -->
## 已适配的平台

下面是模拟页面，示例文字由人乎 0.9 在本机预先检测。[在官网切换平台、试读全文](https://zhihuman.web.app/#platforms)

<a id="在知乎使用"></a>

### 知乎

回答旁看分数，展开后可高亮有信号的句子。 [使用指南](https://zhihuman.web.app/install/chrome/#zhihu)

[![知乎推荐页的两条示例回答，标题右侧显示分数和信号条](docs/assets/zhihu-preview.webp)](docs/assets/zhihu-preview.webp)

<a id="在-b站视频上使用"></a>

### B 站

左图显示字幕分数。右图模拟 B 站的平台标注，在插件中悬停可看字幕分数。 [使用指南](https://zhihuman.web.app/install/chrome/#bilibili)

[![B 站封面示例，左为字幕实测分数，右为模拟的平台 AI 标注](docs/assets/bilibili-preview.webp)](docs/assets/bilibili-preview.webp)

<a id="在豆瓣使用"></a>

### 豆瓣作品与社区

影评、书评和社区长文逐条标记。带「摘要」的结果只覆盖当前可见的片段。 [使用指南](https://zhihuman.web.app/install/chrome/#douban)

[![两篇豆瓣长评的分数和一条字数不足的短评](docs/assets/douban-preview.webp)](docs/assets/douban-preview.webp)

## 了解人乎

- [为了搞清楚知乎上到底有多少 AI，我自己忍不住训了个人机检测模型](https://zhuanlan.zhihu.com/p/2112117115834712900)　<sub>李鲁鲁(cheng) · 知乎 · 2026.12.04</sub>
- [人乎：实用开源 SOTA 中文 AI 文本检测模型 & 在线 AI 内容检测插件](https://zhuanlan.zhihu.com/p/2117180157077230208)　<sub>李鲁鲁(cheng) · 知乎 · 2026.12.18</sub>

**研究资料**　[研究仓库与引用](https://github.com/LC1332/zhihuman-ai-detect) · [插件模型权重](https://modelscope.cn/models/LuoTuo2023/zhihuman-AI-text-detect-0.9) · [公开数据集](https://huggingface.co/datasets/chengli-thu/detect-ai-aligned-pairs)

## 平台与语种进展

[GitHub v1.11.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v1.11.1)　[全部更新](https://zhihuman.web.app/changelog/)

参与适配　[掘金](https://github.com/Sibozhu/ZhiHuman/issues/63) · [CSDN](https://github.com/Sibozhu/ZhiHuman/issues/64) · [小红书](https://github.com/Sibozhu/ZhiHuman/issues/68) · [英文评测](https://github.com/Sibozhu/ZhiHuman/issues/66)

[完整路线图](ROADMAP.md) · [推荐新平台](https://github.com/Sibozhu/ZhiHuman/issues/new?title=%E5%B9%B3%E5%8F%B0%E9%80%82%E9%85%8D%E5%BB%BA%E8%AE%AE+%C2%B7+&body=%E5%B9%B3%E5%8F%B0%E4%B8%8E%E9%A1%B5%E9%9D%A2%E7%B1%BB%E5%9E%8B%0A%0A%E5%85%AC%E5%BC%80%E6%A0%B7%E6%9C%AC%E9%93%BE%E6%8E%A5%0A%0A%E5%B8%8C%E6%9C%9B%E5%9C%A8%E5%93%AA%E7%9C%8B%E5%88%B0%E6%A0%87%E8%AE%B0%0A%0A%E6%98%AF%E5%90%A6%E6%84%BF%E6%84%8F%E8%AE%A4%E9%A2%86)

<!-- roadmap:end -->

## 其他安装方式

### 油猴

[在知乎用用户脚本逐条查看分数](https://zhihuman.web.app/install/tampermonkey/)，首次在网页右下角点**人乎 → 准备模型**。

### DSH Web

[安装到 DeepSeek Harness Web](https://zhihuman.web.app/install/dsh/)，在面板中粘贴中文检测。

### macOS 桌面版

[下载与安装](https://zhihuman.web.app/install/macos/)，在 Mac 上检查选区和屏幕文字。桌面版单独发布。[桌面版隐私说明](https://zhihuman.web.app/privacy/#macos)

## 申诉公示

觉得某条内容被误报了，可以悬停在分数上点**申诉**，或[手动提交](https://zhihuman.web.app/review/new/)。确认后，链接、最多 300 字的摘录和随附的分数等信息会公开。点**有人申诉**可查看投票。[申诉公示](https://zhihuman.web.app/allowlist/)供读者讨论，投票不改变检测结果。

## 本地推理与隐私

- 模型在本机运行，Chrome 和 Edge 优先使用 WebGPU。模型从魔搭下载并校验，检测字幕和 PDF 时会向原站请求相应文件。已安装的旧模型通常会在后台更新。
- **今日检测**里的足迹保存在本机。Chrome 和 Edge 正式版默认开启[使用统计](https://zhihuman.web.app/privacy/#stats)，包含次数、字数、分数分布、分日和分平台汇总、随机安装编号和批次号。支持客户端分类的版本还包含浏览器类别。支持版本统计的构建还会按插件和模型版本汇总检测次数。统计不含正文和网址。活跃时每 24 小时最多多发一批。可在侧边栏关闭并清除待发汇总。
- **分享检测过的帖子信息**默认关闭。另行同意后可分享帖子标识、标题、作者、互动数据、内容指纹、分数和点开或展开记录。支持独立分享的版本每 24 小时最多发送一批。新版单独开启后，关闭使用统计仍会分享帖子。沿用旧版选择的用户关闭统计时仍一起停发。
- 使用统计和帖子分享分别汇总北京时间每分钟的次数。分日时段随对应分享开关启停。新安装默认分享使用统计，帖子信息默认关闭。升级保留原有选择。旧版未开启分日时段的，仍只分享不带日期的分钟分布，主动重新开启对应分享后才开始按日期汇总。每批至少 5 个有效样本才附带分布。帖子按批去重，分日时段每天满 5 条才单独发送，每 24 小时最多一次。时段不标记具体帖子，仍可能推知使用时间。分日汇总保留 90 天。
- 在支持独立分享的版本，可在设置的「使用统计与帖子信息」下一键复制诊断信息。含运行环境、模型状态、开关及最近的回传与调度情况，仅在本机生成，不含帖子、网址或标识符。
- 上面的 Firefox 临时安装包、油猴、DSH Web 和 macOS 版不发送这两类数据。Firefox 商店版还需[浏览器授权](https://zhihuman.web.app/privacy/#firefox)。

[隐私政策](https://zhihuman.web.app/privacy/) · [Edge 隐私说明](https://zhihuman.web.app/privacy/edge/) · [提前回传条件](https://zhihuman.web.app/privacy/#adaptive)

<details>
<summary>早期测试记录的保留情况</summary>

测试版曾收集过一小批不带标题和作者的旧格式记录。新版不再发送这种记录，统计服务也不再接受；已经收到的仍保存在统计服务里，不显示出来。

</details>

## 从源码构建

[开发、测试与打包指南](BUILD.md)

## 许可证

原创扩展源码采用 MIT。安装包包含推理计算图，模型参数和分词器由浏览器首次使用时下载，适用各自的上游条款。 [MIT 许可证](LICENSE) · [第三方许可与模型来源](THIRD_PARTY_NOTICES.md)
