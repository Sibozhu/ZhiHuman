<!-- 此文件由 site/roadmap.json 生成。更新后运行 npm run site:docs。 -->
# 适配路线图

人乎目前已适配知乎、B 站、豆瓣（电影、读书、音乐）。[已适配范围与截图](README.md#已适配的平台) · [官网进度](https://sibozhu.github.io/ZhiHuman/roadmap/)

## 最近进展

- **三站标签稳定性改进。** 减少重复绘制，悬停可查看处理阶段。 [v0.19.1](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.19.1)
- **平台标记集中管理。** 新增知乎专栏、B 站个人空间和搜索页支持，优先检测屏幕中的内容。 [v0.19.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.19.0)
- **豆瓣电影已适配。** 作品页和列表逐条标记，单篇影评标签上线。 [v0.18.0](https://github.com/Sibozhu/ZhiHuman/releases/tag/v0.18.0)
- **B 站按语言选字幕。** 将字幕列表和单条字幕的读取拆成两步。 [PR #55](https://github.com/Sibozhu/ZhiHuman/pull/55)

## 近期可认领

欢迎在 Issue 里留言认领。可以先提供公开页面样本和期望的标签位置，也可以提交正文提取或页面测试的 PR。首批从公开单篇开始，再根据实测评估列表标记。

| 平台 | 第一份 PR 的范围 | Issue |
| --- | --- | --- |
| 掘金 | 提取公开技术文章正文，在单篇标题旁显示检测标签。 | [#63](https://github.com/Sibozhu/ZhiHuman/issues/63) |
| CSDN | 支持公开博客单篇，跳过目录、推荐区和代码块。 | [#64](https://github.com/Sibozhu/ZhiHuman/issues/64) |
| 小红书 | 检测已打开的图文笔记正文，在标题附近标出结果。 | [#68](https://github.com/Sibozhu/ZhiHuman/issues/68) |

## 候选平台

- **聚宽** · 公开策略帖。先补充中国大陆环境的页面样本，再验证正文提取与标记位置。 [Issue #65](https://github.com/Sibozhu/ZhiHuman/issues/65)
- **博客园** · 公开技术博客。参考掘金和 CSDN 的正文提取与标签体验。
- **微信公众号** · 已有侧栏正文检测，候选任务是增强单篇文章的检测体验。
- **豆瓣公开小组长帖** · 已有侧栏正文检测，调研在小组列表上逐条标记。
- **豆瓣游戏与舞台剧** · 分别验证游戏评论和剧评列表、详情页与公开全文读取，排除攻略、演出信息和讨论区。
- **雪球** · 评估公开长帖的正文提取与投资分析文体上的误报。
- **什么值得买** · 调研公开长评测和折叠正文的读取方式。

欢迎带公开页面样本，说明你希望在哪里看到标记。[推荐或认领候选平台](https://github.com/Sibozhu/ZhiHuman/issues/new?title=%E5%B9%B3%E5%8F%B0%E9%80%82%E9%85%8D%E5%BB%BA%E8%AE%AE+%C2%B7+&body=%E5%B9%B3%E5%8F%B0%E4%B8%8E%E9%A1%B5%E9%9D%A2%E7%B1%BB%E5%9E%8B%0A%0A%E5%85%AC%E5%BC%80%E6%A0%B7%E6%9C%AC%E9%93%BE%E6%8E%A5%0A%0A%E5%B8%8C%E6%9C%9B%E5%9C%A8%E5%93%AA%E7%9C%8B%E5%88%B0%E6%A0%87%E8%AE%B0%0A%0A%E6%98%AF%E5%90%A6%E6%84%BF%E6%84%8F%E8%AE%A4%E9%A2%86)

## 语种计划

当前提供中文检测。英文检测暂时关闭，下一步是补误报评测。欢迎附上公开来源、文体和大致写作时间。[提供英文评测样本](https://github.com/Sibozhu/ZhiHuman/issues/66) · [提供其他语种样本](https://github.com/Sibozhu/ZhiHuman/issues/new?title=%E8%AF%AD%E7%A7%8D%E8%AF%84%E6%B5%8B+%C2%B7+&body=%E8%AF%AD%E7%A7%8D%0A%0A%E5%85%AC%E5%BC%80%E6%A0%B7%E6%9C%AC%E9%93%BE%E6%8E%A5%0A%0A%E6%96%87%E4%BD%93%E5%92%8C%E5%A4%A7%E8%87%B4%E5%86%99%E4%BD%9C%E6%97%B6%E9%97%B4)
