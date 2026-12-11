# 人乎桌面版（macOS）

菜单栏里的小组件，在任何应用里检测文字的 AI 写作信号。检测用的是和浏览器扩展相同的模型与推理代码，全部在这台电脑上完成，文字不会上传。

## 用法

| 操作 | 作用 |
| --- | --- |
| 在任何应用里选中文字，按 <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>D</kbd> | 读取选中的文字并检测，结果弹在鼠标旁边。读不到选区时检测剪贴板里的文字。少数应用不提供选区，这时会替你按一次 <kbd>⌘</kbd><kbd>C</kbd> 再把剪贴板原样放回；剪贴板里的内容没法完整保存时不会按，直接检测剪贴板 |
| 按 <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>S</kbd> | 框选屏幕上的一块区域，用 macOS 自带的文字识别（中英文）读出文字再检测。图片、扫描件、不能复制的页面都可以 |
| 点菜单栏图标 | 打开小组件，可以粘贴文字或拖入 .txt / .md 文件；框外点一下或按 Esc 收起。菜单栏放不下图标时（带刘海的 MacBook 上常见），在启动台里再次打开人乎也会打开小组件 |
| 图钉按钮 | 固定为浮动窗口，留在最前面，可以拖到任何位置 |
| ⋯ 菜单 → 复制后自动检测 | 可选。复制 200 字以上的文字后，菜单栏图标旁直接显示有 AI 信号的比例。输入框里有还没检测的文字时不会被替换。密码管理器等标记为不应读取的内容会跳过 |
| ⋯ 菜单 → 快捷键 | 换一组快捷键：<kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>D</kbd> / <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>S</kbd>（默认）、<kbd>⌥</kbd><kbd>D</kbd> / <kbd>⌥</kbd><kbd>S</kbd>（和 Bob、Easydict 相同）或 <kbd>⌃</kbd><kbd>⌥</kbd><kbd>D</kbd> / <kbd>⌃</kbd><kbd>⌥</kbd><kbd>S</kbd>。不用 <kbd>⌥</kbd><kbd>⌘</kbd><kbd>D</kbd>：那是 macOS 隐藏程序坞的快捷键 |

结果先给一句结论和圆环（有 AI 信号的文字占比），再给标出句子的原文，可以切换「只看标记」。细节数字在「详情」里。

和浏览器扩展一样，英文检测暂时关闭：主要不是中文的文字不会检测。

## 模型：已经下载过就不再下载

首次启动时会先在这台电脑上找已经下载过的模型，找到就直接用，不联网：

- 人乎浏览器扩展下载过的那一份（Chrome 及其 Beta、Canary、for Testing 版本，Chromium、Edge、Brave、Arc、Vivaldi 的各个用户资料，以及 Firefox 的各个配置文件）；
- Hugging Face 和魔搭的本地缓存；
- 也可以在下载提示里点「从文件夹导入」，选模型文件所在的文件夹。

找到的文件按 `models_ms/model_manifest.json` 里的 SHA-256 逐个校验，再以写时复制（APFS）的方式放进应用自己的数据目录，不额外占空间。都找不到时才下载：下载的是上游发布的原始模型文件（约 653 MB，自动选 Hugging Face 或魔搭里较快的一个，可暂停和续传），下载后在本机转换成检测用的文件并校验。转换期间需要约 1.3 GB 可用空间，完成后原始文件会删除。⋯ 菜单里可以删除模型，浏览器扩展里的那一份不受影响。

查找浏览器里的那一份时，macOS 可能会询问是否允许人乎访问其他应用的数据。允许后才能找到并复用；不允许（或系统直接拒绝）时当作没有找到，改为下载，其他功能不受影响。

## 权限

- **辅助功能**：读取其他应用里选中的文字需要它。没有授权时检测选中文字的快捷键改为检测剪贴板，小组件里会给出打开设置的按钮。
- **屏幕录制**：框选屏幕需要它，第一次使用时系统会询问。

两项都只用于上面的功能，读到的文字只在本机检测。

## 从源码运行和打包

需要 Node.js 22.12 或更新版本、Xcode 命令行工具（编译读取选区和识别文字用的 `native/helper.swift`）。

```sh
npm ci                 # 在仓库根目录
cd desktop
npm ci
npm start              # 构建并运行
npm test               # 端到端测试；设置 ZHIHUMAN_TEST_MODEL_DIR 为模型文件夹时，额外测完整检测和下载
npm run dist           # 生成 release/ 下的 .dmg（Apple 芯片和 Intel 各一个）
```

npm 11 默认不运行安装脚本，`npm start` 会补装 Electron 本体；网络不通时可设置 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`，`npm start` 和 `npm run dist` 都会用它；不设置时从 GitHub 下载 Electron。

没有 Xcode 命令行工具时，macOS 上的构建会在编译 `native/helper.swift` 这一步失败，不会生成缺少选区和屏幕文字功能的应用。

测试用的入口只在从源码运行时存在：`ZHIHUMAN_*` 环境变量、`--remote-debugging-port`、页面上的 `window.__zhDesktop` 以及读取窗口位置和上次结果的两个接口。打包后的应用会忽略它们。

打包出来的应用只做了临时签名（ad-hoc），没有经过 Apple 公证。从网上下载后第一次打开，需要在 Finder 里右键点应用选「打开」，或者执行 `xattr -cr /Applications/人乎.app`。临时签名没有固定的开发者身份，每次重新打包后，macOS 会把它当成另一个应用，辅助功能和屏幕录制需要重新授权。

打包时启用了 Hardened Runtime，并关闭了几项 Electron 开关（`package.json` 里的 `electronFuses`）：应用不能被当作 Node.js 运行，不读取 `NODE_OPTIONS`，不接受 `--inspect` 参数，只从经过完整性校验的 `app.asar` 加载代码。签名用的是 electron-builder 默认的权限文件：`com.apple.security.cs.allow-jit` 和 `com.apple.security.cs.allow-unsigned-executable-memory`（V8 以及 WebGPU / WASM 的即时编译需要），`com.apple.security.cs.disable-library-validation`（临时签名没有团队 ID，不加这一项就加载不了 Electron 自带的框架）。

## 结构

| 文件 | 内容 |
| --- | --- |
| `main.js` | 主进程：菜单栏图标、弹出窗口、快捷键、调用 `native/helper.swift` 编译出的辅助程序、剪贴板、通过 `zhihuman://app/` 提供页面和模型文件 |
| `model.js` | 模型文件：查找本机已有的副本、导入与校验、下载与续传、本机转换 |
| `native/helper.swift` | 读取选中文字（辅助功能接口，必要时模拟 ⌘C 并还原剪贴板，剪贴板无法完整保存时不模拟）、框选屏幕、Vision 文字识别 |
| `src/widget.js`、`static/` | 小组件页面；检测调用仓库里的 `src/worker.js` |
| `test.mjs` | 用真实的 Electron 窗口跑的端到端测试 |

Windows 版还没有做：主进程和页面可以在 Windows 上运行（<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd> 检测剪贴板），读取选区和框选屏幕需要另写 Windows 的实现。
