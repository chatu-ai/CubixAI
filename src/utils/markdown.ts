import { marked } from 'marked'
import DOMPurify from 'dompurify'

/**
 * 把后台写的 Markdown 正文转成网页内容。
 * 经过 DOMPurify 清理，去掉脚本、事件属性等，避免正文里混入的代码在访客浏览器里执行；外链在新窗口打开。
 */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source || '', { async: false, gfm: true, breaks: true }) as string
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
  const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html')
  doc.querySelectorAll('a[href^="http"]').forEach((a) => {
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  })
  doc.querySelectorAll('img').forEach((img) => img.setAttribute('loading', 'lazy'))
  return doc.body.firstElementChild?.innerHTML ?? ''
}
