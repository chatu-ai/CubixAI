# 网站后台（CloudBase）

官网后台地址：`https://www.cubixai.com/mgr/`。内部人员用邮箱验证码登录，管理「AI 洞察」文章和客户案例，点「发布网站」后官网更新。

## 工作方式

```
后台网页 /mgr ──邮箱验证码登录──▶ CloudBase 身份认证
      │
      └─调用云函数 cms-admin ──检查角色──▶ 数据库 cms_*（网页端不能直接读写）
                                     └──▶ 云存储 cms/images/（后台上传的图片）
「发布网站」──云函数调 GitHub──▶ GitHub Actions：拉取已发布内容 → 构建 → 上传 COS
```

- 官网仍是静态网页。文章和案例在**构建时**拉取（`scripts/fetch-cms-content.mjs`），访客打开官网不会连 CloudBase，搜索引擎照常收录，每篇文章都有独立地址 `/ai-insight/<网址标识>`。
- 在后台保存只是改了 CloudBase 里的数据，**点「发布网站」后才会出现在官网上**（约 3～5 分钟）。
- 后台只维护中文。已有案例的英日韩译文仍在 `src/content/cases.ts`，按案例编号对应；后台新增的案例在外语版本中显示中文，后台改了中文，外语译文需要开发同步更新。
- 后台一个案例都没有时，官网用 `src/data/cases.ts` 里的内置案例；运行一次导入脚本后改为以后台为准。

### 角色

| 角色 | 能做什么 |
|---|---|
| 只读 | 查看所有文章和案例（含草稿、隐藏的案例），不能修改 |
| 可修改 | 新建、修改、删除文章和案例，上传图片，发布网站 |
| 管理员 | 在「可修改」基础上，管理后台人员（加人、改权限、移除），查看操作记录 |

谁能登录后台由「后台人员」名单决定：任何邮箱都能收到验证码，但不在名单里的邮箱登录后看不到任何内容。至少要保留一位管理员，管理员不能降低或删除自己。

## 开通步骤（一次性）

### 1. CloudBase 环境

1. 在腾讯云开通 CloudBase（云开发）环境，记下**环境 ID**和**地域**（如 `ap-shanghai`）。
2. **身份认证 → 登录方式**：开启「邮箱验证码登录」，并配置发信邮箱（SMTP，建议用企业邮箱，发件人写「软积木」）。
3. **身份认证 → 安全来源 / Web 安全域名**：加入 `www.cubixai.com`（本地调试时再加 `localhost:5173`）。
4. **API Key 管理**：生成一个 Publishable Key（网页端使用，可公开）。
5. **数据库**：权限设置见 `database-rules.json`（四个 `cms_*` 集合都设为网页端不可读写）。集合可由第 3 步的导入脚本自动建好。
6. **云存储**：权限设置见 `storage-rules.json`。

### 2. 部署云函数

用 CloudBase CLI（`npm i -g @cloudbase/cli`，`tcb login`）：

```bash
cd cloudbase
CLOUDBASE_ENV_ID=<环境ID> tcb fn deploy cms-admin
```

也可以在控制台新建 Node.js 18 云函数 `cms-admin`，上传 `functions/cms-admin` 目录并在线安装依赖。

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

会建好数据库集合，把网站内置的 10 个案例导入后台，并把 `CMS_BOOTSTRAP_ADMINS` 里的邮箱（可用逗号分隔多个）设为管理员。重复运行不会产生重复数据。先运行 `npm run cms:seed -- --dry-run` 可以只看要导入的内容。

### 4. GitHub 仓库配置

**Settings → Secrets and variables → Actions**：

| 类型 | 名称 | 值 |
|---|---|---|
| Secret | `CLOUDBASE_ENV_ID` | CloudBase 环境 ID |
| Secret | `TCB_SECRET_ID` / `TCB_SECRET_KEY` | 可读该环境数据库的腾讯云密钥（不配则沿用部署 COS 的 `TENCENT_SECRET_ID` / `TENCENT_SECRET_KEY`，该密钥需有 CloudBase 权限） |
| Variable | `CLOUDBASE_REGION` | 地域，如 `ap-shanghai` |
| Variable | `CLOUDBASE_ACCESS_KEY` | 第 1 步的 Publishable Key |

配好后推送一次代码或在 Actions 里手动运行一次，打开 `/mgr/` 用管理员邮箱登录即可。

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
| `cloudbase/functions/cms-admin/` | 云函数：`lib.js` 业务逻辑与权限（有单元测试），`index.js` 连接 CloudBase 和 GitHub |
| `scripts/fetch-cms-content.mjs` | 构建前拉取已发布内容到 `src/data/generated/cms.json`（不提交） |
| `scripts/seed-cms.mjs` | 初始化：建集合、导入内置案例、设置管理员 |
| `src/data/cms.ts` | 官网读取后台内容 |
| `src/views/ArticleView.vue` | 文章详情页（Markdown 正文经 DOMPurify 清理后显示） |
