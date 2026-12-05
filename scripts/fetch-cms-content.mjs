/**
 * 构建前从资料中心服务（server/，自建服务器）拉取后台发布的内容（npm run build 的第一步）。
 *
 * 写入 src/data/generated/cms.json（不提交到仓库），网站构建时读取：
 *   articles  已发布的「AI 洞察」文章
 *   cases     状态为「展示」的客户案例；后台还没有案例时为 null，网站沿用 src/data/cases.ts 里的内置案例
 *
 * 环境变量（GitHub Actions 里配置为 Variable）：
 *   CMS_API_URL   服务地址，如 https://res.cubixai.com；会请求 <CMS_API_URL>/api/public/content
 * 没配 CMS_API_URL 时跳过（本地开发、服务还没上线时），网站用内置内容；配了但拉取失败则构建失败，避免把内容丢掉的网站发布出去。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = `${root}src/data/generated`
const outFile = `${outDir}/cms.json`

const base = String(process.env.CMS_API_URL || '').replace(/\/+$/, '')
if (!base) {
  console.log('[cms] 未配置 CMS_API_URL，跳过拉取后台内容，使用网站内置内容')
  process.exit(0)
}

async function fetchContent(attempt = 1) {
  try {
    const res = await fetch(`${base}/api/public/content`, { signal: AbortSignal.timeout(30_000) })
    const body = await res.json()
    if (!res.ok || !body.ok) throw new Error(`${res.status} ${body.message || ''}`)
    return body.data
  } catch (e) {
    if (attempt >= 3) throw e
    console.warn(`[cms] 第 ${attempt} 次拉取失败（${e.message}），重试…`)
    await new Promise((r) => setTimeout(r, attempt * 3000))
    return fetchContent(attempt + 1)
  }
}

try {
  const { articles, cases } = await fetchContent()
  if (!Array.isArray(articles) || !(cases === null || Array.isArray(cases))) throw new Error('返回的内容格式不正确')
  await mkdir(outDir, { recursive: true })
  await writeFile(outFile, `${JSON.stringify({ generatedAt: new Date().toISOString(), articles, cases }, null, 2)}\n`)
  console.log(`[cms] 已拉取 ${articles.length} 篇文章、${cases ? `${cases.length} 个案例` : '0 个案例（使用内置案例）'} → src/data/generated/cms.json`)
} catch (e) {
  console.error(`[cms] 从 ${base} 拉取后台内容失败：`, e)
  process.exit(1)
}
