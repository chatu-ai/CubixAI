/**
 * 构建前从 CloudBase 拉取后台发布的内容（npm run build 的第一步）。
 *
 * 写入 src/data/generated/cms.json（不提交到仓库），网站构建时读取：
 *   articles  已发布的「AI 洞察」文章
 *   cases     状态为「展示」的客户案例；后台还没有案例时为 null，网站沿用 src/data/cases.ts 里的内置案例
 *
 * 需要的环境变量（GitHub Actions 里配置为 Secrets）：
 *   CLOUDBASE_ENV_ID                         CloudBase 环境 ID
 *   TCB_SECRET_ID / TCB_SECRET_KEY           有该环境读权限的腾讯云密钥；没配时用 TENCENT_SECRET_ID / TENCENT_SECRET_KEY
 * 没配 CLOUDBASE_ENV_ID 时跳过（本地开发、后台还没开通时），网站用内置内容；配了但拉取失败则构建失败，避免把内容丢掉的网站发布出去。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = `${root}src/data/generated`
const outFile = `${outDir}/cms.json`

const env = process.env.CLOUDBASE_ENV_ID
if (!env) {
  console.log('[cms] 未配置 CLOUDBASE_ENV_ID，跳过拉取后台内容，使用网站内置内容')
  process.exit(0)
}
const secretId = process.env.TCB_SECRET_ID || process.env.TENCENT_SECRET_ID
const secretKey = process.env.TCB_SECRET_KEY || process.env.TENCENT_SECRET_KEY
if (!secretId || !secretKey) {
  console.error('[cms] 配置了 CLOUDBASE_ENV_ID，但缺少 TCB_SECRET_ID / TCB_SECRET_KEY')
  process.exit(1)
}

const { default: tcb } = await import('@cloudbase/node-sdk')
const db = tcb.init({ env, secretId, secretKey }).database()

async function listWhere(coll, where) {
  const all = []
  for (let skip = 0; ; skip += 1000) {
    const { data, code, message } = await db.collection(coll).where(where).skip(skip).limit(1000).get()
    if (code) throw new Error(`${coll}: ${code} ${message}`)
    all.push(...data)
    if (data.length < 1000) return all
  }
}

const ARTICLE_FIELDS = ['slug', 'title', 'summary', 'cover', 'category', 'body', 'publishedAt', 'author']
const CASE_FIELDS = [
  'caseId', 'title', 'client', 'subtitle', 'location', 'tag', 'category', 'icon', 'image',
  'background', 'pain', 'solution', 'solved', 'effect', 'result', 'metrics',
]
const pick = (doc, fields) => Object.fromEntries(fields.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]))

try {
  const articles = (await listWhere('cms_articles', { status: 'published' }))
    .map((a) => pick(a, ARTICLE_FIELDS))
    .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))

  // 后台一个案例都没有（还没导入）时才用内置案例；全部设为隐藏则网站不显示案例
  const allCases = await listWhere('cms_cases', {})
  const cases = allCases.length
    ? allCases
        .filter((c) => c.status === 'published')
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((c) => pick(c, CASE_FIELDS))
    : null

  await mkdir(outDir, { recursive: true })
  await writeFile(outFile, `${JSON.stringify({ generatedAt: new Date().toISOString(), articles, cases }, null, 2)}\n`)
  console.log(`[cms] 已拉取 ${articles.length} 篇文章、${cases ? `${cases.length} 个案例` : '0 个案例（使用内置案例）'} → src/data/generated/cms.json`)
} catch (e) {
  console.error('[cms] 拉取后台内容失败：', e)
  process.exit(1)
}
