# 人乎 Google 统计部署

运行环境由 Apps Script、Firestore 和 Firebase Hosting 提供。无需在开发机常驻进程。只部署基础汇总，二级明细仅供本机试运行。

1. 使用 Node.js 22 和 Google clasp 3。CLASP、CLASP_AUTH 分别指向可执行文件和登录凭据，保存在仓库外。恢复部署前先核对 release/google 下两个脚本目录各自的 .clasp.json 与线上 ID。
2. 设置 PULSE_ADMIN 和 PULSE_DEPLOYMENT 分别为访问码服务和接收端的部署 ID。PULSE_SECRET_FILE 指向仓库外权限 0600 的 JSON 文件。其中 salt 是随机 16 字节的小写十六进制，key 是独立随机 32 字节的小写十六进制同步密钥。verifier 是对浏览器派生证明再做 SHA-256 的小写十六进制。证明使用 PBKDF2-HMAC-SHA256，访问码和 salt 字符串按 UTF-8 编码，迭代 600000 次，输出 32 字节并转小写十六进制。PULSE_SALT 仅为公开的 salt，不可使用同步密钥。修改访问码需要更新 verifier，若更换 salt 还要重新构建网站。
3. 运行 bash stats/google/deploy.sh 推送源代码，再按原 ID 更新两份 Web 应用的版本。两个端点均允许匿名请求。admin 无 OAuth 范围，仅通过 doPost 校验凭据，限制每五分钟十次错误尝试，页面 15 分钟后自动锁定。collector 以维护者身份访问 Firestore，在编辑器中首次运行 setup 授权并创建小时触发器。同步只传按日汇总并校验 HMAC 和时间戳。不要发布 release/google 下的脚本源码或将密钥提交至 Git。
4. 首次初始化时先在本机生成测试构建并在 Google 创建两个独立的脚本与部署，记录 ID 后再注入正式配置。无 PULSE_SECRET_FILE 时构建到 release/google-test，只能用于测试。
5. 运行 node scripts/site.mjs release/google-site 和 npm run build。网站只含公开盐值和端点 URL。验证错误码、正确码、退出、匿名查询拒绝和首次同步。发布前核验真实 Chrome 的跨域、重定向、关闭分享与重复批次。保持 Firestore 禁止客户端直连。
6. 限流采用随机安装标识，每 24 小时最多接收一次。每小时最多处理 100 个通过格式检查的请求。批次回执有效期 14 天。额度耗尽会中断服务，不能保证阻止恶意流量。异常时在 Google 管理部署中归档 collector 即可停止接收。

测试说明见上一级 README。test/google-pulse.mjs 在本机模拟 Apps Script 服务并连接 Firestore 模拟器，不代替线上授权和 HTTPS 验证。
