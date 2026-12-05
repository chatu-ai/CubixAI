// @vitest-environment jsdom
// DOMPurify 在 happy-dom 里不能正确清理，这里用 jsdom（与真实浏览器一致）
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('renderMarkdown', () => {
  it('renders common Markdown', () => {
    const html = renderMarkdown('## 小标题\n\n**加粗** 和 [链接](https://example.com)\n\n- 一\n- 二')
    expect(html).toContain('<h2>小标题</h2>')
    expect(html).toContain('<strong>加粗</strong>')
    expect(html).toContain('<li>一</li>')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it('strips scripts and event handlers', () => {
    const html = renderMarkdown('<script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">x</a>')
    expect(html).not.toMatch(/<script|onerror|javascript:/i)
  })
})
