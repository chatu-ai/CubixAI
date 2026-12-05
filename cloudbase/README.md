# 网站后台与资料中心（CloudBase）

- **后台** `https://www.cubixai.com/mgr/`：内部人员用邮箱验证码登录，管理「AI 洞察」文章、客户案例、资料中心，审核访客和下载申请。
- **资料中心** `https://www.cubixai.com/resources`：访客按目录权限查看方案资料（PPT 导出的 PDF），在线预览和下载的文件都带查看人水印。

## 工作方式

```
后台网页 /mgr ──邮箱验证码登录──▶ CloudBase 身份认证
      │
      └─调用云函数 cms-admin ──检查角色──▶ 数据库 cms_*（网页端不能直接读写）
                                     └──▶ 云存储 cms/images/（后台上传的图片）
「发布网站」──云函数调 GitHub──▶ GitHub Actions：拉取已发布内容 → 构建 → 上传 COS

资料中心 /resources ──匿名或邮箱验证码登录──▶ 云函数 cms-portal ──按目录权限──▶ 带水印的 PDF 副本（临时链接）
```

- 官网仍是静态网页。文章和案例在**构建时**拉取（`scripts/fetch-cms-content.mjs`），访客打开官网不会连 CloudBase，搜索引擎照常收录，每篇文章都有独立地址 `/ai-insight/<网址标识>`。
- 在后台保存只是改了 CloudBase 里的数据，**点「发布网站」后才会出现在官网上**（约 3～5 分钟）。
- 后台只维护中文。已有案例的英日韩译文仍在 `src/content/cases.ts`，按案例编号对应；后台新增的案例在外语版本中显示中文，后台改了中文，外语译文需要开发同步更新。
- 后台一个案例都没有时，官网用 `src/data/cases.ts` 里的内置案例；运行一次导入脚本后改为以后台为准。

## 资料中心

### 目录权限

| 可见范围 | 谁能看 |
|---|---|
| 公开 | 任何人，不用登录 |
| 登录可看 | 用邮箱验证码登录并登记了**公司名称、姓名、联系电话**的访客 |
| 审核后可看 | 登记后经后台审核通过的访客。审核时可开放全部审核目录或只开放部分目录，可设有效期，到期自动失效 |

未登录的访客只看到公开目录；登记后看到「登录可看」的目录，「审核后可看」的目录显示为带锁，审核通过后打开。审核「不通过」的访客仍能看「登录可看」的目录；「停用」的只能看公开目录。

### 预览与下载

- 后台上传 **PDF**（PPT 在 PowerPoint / WPS 里「另存为 PDF」），最大 100MB。浏览器里直接、安全地预览 PPT 需要额外的格式转换服务，PDF 则可以逐页加水印。
- **在线查看**：云函数为每位访客生成一份带水印的副本（邮箱、打码手机号、日期，斜向铺满每页，页脚注明授权给谁），链接 10 分钟有效；网页上逐页显示，再叠一层公司名称和姓名的水印，不提供保存按钮。
- **下载**：资料设为「允许申请下载」后，访客可以申请（填写用途）→ 后台在「下载申请」里批准并设有效期 → 访客在「我的下载申请」里下载。下载的文件水印里还带申请编号，能追溯到具体哪次下载。
- 每次查看、下载都有记录，可在资料详情和访客详情里看到。
- 原文件不对外：文件名是随机串，路径只存在网页端读不到的数据库里，访客只能拿到水印副本的临时链接。水印副本每天凌晨自动清理 2 天前的。
- 水印能追溯外传来源，但拦不住截图或拍照；真正机密的资料建议只放「审核后可看」的目录，并且只开放在线查看。

### 邮件通知（可选）

在两个云函数的环境变量里配置 SMTP 后会发邮件：新访客登记、新下载申请通知后台人员；审核通过、下载批准通知访客。

| 变量 | 说明 |
|---|---|
| `SMTP_HOST` / `SMTP_PORT` | 发信服务器，端口默认 465（SSL） |
| `SMTP_USER` / `SMTP_PASS` | 发信账号和授权码 |
| `SMTP_FROM` | 发件人，默认同 `SMTP_USER`，可写成 `软积木 <noreply@cubixai.com>` |
| `NOTIFY_EMAILS` | 收通知的后台人员邮箱，逗号分隔（只需配在 `cms-portal`） |

### 个人信息

资料中心会收集访客的邮箱、公司名称、姓名、电话，登记时要求勾选同意隐私政策。上线前请确认 `/privacy` 的隐私政策写明了这些信息的收集目的、保存期限和联系方式（隐私政策正文在 `src/data/privacyPolicy.ts`，属于法务内容，这次没有改动）。

## 后台角色

| 角色 | 能做什么 |
|---|---|
| 只读 | 查看所有文章、案例、资料、访客和申请（含草稿、隐藏的内容），不能修改 |
| 可修改 | 新建、修改、删除文章、案例和资料，上传文件，审核访客和下载申请，发布网站 |
| 管理员 | 在「可修改」基础上，管理后台人员（加人、改权限、移除），查看操作记录 |

谁能登录后台由「后台人员」名单决定：任何邮箱都能收到验证码，但不在名单里的邮箱登录后看不到任何内容。至少要保留一位管理员，管理员不能降低或删除自己。

## 开通步骤（一次性）

### 1. CloudBase 环境

1. 在腾讯云开通 CloudBase（云开发）环境，记下**环境 ID**和**地域**（如 `ap-shanghai`）。
2. **身份认证 → 登录方式**：开启「邮箱验证码登录」并配置发信邮箱（SMTP，建议用企业邮箱，发件人写「软积木」）；同时开启「匿名登录」（资料中心浏览公开目录用）。
3. **身份认证 → 安全来源 / Web 安全域名**：加入 `www.cubixai.com`（本地调试时再加 `localhost:5173`）。
4. **API Key 管理**：生成一个 Publishable Key（网页端使用，可公开）。
5. **数据库**：权限设置见 `database-rules.json`（四个 `cms_*` 集合都设为网页端不可读写）。集合可由第 3 步的导入脚本自动建好。
6. **云存储**：权限设置见 `storage-rules.json`；在「跨域设置 / CORS」里允许 `https://www.cubixai.com` 使用 `PUT` 方法（后台上传资料 PDF 时浏览器直传）。

### 2. 部署云函数

有两个云函数：`cms-admin`（后台）和 `cms-portal`（资料中心，内存 1024MB、超时 60 秒、每天 03:30 清理水印副本）。配置都在 `cloudbaserc.json`。用 CloudBase CLI（`npm i -g @cloudbase/cli`，`tcb login`）：

```bash
cd cloudbase
CLOUDBASE_ENV_ID=<环境ID> tcb fn deploy cms-admin
CLOUDBASE_ENV_ID=<环境ID> tcb fn deploy cms-portal
```

也可以在控制台新建 Node.js 18 云函数，分别上传 `functions/cms-admin`、`functions/cms-portal` 目录并在线安装依赖（`cms-portal` 需另建每天运行的定时触发器）。

部署后在 **云函数 → cms-admin → 函数配置 → 环境变量** 里加上：

| 变量 | 说明 |
|---|---|
| `GITHUB_TOKEN` | GitHub 细粒度令牌：仓库只选 `chatu-ai/CubixAI`，权限只给 **Actions: Read and write**。用于「发布网站」和查看构建状态 |
| `GITHUB_REF` | 构建的分支，默认 `main` |

### 3. 导入现有案例、设置第一位管理员

在本地（需要有该环境读写权限的腾讯云密钥）：

```bash
CLOUDBASE_ENV_ID=<环境ID> TCB_SECRET_ID=<SecretId> TCB_SECRET_KEY=<SecretKey> CMS_BOOTSTRAP_ADMINS=you@company.com npm run cms:seed
```

会建好数据库集合（后台和资料中心共 11 个），把网站内置的 10 个案例导入后台，并把 `CMS_BOOTSTRAP_ADMINS` 里的邮箱（可用逗号分隔多个）设为管理员。重复运行不会产生重复数据。先运行 `npm run cms:seed -- --dry-run` 可以只看要导入的内容。

### 4. GitHub 仓库配置

**Settings → Secrets and variables → Actions**：

| 类型 | 名称 | 值 |
|---|---|---|
| Secret | `CLOUDBASE_ENV_ID` | CloudBase 环境 ID |
| Secret | `TCB_SECRET_ID` / `TCB_SECRET_KEY` | 可读该环境数据库的腾讯云密钥（不配则沿用部署 COS 的 `TENCENT_SECRET_ID` / `TENCENT_SECRET_KEY`，该密钥需有 CloudBase 权限） |
| Variable | `CLOUDBASE_REGION` | 地域，如 `ap-shanghai` |
| Variable | `CLOUDBASE_ACCESS_KEY` | 第 1 步的 Publishable Key |

配好后推送一次代码或在 Actions 里手动运行一次，打开 `/mgr/` 用管理员邮箱登录即可。资料中心在后台建好目录、上传资料后立即生效，不需要「发布网站」。

## 本地开发

在项目根目录建 `.env.local`（不会提交）：

```
VITE_CLOUDBASE_ENV=<环境ID>
VITE_CLOUDBASE_REGION=ap-shanghai
VITE_CLOUDBASE_ACCESS_KEY=<Publishable Key>
```

`npm run dev` 后打开 `http://localhost:5173/mgr/`。想在本地看到后台发布的内容，构建前设置 `CLOUDBASE_ENV_ID`、`TCB_SECRET_ID`、`TCB_SECRET_KEY` 运行 `node scripts/fetch-cms-content.mjs`。

## 代码位置

| 位置 | 内容 |
|---|---|
| `mgr/index.html`、`src/mgr/` | 后台网页 |
| `src/cloudbase/client.ts` | 网页端登录和调用云函数（后台、资料中心共用，按需加载） |
| `cloudbase/functions/cms-admin/` | 后台云函数：`lib.js` 文章、案例、人员与权限，`materials.js` 资料、访客、下载审核（都有单元测试），`index.js` 连接 CloudBase 和 GitHub |
| `cloudbase/functions/cms-portal/` | 资料中心云函数：`lib.js` 目录权限、登记、查看、下载申请（有单元测试），`watermark.js` PDF 水印 |
| `cloudbase/functions/*/notify.js`、`cloudbase.js` | 邮件通知、数据库与身份（两个云函数各带一份同样的文件，分别打包） |
| `src/views/ResourcesView.vue`、`ResourceViewerView.vue` | 官网资料中心、在线查看（pdf.js） |
| `scripts/fetch-cms-content.mjs` | 构建前拉取已发布内容到 `src/data/generated/cms.json`（不提交） |
| `scripts/seed-cms.mjs` | 初始化：建集合、导入内置案例、设置管理员 |
| `src/data/cms.ts` | 官网读取后台内容 |
| `src/views/ArticleView.vue` | 文章详情页（Markdown 正文经 DOMPurify 清理后显示） |
