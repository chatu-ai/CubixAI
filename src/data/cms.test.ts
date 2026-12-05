import { describe, expect, it, vi } from 'vitest'
import { builtinCases, cases, fromCmsCase } from './cases'
import { localizeCases } from '@/content/cases'
import type { CmsCase } from './cms'

describe('cases from the admin', () => {
  it('uses the built-in cases when the admin has published none (no generated file in tests)', () => {
    expect(cases).toBe(builtinCases)
  })

  const base: CmsCase = {
    caseId: 'c12',
    title: '新案例',
    client: '某公司',
    tag: '制造',
    category: 'enterprise',
    icon: 'lucide:factory',
    pain: ['痛点'],
    solution: ['方案'],
    solved: [],
    metrics: [{ label: '效率', value: '提升' }],
    effect: '',
  }

  it('maps an admin case to the site format', () => {
    const c = fromCmsCase({ ...base, image: 'https://cdn.example.com/a.webp' })
    expect(c).toMatchObject({ id: 'c12', title: '新案例', image: 'https://cdn.example.com/a.webp', pain: ['痛点'] })
    // 空字段不出现，页面按「没有」处理
    expect(c.solved).toBeUndefined()
    expect(c.effect).toBeUndefined()
  })

  it('resolves built-in image paths through the asset bundle', () => {
    const c = fromCmsCase({ ...base, image: 'hzqy/zyxt.webp' })
    expect(c.image).toBe(builtinCases.find((b) => b.id === 'c5')!.image)
  })
})

describe('localized cases with admin-added ids', () => {
  it('shows the Chinese text for cases that have no translation', async () => {
    vi.resetModules()
    vi.doMock('./cms', async (orig) => ({
      ...(await orig<typeof import('./cms')>()),
      cmsCases: [
        { caseId: 'c5', title: '改过的标题', client: '中移', tag: '央企', category: 'enterprise', icon: 'lucide:building' },
        { caseId: 'c99', title: '全新案例', client: '新客户', tag: '新', category: 'other', icon: 'lucide:star' },
      ],
    }))
    const { localizeCases: localize } = await import('@/content/cases')
    const en = localize('en')
    expect(en.map((c) => c.id)).toEqual(['c5', 'c99'])
    expect(en[0].client).not.toBe('中移') // 已有译文
    expect(en[1].title).toBe('全新案例') // 没有译文，显示中文
    vi.doUnmock('./cms')
  })

  it('keeps the built-in English list intact', () => {
    expect(localizeCases('en')).toHaveLength(builtinCases.length)
  })
})
