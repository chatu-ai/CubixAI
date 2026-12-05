/**
 * 初始化后台数据（开通 CloudBase 后运行一次；重复运行不会产生重复数据）：
 *   1. 建好后台和资料中心用的数据库集合
 *   2. 把网站内置的客户案例（src/data/cases.ts）导入后台，已存在同编号的案例跳过
 *   3. 把 CMS_BOOTSTRAP_ADMINS 里的邮箱设为后台管理员，已存在的跳过
 *
 * 用法：
 *   CLOUDBASE_ENV_ID=xxx TCB_SECRET_ID=xxx TCB_SECRET_KEY=xxx CMS_BOOTSTRAP_ADMINS=a@x.com,b@x.com npm run cms:seed
 *   npm run cms:seed -- --dry-run      只打印将导入的案例，不连接 CloudBase
 */
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const dryRun = process.argv.includes('--dry-run')

const { module } = await runnerImport(`${root}src/data/cases.ts`, {
  root,
  configFile: false,
  logLevel: 'error',
  resolve: { alias: { '@': `${root}src` } },
})

// 内置案例的图片在构建工具里是 /src/assets/hzqy/zyxt.webp 这样的地址，导入后台时存成 hzqy/zyxt.webp
const toImageKey = (url) => (url ? String(url).replace(/^.*\/src\/assets\//, '') : '')

const records = module.builtinCases.map((c, i) => ({
  caseId: c.id,
  title: c.title,
  client: c.client,
  subtitle: c.subtitle || '',
  location: c.location || '',
  tag: c.tag,
  category: c.category,
  icon: c.icon,
  image: toImageKey(c.image),
  background: c.background || '',
  pain: c.pain || [],
  solution: c.solution || [],
  solved: c.solved || [],
  effect: c.effect || '',
  result: c.result || '',
  metrics: c.metrics || [],
  status: 'published',
  order: (i + 1) * 10,
}))

if (dryRun) {
  console.log(JSON.stringify(records, null, 2))
  console.log(`[seed] 共 ${records.length} 个案例（--dry-run，未写入）`)
  process.exit(0)
}

const env = process.env.CLOUDBASE_ENV_ID
const secretId = process.env.TCB_SECRET_ID || process.env.TENCENT_SECRET_ID
const secretKey = process.env.TCB_SECRET_KEY || process.env.TENCENT_SECRET_KEY
if (!env || !secretId || !secretKey) {
  console.error('[seed] 需要环境变量 CLOUDBASE_ENV_ID、TCB_SECRET_ID、TCB_SECRET_KEY')
  process.exit(1)
}

const { default: tcb } = await import('@cloudbase/node-sdk')
const db = tcb.init({ env, secretId, secretKey }).database()

for (const name of [
  'cms_articles', 'cms_cases', 'cms_admins', 'cms_audit',
  'cms_folders', 'cms_materials', 'cms_uploads', 'cms_visitors', 'cms_downloads', 'cms_access_log', 'cms_derived',
]) {
  try {
    await db.createCollection(name)
    console.log(`[seed] 已创建集合 ${name}`)
  } catch {
    // 已存在
  }
}

const now = new Date().toISOString()
let added = 0
for (const r of records) {
  const { data } = await db.collection('cms_cases').where({ caseId: r.caseId }).limit(1).get()
  if (data.length) continue
  await db.collection('cms_cases').add({ ...r, createdAt: now, updatedAt: now, updatedBy: 'seed' })
  added++
}
console.log(`[seed] 导入案例 ${added} 个（跳过已存在的 ${records.length - added} 个）`)

const admins = String(process.env.CMS_BOOTSTRAP_ADMINS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean)
for (const email of admins) {
  const { data } = await db.collection('cms_admins').where({ email }).limit(1).get()
  if (data.length) {
    console.log(`[seed] ${email} 已在后台人员中，跳过`)
    continue
  }
  await db.collection('cms_admins').add({ email, role: 'admin', name: '', uid: '', createdAt: now })
  console.log(`[seed] 已添加管理员 ${email}`)
}
if (!admins.length) console.log('[seed] 未设置 CMS_BOOTSTRAP_ADMINS，没有添加管理员')
