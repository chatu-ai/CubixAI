'use strict'

const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument } = require('pdf-lib')
const { cleanupDerived, createPortalHandler, canViewFolder, maskPhone, validateRegistration, watermarkText, COLLECTIONS } = require('../src/portal/lib')
const { watermarkPdf } = require('../src/portal/watermark')
const { memoryStore } = require('./memory-store')

const NOW = new Date('2026-12-05T08:00:00Z')

let store
let caller
let written
let notices
let watermarks
function handler() {
  return createPortalHandler({
    store,
    getCaller: async () => caller,
    files: {
      read: async (fileID) => Buffer.from(`pdf:${fileID}`),
      write: async (path, buffer) => {
        written.push([path, buffer.toString()])
        return `cloud://env/${path}`
      },
      url: async (fileID, seconds) => `https://tmp.example.com/${fileID}?t=${seconds}`,
    },
    watermark: async (buffer, text) => {
      watermarks.push(text)
      return Buffer.concat([buffer, Buffer.from(` +wm(${text})`)])
    },
    notify: async (kind, payload) => notices.push([kind, payload]),
    now: () => NOW,
    random: () => `r${written.length}`,
  })
}
const anonymous = () => (caller = { uid: 'anon', email: '', isAnonymous: true })
const as = (email) => (caller = { uid: `u-${email}`, email, isAnonymous: false })

const FOLDERS = [
  { _id: 'fPub', name: '公开资料', visibility: 'public', order: 1 },
  { _id: 'fLogin', name: '产品白皮书', visibility: 'login', order: 2 },
  { _id: 'fA', name: '行业方案 A', visibility: 'approved', order: 3 },
  { _id: 'fB', name: '行业方案 B', visibility: 'approved', order: 4 },
]
const MATERIALS = [
  { _id: 'mPub', folderId: 'fPub', title: '公司介绍', status: 'published', fileID: 'cloud://env/pub.pdf' },
  { _id: 'mLogin', folderId: 'fLogin', title: 'ChatU 白皮书', status: 'published', fileID: 'cloud://env/login.pdf' },
  { _id: 'mA', folderId: 'fA', title: '制造业智能体方案', status: 'published', fileID: 'cloud://env/a.pdf', allowDownload: true },
  { _id: 'mB', folderId: 'fB', title: '金融方案', status: 'published', fileID: 'cloud://env/b.pdf' },
  { _id: 'mHidden', folderId: 'fPub', title: '下线资料', status: 'hidden', fileID: 'cloud://env/h.pdf' },
]
const visitor = (patch) => ({ _id: 'v1', email: 'guest@client.com', company: '客户公司', name: '张三', phone: '13800001234', status: 'pending', folderIds: [], expiresAt: '', ...patch })

beforeEach(() => {
  store = memoryStore({ [COLLECTIONS.folders]: FOLDERS, [COLLECTIONS.materials]: MATERIALS })
  written = []
  notices = []
  watermarks = []
})

const catalogNames = async () => {
  const { data } = await handler()({ action: 'catalog' })
  return data.folders.map((f) => `${f.name}${f.locked ? '🔒' : ''}:${f.materials.map((m) => m.title).join(',')}`)
}

describe('folder visibility', () => {
  it('anonymous visitors see only public folders and are told there is more after login', async () => {
    anonymous()
    const { data } = await handler()({ action: 'catalog' })
    assert.deepEqual(await catalogNames(), ['公开资料:公司介绍'])
    assert.equal(data.moreAfterLogin, true)
  })

  it('a signed-in but unregistered visitor still sees only public folders and is asked to register', async () => {
    as('guest@client.com')
    const { data } = await handler()({ action: 'catalog' })
    assert.equal(data.folders.length, 1)
    assert.equal(data.moreAfterRegister, true)
  })

  it('a registered visitor sees login folders, and approved folders as locked', async () => {
    store.data[COLLECTIONS.visitors] = [visitor()]
    as('guest@client.com')
    assert.deepEqual(await catalogNames(), ['公开资料:公司介绍', '产品白皮书:ChatU 白皮书', '行业方案 A🔒:', '行业方案 B🔒:'])
  })

  it('an approved visitor sees all approved folders, or only the ones in their scope', async () => {
    store.data[COLLECTIONS.visitors] = [visitor({ status: 'approved' })]
    as('guest@client.com')
    assert.deepEqual(await catalogNames(), ['公开资料:公司介绍', '产品白皮书:ChatU 白皮书', '行业方案 A:制造业智能体方案', '行业方案 B:金融方案'])
    store.data[COLLECTIONS.visitors] = [visitor({ status: 'approved', folderIds: ['fA'] })]
    assert.deepEqual(await catalogNames(), ['公开资料:公司介绍', '产品白皮书:ChatU 白皮书', '行业方案 A:制造业智能体方案', '行业方案 B🔒:'])
  })

  it('approval expires; disabled visitors fall back to public only', () => {
    const f = FOLDERS[2]
    assert.equal(canViewFolder(f, visitor({ status: 'approved', expiresAt: '2026-12-31T15:59:59.000Z' }), NOW), true)
    assert.equal(canViewFolder(f, visitor({ status: 'approved', expiresAt: '2026-12-01T15:59:59.000Z' }), NOW), false)
    assert.equal(canViewFolder(f, visitor({ status: 'rejected' }), NOW), false)
    assert.equal(canViewFolder(FOLDERS[1], visitor({ status: 'rejected' }), NOW), true)
    assert.equal(canViewFolder(FOLDERS[1], visitor({ status: 'disabled' }), NOW), false)
    assert.equal(canViewFolder(FOLDERS[0], visitor({ status: 'disabled' }), NOW), true)
  })

  it('never returns storage paths in the catalog', async () => {
    store.data[COLLECTIONS.visitors] = [visitor({ status: 'approved' })]
    as('guest@client.com')
    const { data } = await handler()({ action: 'catalog' })
    assert.doesNotMatch(JSON.stringify(data), /cloud:\/\//)
  })
})

describe('registration', () => {
  it('requires an email login (not anonymous)', async () => {
    anonymous()
    assert.equal((await handler()({ action: 'register', profile: {} })).code, 'UNAUTHENTICATED')
  })

  it('records company, name and phone as a pending application and notifies staff', async () => {
    as('Guest@Client.com')
    const res = await handler()({ action: 'register', profile: { company: ' 客户公司 ', name: '张三', phone: '138 0000 1234', agree: true } })
    assert.equal(res.ok, true, res.message)
    const v = store.data[COLLECTIONS.visitors][0]
    assert.deepEqual([v.email, v.company, v.phone, v.status], ['guest@client.com', '客户公司', '13800001234', 'pending'])
    assert.equal(notices[0][0], 'visitorRegistered')
    const me = await handler()({ action: 'me' })
    assert.deepEqual(me.data.visitor.phone, '138****1234')
  })

  it('validates the phone number and consent', () => {
    const ok = { company: 'A', name: 'B', agree: true }
    assert.deepEqual(validateRegistration({ ...ok, phone: '+86 13800001234' }).errors, [])
    assert.deepEqual(validateRegistration({ ...ok, phone: '010-12345678' }).errors, [])
    assert.deepEqual(validateRegistration({ ...ok, phone: '0755-1234567-801' }).errors, [])
    assert.equal(validateRegistration({ ...ok, phone: '12345' }).errors.length, 1)
    assert.equal(validateRegistration({ ...ok, phone: '12800001234' }).errors.length, 1)
    assert.equal(validateRegistration({ company: '', name: '', phone: '', agree: false }).errors.length, 4)
  })

  it('lets a registered visitor update their details but keeps the review status', async () => {
    store.data[COLLECTIONS.visitors] = [visitor({ status: 'approved' })]
    as('guest@client.com')
    await handler()({ action: 'register', profile: { company: '新公司', name: '张三', phone: '13900001234', agree: true } })
    const v = store.data[COLLECTIONS.visitors][0]
    assert.equal(v.company, '新公司')
    assert.equal(v.status, 'approved')
    assert.equal(notices.length, 0)
  })
})

describe('viewing materials', () => {
  it('serves a watermarked copy with a short-lived link and logs the view', async () => {
    store.data[COLLECTIONS.visitors] = [visitor()]
    as('guest@client.com')
    const res = await handler()({ action: 'viewMaterial', id: 'mLogin' })
    assert.equal(res.ok, true, res.message)
    assert.match(res.data.url, /^https:\/\/tmp\.example\.com\/cloud:\/\/env\/materials\/derived\/r0\.pdf\?t=600$/)
    assert.equal(watermarks[0], 'guest@client.com  138****1234  2026-12-05')
    assert.equal(written[0][1], 'pdf:cloud://env/login.pdf +wm(guest@client.com  138****1234  2026-12-05)')
    assert.equal(res.data.overlay, '客户公司 张三 138****1234')
    const log = store.data[COLLECTIONS.accessLog][0]
    assert.deepEqual([log.action, log.email, log.materialId], ['view', 'guest@client.com', 'mLogin'])
  })

  it('reuses the watermarked copy for the same visitor on the same day', async () => {
    store.data[COLLECTIONS.visitors] = [visitor()]
    as('guest@client.com')
    const h = handler()
    await h({ action: 'viewMaterial', id: 'mLogin' })
    await h({ action: 'viewMaterial', id: 'mLogin' })
    assert.equal(written.length, 1)
    assert.equal(store.data[COLLECTIONS.accessLog].length, 2)
  })

  it('anonymous visitors can preview public materials only', async () => {
    anonymous()
    const h = handler()
    assert.equal((await h({ action: 'viewMaterial', id: 'mPub' })).ok, true)
    assert.equal((await h({ action: 'viewMaterial', id: 'mLogin' })).code, 'UNAUTHENTICATED')
    assert.equal((await h({ action: 'viewMaterial', id: 'mHidden' })).code, 'NOT_FOUND')
  })

  it('explains why access is refused', async () => {
    as('guest@client.com')
    assert.equal((await handler()({ action: 'viewMaterial', id: 'mA' })).code, 'NOT_REGISTERED')
    store.data[COLLECTIONS.visitors] = [visitor()]
    const res = await handler()({ action: 'viewMaterial', id: 'mA' })
    assert.equal(res.code, 'FORBIDDEN')
    assert.match(res.message, /审核/)
  })
})

describe('downloads', () => {
  beforeEach(() => {
    store.data[COLLECTIONS.visitors] = [visitor({ status: 'approved' })]
    as('guest@client.com')
  })

  it('needs a download application that staff approve, then serves a watermarked file with the request number', async () => {
    const h = handler()
    const req = await h({ action: 'requestDownload', id: 'mA', reason: '内部评估' })
    assert.equal(req.ok, true, req.message)
    assert.equal(notices[0][0], 'downloadRequested')
    assert.equal((await h({ action: 'requestDownload', id: 'mA' })).code, 'CONFLICT')
    assert.equal((await h({ action: 'download', requestId: req.data.id })).code, 'FORBIDDEN')

    store.data[COLLECTIONS.downloads][0].status = 'approved'
    store.data[COLLECTIONS.downloads][0].expiresAt = '2026-12-12T15:59:59.000Z'
    const mine = await h({ action: 'myRequests' })
    assert.equal(mine.data[0].status, 'approved')
    const dl = await h({ action: 'download', requestId: req.data.id })
    assert.equal(dl.ok, true, dl.message)
    assert.equal(dl.data.fileName, '制造业智能体方案.pdf')
    assert.equal(watermarks.at(-1), `guest@client.com  138****1234  2026-12-05  #${req.data.id}`)
    assert.equal(store.data[COLLECTIONS.downloads][0].downloads, 1)
    assert.equal(store.data[COLLECTIONS.accessLog].at(-1).action, 'download')
  })

  it('refuses materials that do not allow download, expired approvals, and other visitors’ requests', async () => {
    const h = handler()
    assert.equal((await h({ action: 'requestDownload', id: 'mB' })).code, 'FORBIDDEN')
    store.data[COLLECTIONS.downloads] = [
      { _id: 'old', visitorId: 'v1', materialId: 'mA', status: 'approved', expiresAt: '2026-12-01T15:59:59.000Z' },
      { _id: 'other', visitorId: 'v2', materialId: 'mA', status: 'approved', expiresAt: '' },
    ]
    assert.equal((await h({ action: 'download', requestId: 'old' })).code, 'FORBIDDEN')
    assert.equal((await h({ action: 'myRequests' })).data[0].status, 'expired')
    assert.equal((await h({ action: 'download', requestId: 'other' })).code, 'NOT_FOUND')
    // 过期后可以重新申请
    assert.equal((await h({ action: 'requestDownload', id: 'mA' })).ok, true)
  })

  it('stops downloads once viewing access is withdrawn', async () => {
    const h = handler()
    store.data[COLLECTIONS.downloads] = [{ _id: 'd', visitorId: 'v1', materialId: 'mA', status: 'approved', expiresAt: '' }]
    store.data[COLLECTIONS.visitors][0].folderIds = ['fB']
    assert.equal((await h({ action: 'download', requestId: 'd' })).code, 'FORBIDDEN')
  })
})

describe('watermark', () => {
  it('masks phone numbers and keeps the watermark ASCII-only', () => {
    assert.equal(maskPhone('13800001234'), '138****1234')
    assert.equal(maskPhone('010-12345678'), '********5678')
    assert.equal(watermarkText({ email: '张@例子.com', phone: '13800001234' }, NOW), '?@??.com  138****1234  2026-12-05')
  })

  it('stamps every page of a real PDF', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([960, 540])
    doc.addPage([595, 842])
    const input = Buffer.from(await doc.save())
    const output = await watermarkPdf(input, 'guest@client.com  138****1234  2026-12-05')
    const result = await PDFDocument.load(output, { updateMetadata: false })
    assert.equal(result.getPageCount(), 2)
    assert.ok(output.length > input.length)
    assert.equal(result.getProducer(), 'CubixAI')
  })
})

describe('cleanup', () => {
  it('removes watermarked copies older than two days', async () => {
    store.data[COLLECTIONS.derived] = [
      { _id: 'old', fileID: 'cloud://env/old.pdf', createdAt: '2026-12-02T00:00:00.000Z' },
      { _id: 'new', fileID: 'cloud://env/new.pdf', createdAt: '2026-12-04T12:00:00.000Z' },
    ]
    const removed = []
    const res = await cleanupDerived({ store, files: { remove: async (list) => removed.push(...list) }, now: () => NOW })
    assert.deepEqual(res, { removed: 1 })
    assert.deepEqual(removed, ['cloud://env/old.pdf'])
    assert.deepEqual(store.data[COLLECTIONS.derived].map((d) => d._id), ['new'])
  })
})
