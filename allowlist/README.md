# 白名单

如果你能证明被误报的内容是人写的，可以申请核验。审核通过的内容加入白名单，在支持白名单的版本里显示「已核验」。

白名单公开可查，每条记录一个 JSON 文件，放在 [`entries/`](entries/) 里。[查看白名单](https://sibozhu.github.io/ZhiHuman/allowlist/)

扩展把名单打包在安装包里，并且每天最多从网站下载一次最新版本。匹配在你的浏览器里完成，你正在看的网址不会被发送出去。

## 怎么申请

- 填写[申请核验表](https://github.com/Sibozhu/ZhiHuman/issues/new?template=allowlist.yml)，维护者审核后代你添加。从源码构建的 Chrome 扩展可在检测结果下方打开预填了网址和标题的申请表。
- **会提 PR：** 在 `entries/` 里新建一个文件，然后提交 Pull Request。下面是格式说明。

申请会公开显示在 GitHub 上，包括网址和你提交的证据。

## 选择类型

| type | 适用范围 | target 写什么 | 谁可以提交 |
| --- | --- | --- | --- |
| `zhihu-answer` | 一条知乎回答 | 回答 id，即网址 `/answer/` 后面的数字 | 任何人 |
| `zhihu-article` | 一篇知乎专栏文章 | 文章 id，即 `zhuanlan.zhihu.com/p/` 后面的数字 | 任何人 |
| `url` | 其他网站上的一篇文章 | 文章网址 | 任何人 |
| `zhihu-author` | 一位知乎作者 `covers_until` 及以前发布的回答和文章 | 个人主页 `zhihu.com/people/` 后面那一段 | 作者本人 |
| `site` | 一个网站或栏目 `covers_until` 及以前发布的文章 | 网站或栏目网址 | 作者或站长本人 |

作者和网站类的记录只覆盖 `covers_until` 当天及以前发布的内容。之后发布的内容照常检测，标记上只会附带说明“作者已核验”。如果页面上读不到发布日期，也照常检测。

## 什么证据有用

`evidence` 至少一条，最多十条。每条包含网址 `url` 和一句说明 `note`。证据要能让陌生人自己核对，例如：

- 2022 年 11 月 30 日（ChatGPT 发布）以前的存档快照，比如 [Wayback Machine](https://web.archive.org/)。`reason` 写 `published-before-llm`。
- 写作过程记录：草稿的版本历史、仓库提交记录、手稿照片。`reason` 写 `manual-review`。
- 作者本人申请，并按下一节的方法证明了身份。`reason` 写 `author-verified`。

只说“这是我自己写的”不算证据。

## 证明身份

`zhihu-author` 和 `site` 必须写 `ownership`。

- **`well-known`（只用于自己的域名）：** 在站点上放一个 `https://你的域名/.well-known/aitext-detector.txt`，内容写一行 `github: 你的GitHub用户名`。CI 会自动检查。
- **`profile`：** 在 `proof_url` 指向的页面上写 `aitext-detector:你的GitHub用户名`，比如知乎个人简介或博客的“关于”页。维护者会人工检查，合并后可以删掉。

## 文件格式

文件名是 `<id>.json`，`id` 用小写字母、数字、`.`、`_`、`-`，建议写成 `类型-目标`。[`examples/`](examples/) 里有三个完整示例，[`schema.json`](schema.json) 可以让编辑器给出提示。

```json
{
  "$schema": "../schema.json",
  "id": "zhihu-answer-123456789",
  "type": "zhihu-answer",
  "target": "123456789",
  "title": "回答所在问题的标题",
  "reason": "published-before-llm",
  "evidence": [
    { "url": "https://web.archive.org/web/2021/https://www.zhihu.com/question/987654321/answer/123456789", "note": "2021 年的存档快照" }
  ],
  "submitted_by": "你的GitHub用户名",
  "submitted_at": "2026-11-30"
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `submitted_by` | 是 | 你的 GitHub 用户名，必须和 PR 作者一致 |
| `submitted_at` | 是 | 提交日期，`YYYY-MM-DD` |
| `covers_until` | 作者、网站必填 | 覆盖这一天及以前发布的内容，不能晚于 `submitted_at` |
| `ownership` | 作者、网站必填 | `{ "method": "well-known" }` 或 `{ "method": "profile", "proof_url": "..." }` |
| `note` | 否 | 给审核者的补充说明，不超过 500 字 |

提交前可以在本地检查：

```bash
node scripts/allowlist.mjs check
```

## 审核和撤销

申请和审核都在 GitHub 上公开进行，任何人都可以查看。网站白名单页的「审核怎么做」逐句照这一节写。

- **只认能核对的证据。** 2022 年 11 月 30 日以前的存档快照、草稿的版本历史、手稿照片这类陌生人自己能核对的材料，或者作者本人按[申请页](https://zhihuman.web.app/submit/)的方法证明身份。只说“是我写的”、读者觉得像人写，或者检测分数低，都不能作为依据。
- **通常一周内回复。** 维护者通常在一周内回复申请：收录、请你补充材料，或者说明为什么不收录。
- **随时可以撤回。** 申请还没处理时，关闭自己提交的 Issue 就算撤回。已经收录的记录，作者本人可以填[撤回或复核表](https://github.com/Sibozhu/ZhiHuman/issues/new?template=allowlist-review.yml)提一个 Issue 撤下。任何人发现记录有问题，都可以提 PR，给它加上 `revoked`。撤销的记录不会删除，标明“已撤销”和原因，历史保留在网站和 Git 里。
- **可以申请第二人复核。** 不同意审核结果时，任何人都可以填[撤回或复核表](https://github.com/Sibozhu/ZhiHuman/issues/new?template=allowlist-review.yml)，写明理由。有其他项目成员时，由没有参加第一次审核的成员复核；暂时没有时，会在 Issue 里说明。
- **读者的 👍 只用来排顺序。** 觉得申请里的内容是人写的读者，可以给申请的 Issue 点 👍。👍 只用来安排审核的先后，不决定是否收录。

撤销时写成 `"revoked": { "date": "YYYY-MM-DD", "reason": "撤销原因" }`。

PR 上的检查会核对格式、重复记录、提交人是否与 PR 作者一致，以及 `well-known` 文件。检查通过后由维护者审核证据，合并即生效。审核通过后，维护者运行 `npm run site:docs`，把生成的 `docs/` 更新纳入同一次合并。GitHub Pages 随后发布新名单，包含核验功能的扩展会在下次同步时读取它。

核验只说明“有证据表明这篇是人写的”，不代表对内容质量或观点的认可。
