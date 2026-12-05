'use strict'

const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { createHandler, extractEmail, validateArticle, validateCase, COLLECTIONS } = require('./lib')

function memoryStore(seed = {}) {
  const data = {}
  let n = 0
  for (const [coll, rows] of Object.entries(seed)) data[coll] = rows.map((r) => ({ ...r }))
  const rows = (coll) => (data[coll] ||= [])
  const matches = (doc, where) => Object.entries(where).every(([k, v]) => doc[k] === v)
  return {
    data,
    async list(coll) {
      return rows(coll).map((r) => ({ ...r }))
    },
    async get(coll, id) {
      const r = rows(coll).find((d) => d._id === id)
      return r ? { ...r } : null
    },
    async find(coll, where) {
      const r = rows(coll).find((d) => matches(d, where))
      return r ? { ...r } : null
    },
    async add(coll, doc) {
      const _id = `id${++n}`
      rows(coll).push({ ...doc, _id })
      return _id
    },
    async update(coll, id, patch) {
      const r = rows(coll).find((d) => d._id === id)
      Object.assign(r, patch)
    },
    async remove(coll, id) {
      data[coll] = rows(coll).filter((d) => d._id !== id)
    },
  }
}

const ADMINS = [
  { _id: 'a1', email: 'boss@example.com', role: 'admin', uid: '' },
  { _id: 'a2', email: 'writer@example.com', role: 'editor', uid: '' },
  { _id: 'a3', email: 'reader@example.com', role: 'viewer', uid: '' },
]

const goodArticle = {
  slug: 'rag-tuning',
  title: 'RAG 调优',
  summary: '摘要',
  category: 'industry',
  body: '# 正文',
  status: 'published',
}

const goodCase = {
  caseId: 'c12',
  title: '新案例',
  client: '某公司',
  tag: '制造',
  category: 'enterprise',
  icon: 'lucide:factory',
  pain: ['痛点一', '  '],
  solution: ['方案一'],
  metrics: [{ label: '效率', value: '提升 30%' }],
}

let store
let caller
let dispatched
function handler() {
  return createHandler({
    store,
    getCaller: async () => caller,
    uploadImage: async ({ path }) => `https://cdn.example.com/${path}`,
    dispatchBuild: async () => {
      dispatched++
    },
    listBuilds: async () => [],
    now: () => new Date('2026-12-05T08:00:00Z'),
    random: () => 'r',
  })
}
const as = (email, uid = `uid-${email}`) => {
  caller = { uid, email, isAnonymous: false }
}

beforeEach(() => {
  store = memoryStore({ [COLLECTIONS.admins]: ADMINS })
  caller = null
  dispatched = 0
})

describe('identity and roles', () => {
  it('rejects anonymous or signed-out callers', async () => {
    const h = handler()
    assert.equal((await h({ action: 'me' })).code, 'UNAUTHENTICATED')
    caller = { uid: 'x', email: '', isAnonymous: true }
    assert.equal((await h({ action: 'me' })).code, 'UNAUTHENTICATED')
  })

  it('lets any signed-in user ask who they are, but not read content without a role', async () => {
    as('stranger@example.com')
    const h = handler()
    const me = await h({ action: 'me' })
    assert.deepEqual(me, { ok: true, data: { email: 'stranger@example.com', role: null, roleLabel: null, name: '' } })
    assert.equal((await h({ action: 'listArticles' })).code, 'FORBIDDEN')
  })

  it('matches admins by email case-insensitively and remembers their uid', async () => {
    as('Writer@Example.com', 'u-writer')
    const res = await handler()({ action: 'me' })
    assert.equal(res.data.role, 'editor')
    assert.equal(store.data[COLLECTIONS.admins].find((a) => a._id === 'a2').uid, 'u-writer')
  })

  it('falls back to the remembered uid when the email is unavailable', async () => {
    store.data[COLLECTIONS.admins][1].uid = 'u-writer'
    caller = { uid: 'u-writer', email: '', isAnonymous: false }
    assert.equal((await handler()({ action: 'me' })).data.role, 'editor')
  })

  it('viewer can read but not write', async () => {
    as('reader@example.com')
    const h = handler()
    assert.equal((await h({ action: 'listArticles' })).ok, true)
    assert.equal((await h({ action: 'listCases' })).ok, true)
    const res = await h({ action: 'saveArticle', article: goodArticle })
    assert.equal(res.code, 'FORBIDDEN')
    assert.match(res.message, /可修改/)
    assert.equal((await h({ action: 'publish' })).code, 'FORBIDDEN')
    assert.equal((await h({ action: 'uploadImage', contentType: 'image/png', base64: 'aGk=' })).code, 'FORBIDDEN')
  })

  it('editor can write content but not manage people', async () => {
    as('writer@example.com')
    const h = handler()
    assert.equal((await h({ action: 'saveArticle', article: goodArticle })).ok, true)
    assert.equal((await h({ action: 'listAdmins' })).code, 'FORBIDDEN')
    assert.equal((await h({ action: 'saveAdmin', admin: { email: 'x@y.com', role: 'admin' } })).code, 'FORBIDDEN')
  })

  it('rejects unknown actions', async () => {
    as('boss@example.com')
    assert.equal((await handler()({ action: 'dropDatabase' })).code, 'INVALID')
  })
})

describe('articles', () => {
  it('creates, updates and deletes an article, stamping the editor', async () => {
    as('writer@example.com')
    const h = handler()
    const { data } = await h({ action: 'saveArticle', article: { ...goodArticle, slug: ' RAG-Tuning ' } })
    const saved = store.data[COLLECTIONS.articles][0]
    assert.equal(saved.slug, 'rag-tuning')
    assert.equal(saved.publishedAt, '2026-12-05')
    assert.equal(saved.updatedBy, 'writer@example.com')

    await h({ action: 'saveArticle', id: data.id, article: { ...goodArticle, title: '改过的标题' } })
    assert.equal(store.data[COLLECTIONS.articles][0].title, '改过的标题')
    assert.equal(store.data[COLLECTIONS.articles][0].createdAt, '2026-12-05T08:00:00.000Z')

    const list = await h({ action: 'listArticles' })
    assert.equal(list.data[0].body, undefined, 'list omits the body')

    await h({ action: 'deleteArticle', id: data.id })
    assert.equal(store.data[COLLECTIONS.articles].length, 0)
    assert.deepEqual(
      store.data[COLLECTIONS.audit].map((a) => a.action),
      ['saveArticle', 'saveArticle', 'deleteArticle'],
    )
  })

  it('refuses a duplicate slug', async () => {
    as('writer@example.com')
    const h = handler()
    await h({ action: 'saveArticle', article: goodArticle })
    const res = await h({ action: 'saveArticle', article: { ...goodArticle, title: '另一篇' } })
    assert.equal(res.code, 'CONFLICT')
  })

  it('validates fields', () => {
    assert.deepEqual(validateArticle(goodArticle).errors, [])
    const { errors } = validateArticle({ ...goodArticle, slug: '中文', title: '', body: '', cover: 'http://x', publishedAt: '2026/1/1' })
    assert.equal(errors.length, 5)
    assert.deepEqual(validateArticle({ ...goodArticle, status: 'draft', body: '' }).errors, [])
  })
})

describe('cases', () => {
  it('saves a case with cleaned lists', async () => {
    as('writer@example.com')
    const res = await handler()({ action: 'saveCase', item: goodCase })
    assert.equal(res.ok, true, res.message)
    const saved = store.data[COLLECTIONS.cases][0]
    assert.deepEqual(saved.pain, ['痛点一'])
    assert.equal(saved.status, 'published')
  })

  it('validates fields', () => {
    assert.deepEqual(validateCase(goodCase).errors, [])
    assert.deepEqual(validateCase({ ...goodCase, image: 'hzqy/zyxt.webp' }).errors, [])
    const { errors } = validateCase({ ...goodCase, caseId: 'C 1', icon: 'factory', metrics: [{ label: 'x', value: '' }], image: 'javascript:alert(1)' })
    assert.equal(errors.length, 4)
  })

  it('refuses a duplicate case id', async () => {
    as('writer@example.com')
    const h = handler()
    await h({ action: 'saveCase', item: goodCase })
    assert.equal((await h({ action: 'saveCase', item: goodCase })).code, 'CONFLICT')
  })
})

describe('uploads and publishing', () => {
  it('uploads images of allowed types and sizes only', async () => {
    as('writer@example.com')
    const h = handler()
    const ok = await h({ action: 'uploadImage', contentType: 'image/png', base64: Buffer.from('png').toString('base64') })
    assert.equal(ok.data.url, 'https://cdn.example.com/cms/images/202612/1796457600000-r.png')
    assert.equal((await h({ action: 'uploadImage', contentType: 'text/html', base64: 'aGk=' })).code, 'INVALID')
    const big = Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')
    assert.equal((await h({ action: 'uploadImage', contentType: 'image/png', base64: big })).code, 'INVALID')
  })

  it('editor can trigger a rebuild', async () => {
    as('writer@example.com')
    assert.equal((await handler()({ action: 'publish' })).ok, true)
    assert.equal(dispatched, 1)
  })
})

describe('managing people', () => {
  it('adds, changes and removes people', async () => {
    as('boss@example.com')
    const h = handler()
    const { data } = await h({ action: 'saveAdmin', admin: { email: ' New@Example.com ', role: 'viewer' } })
    assert.equal(store.data[COLLECTIONS.admins].find((a) => a._id === data.id).email, 'new@example.com')
    assert.equal((await h({ action: 'saveAdmin', admin: { email: 'new@example.com', role: 'editor' } })).code, 'CONFLICT')
    await h({ action: 'saveAdmin', id: data.id, admin: { email: 'new@example.com', role: 'editor' } })
    assert.equal(store.data[COLLECTIONS.admins].find((a) => a._id === data.id).role, 'editor')
    await h({ action: 'deleteAdmin', id: data.id })
    assert.equal(store.data[COLLECTIONS.admins].length, 3)
  })

  it('forgets the remembered login when the email changes', async () => {
    store.data[COLLECTIONS.admins][2].uid = 'u-reader'
    as('boss@example.com')
    await handler()({ action: 'saveAdmin', id: 'a3', admin: { email: 'other@example.com', role: 'viewer' } })
    assert.equal(store.data[COLLECTIONS.admins][2].uid, '')
  })

  it('keeps at least one admin and stops self-demotion or self-removal', async () => {
    as('boss@example.com')
    const h = handler()
    assert.equal((await h({ action: 'saveAdmin', id: 'a1', admin: { email: 'boss@example.com', role: 'editor' } })).code, 'FORBIDDEN')
    assert.equal((await h({ action: 'deleteAdmin', id: 'a1' })).code, 'FORBIDDEN')
  })
})

describe('extractEmail', () => {
  it('reads the email from user info variants', () => {
    assert.equal(extractEmail({ email: ' A@B.com ' }), 'a@b.com')
    assert.equal(extractEmail({ userInfo: { email: 'c@d.com' } }), 'c@d.com')
    assert.equal(extractEmail({ email: 'not-an-email' }), '')
    assert.equal(extractEmail(null), '')
  })
})
