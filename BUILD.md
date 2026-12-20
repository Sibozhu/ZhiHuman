# 从源码构建

Chrome 和 Edge 正式版的提前回传由使用统计开关控制。构建时同时配置 `PULSE_DEPLOYMENT` 和 `PULSE_GATE`（仅填已部署的 workers.dev HTTPS 源地址）。签名只在服务端完成。打包前检查 `build-info.json` 的 `adaptive` 为 `true`。不设置后者时维持原来的常规队列。内测版仍使用独立的 `PULSE_PILOT`。

同时配置两个正式入口的非内测包使用独立帖子队列和本机诊断。先确认接收端支持纯帖子批次（schema 7）。纯汇总走签名入口，独立帖子只走直连接收端。保留旧版选择和已冻结的混合批次。验证时使用虚拟地址运行 `node test/independent-reports.mjs`、`node test/firefox-consent.mjs` 和 `node test/community-panel.mjs`。回传诊断只在点击「复制诊断信息」时生成。仅读取本机状态和已有唤醒安排，不触发重试。诊断须用户手动分享，不要在公开问题中粘贴队列内容或安装编号。

Firefox 手动安装包继续用 `npm run build:firefox`，不配置回传。Mozilla 商店版面向桌面 Firefox 140 及以上，须同时设置 `PULSE_DEPLOYMENT`、`PULSE_GATE` 和 `PULSE_FIREFOX=1` 后运行 `npm run build:firefox`。核对 `dist-firefox/build-info.json` 的 `countsDefault` 为 `browser`。未获浏览器授权时不排队、不发送。客户端类别和插件、模型版本计数跟随已有使用汇总，分平台统计需要浏览活动权限，帖子分享还需用户在侧栏明确选择和 Firefox 对应授权。两种包的 ID 相同，上架前需用审核源码重新构建并逐文件核对。

使用 Node.js 22.12 或更新版本。

```bash
npm ci
npm run build
npm test
```

`npm run build` 生成可加载的 `dist/`，`npm run build:firefox` 生成 Firefox 用的 `dist-firefox/`（侧边栏用 `sidebar_action`，后台是事件页，检测模型运行在后台页面里）。扩展不打包任何名单：被申诉帖子的公开名单由扩展运行时从网站下载（`src/appeals_store.js`）。官网是 zhihuman.web.app：`SITE_URL=https://zhihuman.web.app/ SITE_BASE=/ npm run site` 在 `_site/` 生成它，维护者另行发布。不带 `SITE_URL` 时生成的是 GitHub Pages 上的旧地址（`main` 的 `docs/`）：那里每个页面都转到 zhihuman.web.app 的同一页，已安装的旧版本还要用的文件（`allowlist.json`、`detector/`、`downloads/` 等）照常提供。更新网站时，维护者运行 `npm run site:docs` 并将生成的文件纳入 PR。`npm test` 检查申诉公示的共享规则和网站页面和扩展里的申诉部分，在 Chrome 中验证问题页逐条检测和滚动加载，并运行哈希与数值转换测试。维护者可运行 `python3 scripts/package.py`，把正式构建打包为 GitHub 发行用的 `release/zhihuman-chrome.zip` 和 Chrome 商店用的 `release/zhihuman-chrome-web-store.zip`。`npm run store:check` 查询商店当前版本并检查商店包能否提交，`npm run store:submit -- --confirm` 上传并送审，凭据的放法见 `scripts/publish-store.mjs` 开头。

遇到问题时，请附 Chrome 版本、扩展版本和复现步骤。 [提交 Issue](https://github.com/Sibozhu/ZhiHuman/issues/new)

0.9（UT-42）导出时需要同一版本的 auxiliary.safetensors、r21_model.py 和 predict.py。文档分类使用第 14、19 层的特征与中文残差校正。两组小权重内置在计算图中。浏览器按语言选取前缀，中文字幕共用中文前缀。导出脚本对照发布方的默认推理入口校验输出。

更换检测模型时，核实可用的固定版本下载源（人乎 0.9 由魔搭提供），在扩展清单里只保留需要的下载域名，再更新 `models_ms/` 里的 `model_manifest.json`（各文件的大小、SHA-256 和固定版本的下载地址）、计算图和自检参考。已安装的用户升级后只重新下载哈希有变化的文件，新文件校验通过后才替换旧文件。

运行 `npm run integrations` 可重新生成官网推理页面、油猴脚本和 DSH 安装包。发新版时先更新 `integrations/dsh/package.json` 里的接入版本，再将生成的 `docs/` 提交到项目仓库。

## 同步官网与仓库首页

发版时，在 `site/roadmap.json` 登记 GitHub 正式版，运行 `npm run site:docs`，再用 `npm run site:check -- vX.Y.Z` 核对本次标签。商店版本独立显示。日常测试离线检查两份 README、路线图及示例图，不下载模型。

修改示例原文或更换模型时，先运行 `npm run build`，再用 `MODEL_FILES=/path/to/files node scripts/score-examples.mjs --write` 对完整样文重新评分。目录需包含解压后的模型文件。修改分数或标记样式后，用装有中文字体的环境运行 `node scripts/preview.mjs`，检查生成的图片，再同步文档。示例使用模拟内容，勿导入用户记录。
