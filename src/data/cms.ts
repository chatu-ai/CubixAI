/**
 * 后台（/mgr）发布的内容。构建前由 scripts/fetch-cms-content.mjs 从 CloudBase 拉取到 src/data/generated/cms.json。
 * 文件不存在（本地开发、后台未开通）时，没有文章，案例沿用 src/data/cases.ts 里的内置数据。
 */

export type ArticleCategory = 'industry' | 'product' | 'company'

export interface CmsArticle {
  slug: string
  title: string
  summary?: string
  cover?: string
  category: ArticleCategory
  /** Markdown 正文 */
  body: string
  /** YYYY-MM-DD */
  publishedAt: string
  author?: string
}

export interface CmsCase {
  caseId: string
  title: string
  client: string
  subtitle?: string
  location?: string
  tag: string
  category: string
  icon: string
  /** 上传后的 https 地址，或网站内置图片路径（如 hzqy/zyxt.webp） */
  image?: string
  background?: string
  pain?: string[]
  solution?: string[]
  solved?: string[]
  effect?: string
  result?: string
  metrics?: { label: string; value: string }[]
}

export interface CmsContent {
  generatedAt: string
  articles: CmsArticle[]
  /** null：后台还没有案例，用内置案例 */
  cases: CmsCase[] | null
}

const files = import.meta.glob<CmsContent>('./generated/cms.json', { eager: true, import: 'default' })
const content: CmsContent | undefined = Object.values(files)[0]

export const cmsArticles: CmsArticle[] = content?.articles ?? []
export const cmsCases: CmsCase[] | null = content?.cases ?? null

export const ARTICLE_CATEGORY_LABEL: Record<ArticleCategory, string> = {
  industry: 'AI 行业热点',
  product: 'ChatU 产品资讯',
  company: '公司动态',
}

export function findArticle(slug: string, list: CmsArticle[] = cmsArticles): CmsArticle | undefined {
  return list.find((a) => a.slug === slug)
}
