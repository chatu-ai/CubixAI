# 资料中心与网站后台（自建服务器）

一个独立网站，部署在自己的轻量服务器上，和官网（腾讯云 COS）分开：

- **资料中心** `https://res.cubixai.com/`：访客按目录权限查看方案资料（PPT 导出的 PDF），在线预览和下载的文件都带查看人水印。
- **后台** `https://res.cubixai.com/mgr/`：内部人员用邮箱验证码登录，管理「AI 洞察」文章、客户案例、资料中心，审核访客和下载申请。

## 工作方式

```
浏览器 ──HTTPS──▶ Nginx ──▶ Node 服务（127.0.0.1:8787，本目录）
                              ├─ 网页：资料中心 /、后台 /mgr/（cms-site/ 构建的静态文件）
                              ├─ 接口：/api/...（登录、后台、资料中心）
                              ├─ 数据库：/var/lib/cubixai-cms/cms.db（SQLite）
                              └─ 文件：  /var/lib/cubixai-cms/files/（图片、资料原件、水印副本）

后台「发布网站」──GitHub 接口──▶ 官网构建（ci.yml）──拉取 /api/public/content──▶ 上传 COS
推送到 main ──▶ deploy-cms.yml：测试、构建、经 SSH 传到服务器、重启服务
```

- 不依赖任何云服务：登录验证码用你自己的发信邮箱发送，数据库是一个文件，Node 自带 SQLite。
- 官网仍是静态网页。文章和案例在**官网构建时**从本服务拉取，访客打开官网不会连本服务（文章里的图片除外）。
- 后台保存只是改了本服务里的数据，**点「发布网站」后才会出现在官网上**（约 3～5 分钟）。资料中心的改动立即生效。
- 后台只维护中文。已有案例的英日韩译文仍在 `src/content/cases.ts`，按案例编号对应。

## 资料中心

### 目录权限

| 可见范围 | 谁能看 |
|---|---|
| 公开 | 任何人，不用登录 |
| 登录可看 | 用邮箱验证码登录并登记了**公司名称、姓名、联系电话**的访客 |
| 审核后可看 | 登记后经后台审核通过的访客。审核时可开放全部审核目录或只开放部分目录，可设有效期，到期自动失效 |

未登录的访客只看到公开目录；登记后看到「登录可看」的目录，「审核后可看」的目录显示为带锁，审核通过后打开。审核「不通过」的访客仍能看「登录可看」的目录；「停用」的只能看公开目录。

### 预览与下载

- 后台上传 **PDF**（PPT 在 PowerPoint / WPS 里「另存为 PDF」），最大 100MB，浏览器直接传给服务器。
- **在线查看**：服务为每位访客生成一份带水印的副本（邮箱、打码手机号、日期，斜向铺满每页，页脚注明授权给谁），链接 10 分钟有效；网页上逐页显示，再叠一层公司名称和姓名的水印，不提供保存按钮。
- **下载**：资料设为「允许申请下载」后，访客可以申请（填写用途）→ 后台在「下载申请」里批准并设有效期 → 访客在「我的下载申请」里下载。下载的文件水印里还带申请编号，能追溯到具体哪次下载。
- 每次查看、下载都有记录，可在资料详情和访客详情里看到。
- 原文件不对外：存在服务器数据目录里，没有公开地址；访客只能拿到水印副本带签名、10 分钟过期的链接。水印副本每天自动清理 2 天前的。
- 水印能追溯外传来源，但拦不住截图或拍照；真正机密的资料建议只放「审核后可看」的目录，并且只开放在线查看。

### 个人信息

资料中心会收集访客的邮箱、公司名称、姓名、电话，登记时要求勾选同意隐私政策（链接到官网 `/privacy`）。上线前请确认隐私政策写明了这些信息的收集目的、保存期限和联系方式（正文在 `src/data/privacyPolicy.ts`，属于法务内容，没有改动）。

## 后台角色

| 角色 | 能做什么 |
|---|---|
| 只读 | 查看所有文章、案例、资料、访客和申请（含草稿、隐藏的内容），不能修改 |
| 可修改 | 新建、修改、删除文章、案例和资料，上传文件，审核访客和下载申请，发布网站 |
| 管理员 | 在「可修改」基础上，管理后台人员（加人、改权限、移除），查看操作记录 |

谁能进后台由「后台人员」名单决定：任何邮箱都能收到验证码，但不在名单里的邮箱登录后看不到任何内容。至少要保留一位管理员，管理员不能降低或删除自己。

## 登录安全

- 验证码 6 位数字，10 分钟有效，用过即作废；同一邮箱 60 秒内只能发一次、每天最多 10 次，同一 IP 每小时最多 20 次；输错 5 次要重新获取。
- 登录后 30 天有效，凭证放在 HttpOnly Cookie 里，网页脚本读不到。数据库里只存验证码和登录凭证的摘要。
- 所有修改类请求只接受本站发起的 JSON 请求，防止其他网站冒用访客的登录状态。

## 开通步骤（一次性）

### 1. 准备

- 域名 `res.cubixai.com`：在域名解析里加一条 A 记录指向服务器（235）的公网 IP。服务器在中国大陆时需要已备案（`cubixai.com` 已备案的话，子域名可直接用）。
- 服务器：带 systemd 的 Linux（Ubuntu、Debian、CentOS、OpenCloudOS 等），1 核 2G 以上，已装 Nginx（或宝塔面板）。腾讯云轻量服务器的防火墙放行 80、443 端口。
- 一个发信邮箱（企业邮箱的 SMTP 账号和授权码），用来发登录验证码。

### 一键初始化（推荐）

在服务器上（可用腾讯云控制台「登录」打开的网页终端）运行：

```bash
curl -fsSL https://raw.githubusercontent.com/chatu-ai/CubixAI/main/server/deploy/bootstrap.sh -o bootstrap.sh && sudo bash bootstrap.sh
```

它会完成下面第 2、3 步：安装运行环境、在服务器上生成部署密钥、询问管理员邮箱和发信邮箱、配置 Nginx 并申请 HTTPS 证书，最后打印要填到 GitHub 的 Secrets（第 4 步）。可以重复运行。

### 2. 初始化服务器（手动方式）

在自己电脑上生成部署专用的 SSH 密钥（不要设密码）：

```bash
ssh-keygen -t ed25519 -N "" -C github-deploy -f cubixai-deploy
```

把仓库里的 `server/deploy/` 目录传到服务器（如 `scp -r server/deploy root@<服务器IP>:/root/cms-deploy`），然后在服务器上运行，参数是公钥 `cubixai-deploy.pub` 的内容：

```bash
sudo bash /root/cms-deploy/setup.sh "$(cat cubixai-deploy.pub)"
```

它会安装 Node.js 22（如未安装，从国内镜像下载并校验）、建用户 `cubixai`、安装服务 `cubixai-cms`，并生成配置文件 `/etc/cubixai-cms.env`。编辑这个文件，至少填好：

| 变量 | 说明 |
|---|---|
| `SITE_URL` | `https://res.cubixai.com` |
| `CMS_BOOTSTRAP_ADMINS` | 第一位管理员的邮箱，首次启动时加入后台人员 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | 发信邮箱。没配时验证码发不出去 |
| `NOTIFY_EMAILS` | 收「新访客登记」「新下载申请」通知的后台人员邮箱（可不填） |
| `GITHUB_TOKEN` | 后台「发布网站」用：GitHub 细粒度令牌，仓库只选 `chatu-ai/CubixAI`，权限只给 **Actions: Read and write** |

### 3. Nginx 和 HTTPS

按 `deploy/nginx.conf.example` 配置站点（已按 `res.cubixai.com` 写好），申请证书（`certbot --nginx -d res.cubixai.com`，或在宝塔/腾讯云控制台申请）。用宝塔面板的话：新建站点 → 反向代理到 `http://127.0.0.1:8787`，并把示例里的 `client_max_body_size 110m` 和 `/upload/` 那段加进配置。

### 4. GitHub 仓库配置

**Settings → Secrets and variables → Actions**：

| 类型 | 名称 | 值 |
|---|---|---|
| Secret | `CMS_SSH_HOST` | 服务器 IP 或域名 |
| Secret | `CMS_SSH_KEY` | 私钥 `cubixai-deploy` 的完整内容 |
| Secret | `CMS_SSH_KNOWN_HOSTS` | 在自己电脑上运行 `ssh-keyscan <服务器IP>` 的输出（核对指纹与服务器一致） |
| Secret | `CMS_SSH_PORT` | SSH 端口，是 22 可不配 |
| Variable | `CMS_SITE_URL` | `https://res.cubixai.com`。官网构建时从这里拉取文章和案例，导航里的「资料中心」也指向这里；不配则官网用内置内容、不显示该入口 |

配好后在 **Actions → Deploy Resource Center → Run workflow** 运行一次（以后每次推送到 main 自动部署）。打开 `https://res.cubixai.com/mgr/`，用管理员邮箱登录。首次启动会自动把网站内置的 10 个案例导入后台。

部署时新版本放在 `/opt/cubixai-cms/releases/` 下，切换后检查服务是否正常，起不来会自动切回上一个版本，保留最近 5 个版本。

## 备份

- 数据库每天自动备份到 `/var/lib/cubixai-cms/backups/`，保留 14 天；需要时可立即备份一次：`sudo -u cubixai CMS_DATA_DIR=/var/lib/cubixai-cms node /opt/cubixai-cms/current/index.js backup`。
- **请另外给服务器做定期快照**（腾讯云轻量服务器控制台 → 快照，可设定期自动快照），或把 `/var/lib/cubixai-cms/` 定期同步到别处。备份只在同一台服务器上，服务器坏了就一起没了。

## 日常运维

```bash
sudo systemctl status cubixai-cms          # 运行状态
sudo journalctl -u cubixai-cms -f          # 查看日志
sudo systemctl restart cubixai-cms         # 改了 /etc/cubixai-cms.env 后重启
```

## 本地开发

```bash
cd server && npm install && SITE_URL=http://localhost:5174 CMS_ALLOWED_ORIGINS=http://localhost:5174 CMS_BOOTSTRAP_ADMINS=you@example.com npm start
```

另开一个终端在项目根目录运行 `npm run dev:cms`，打开 `http://localhost:5174/`（资料中心）或 `http://localhost:5174/mgr/`（后台）。本地没配 SMTP 时，验证码打印在服务的日志里。数据在 `server/data/`（不提交）。

## 代码位置

| 位置 | 内容 |
|---|---|
| `server/index.js` | 服务入口：启动、首次初始化、每日维护（清理水印副本、过期登录，备份数据库） |
| `server/src/admin/` | 后台业务：`lib.js` 文章、案例、人员与权限，`materials.js` 资料、访客、下载审核 |
| `server/src/portal/` | 资料中心业务：`lib.js` 目录权限、登记、查看、下载申请，`watermark.js` PDF 水印 |
| `server/src/auth.js` | 邮箱验证码登录和会话 |
| `server/src/http.js` | 网址和接口 |
| `server/src/store.js`、`files.js` | SQLite 数据库、本地文件与签名链接 |
| `server/test/` | 单元测试和整体测试（启动真实服务走完整流程） |
| `server/deploy/` | 服务器初始化脚本、systemd 服务、Nginx 示例、部署切换脚本 |
| `cms-site/`、`vite.cms.config.ts` | 资料中心与后台网站的入口和构建配置 |
| `src/portal/`、`src/mgr/`、`src/cms/client.ts` | 资料中心网页、后台网页、调用接口 |
| `scripts/fetch-cms-content.mjs` | 官网构建前拉取已发布内容到 `src/data/generated/cms.json`（不提交） |
| `scripts/export-seed-cases.mjs` | 部署时导出内置案例，服务首次启动时导入 |
| `.github/workflows/deploy-cms.yml` | 部署到服务器 |
