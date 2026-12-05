/**
 * 官网构建时拉取的已发布内容（GET /api/public/content，scripts/fetch-cms-content.mjs 调用）。
 *   articles  已发布的「AI 洞察」文章，按发布时间倒序
 *   cases     状态为「展示」的客户案例；后台一个案例都没有时为 null，官网沿用内置案例
 * 只返回公开字段，本来就会出现在官网上，所以不需要登录。
 */

'use strict'

const ARTICLE_FIELDS = ['slug', 'title', 'summary', 'cover', 'category', 'body', 'publishedAt', 'author']
const CASE_FIELDS = [
  'caseId', 'title', 'client', 'subtitle', 'location', 'tag', 'category', 'icon', 'image',
  'background', 'pain', 'solution', 'solved', 'effect', 'result', 'metrics',
]
const pick = (doc, fields) => Object.fromEntries(fields.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]))

async function publishedContent(store) {
  const articles = (await store.filter('cms_articles', { status: 'published' }))
    .map((a) => pick(a, ARTICLE_FIELDS))
    .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))
  const allCases = await store.list('cms_cases')
  const cases = allCases.length
    ? allCases
        .filter((c) => c.status === 'published')
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((c) => pick(c, CASE_FIELDS))
    : null
  return { articles, cases }
}

module.exports = { publishedContent }
