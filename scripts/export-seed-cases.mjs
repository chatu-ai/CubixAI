/**
 * 把网站内置的客户案例（src/data/cases.ts）导出为 server/seed/cases.json，随服务一起部署。
 * 服务首次启动时，如果后台还没有任何案例，就导入这些案例（见 server/src/app.js 的 bootstrap）。
 * 部署流程里自动运行；本地可运行 npm run cms:export-seed 查看。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))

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

await mkdir(`${root}server/seed`, { recursive: true })
await writeFile(`${root}server/seed/cases.json`, `${JSON.stringify(records, null, 2)}\n`)
console.log(`[seed] 已导出 ${records.length} 个内置案例 → server/seed/cases.json`)
