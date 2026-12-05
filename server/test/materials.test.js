'use strict'

const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { createHandler, COLLECTIONS } = require('../src/admin/lib')
const { memoryStore } = require('./memory-store')

let store
let caller
let removed
let notices
function handler() {
  return createHandler({
    store,
    getCaller: async () => caller,
    uploadImage: async () => '',
    files: {
      prepareUpload: async (path) => ({ url: `https://cos.example.com/${path}`, headers: { Authorization: 'sig' }, fileID: `cloud://env/${path}` }),
      url: async (fileID, seconds) => `https://tmp.example.com/${fileID}?t=${seconds}`,
      remove: async (list) => removed.push(...list),
    },
    notify: async (kind, payload) => notices.push([kind, payload]),
    dispatchBuild: async () => {},
    listBuilds: async () => [],
    now: () => new Date('2026-12-05T08:00:00Z'),
    random: () => 'rnd',
  })
}
const as = (email) => (caller = { uid: `u-${email}`, email, isAnonymous: false })

beforeEach(() => {
  store = memoryStore({
    [COLLECTIONS.admins]: [
      { _id: 'a1', email: 'boss@example.com', role: 'admin' },
      { _id: 'a2', email: 'writer@example.com', role: 'editor' },
      { _id: 'a3', email: 'reader@example.com', role: 'viewer' },
    ],
  })
  removed = []
  notices = []
})

async function folder(h, visibility = 'approved', name = '方案库') {
  return (await h({ action: 'saveFolder', folder: { name, visibility } })).data.id
}

async function upload(h, size = 1000) {
  const res = await h({ action: 'prepareUpload', fileName: '方案.pdf', size, contentType: 'application/pdf' })
  assert.equal(res.ok, true, res.message)
  return res.data
}

describe('folders', () => {
  it('editor creates folders; viewer can only list', async () => {
    as('writer@example.com')
    const h = handler()
    const id = await folder(h, 'login')
    assert.equal(store.data[COLLECTIONS.folders][0].visibility, 'login')
    as('reader@example.com')
    assert.equal((await h({ action: 'listFolders' })).data[0]._id, id)
    assert.equal((await h({ action: 'saveFolder', folder: { name: 'x', visibility: 'public' } })).code, 'FORBIDDEN')
  })

  it('rejects bad visibility and refuses to delete a folder that still has materials', async () => {
    as('writer@example.com')
    const h = handler()
    assert.equal((await h({ action: 'saveFolder', folder: { name: 'x', visibility: 'secret' } })).code, 'INVALID')
    const f = await folder(h)
    const { uploadId } = await upload(h)
    await h({ action: 'saveMaterial', material: { folderId: f, title: '方案', uploadId, pages: 12 } })
    assert.equal((await h({ action: 'deleteFolder', id: f })).code, 'FORBIDDEN')
  })
})

describe('materials', () => {
  it('uploads directly to storage with a random path, then registers the file', async () => {
    as('writer@example.com')
    const h = handler()
    const f = await folder(h)
    const ticket = await upload(h)
    assert.equal(ticket.url, 'https://cos.example.com/materials/original/rndrnd.pdf')
    const res = await h({ action: 'saveMaterial', material: { folderId: f, title: '智能客服方案', uploadId: ticket.uploadId, pages: 12, allowDownload: true } })
    assert.equal(res.ok, true, res.message)
    const saved = store.data[COLLECTIONS.materials][0]
    assert.equal(saved.fileID, 'cloud://env/materials/original/rndrnd.pdf')
    assert.equal(saved.pages, 12)
    assert.equal(saved.allowDownload, true)
    // 列表和详情都不返回存储路径
    assert.equal((await h({ action: 'listMaterials', folderId: f })).data[0].fileID, undefined)
    assert.equal((await h({ action: 'getMaterial', id: res.data.id })).data.fileID, undefined)
  })

  it('only accepts PDFs up to 100MB', async () => {
    as('writer@example.com')
    const h = handler()
    assert.equal((await h({ action: 'prepareUpload', fileName: 'a.pptx', size: 10, contentType: 'application/vnd.ms-powerpoint' })).code, 'INVALID')
    assert.equal((await h({ action: 'prepareUpload', fileName: 'a.pdf', size: 101 * 1024 * 1024, contentType: 'application/pdf' })).code, 'INVALID')
  })

  it('needs a file for a new material, cannot reuse an upload, and deletes the old file when replaced', async () => {
    as('writer@example.com')
    const h = handler()
    const f = await folder(h)
    assert.equal((await h({ action: 'saveMaterial', material: { folderId: f, title: '无文件' } })).code, 'INVALID')
    const first = await upload(h)
    const { data } = await h({ action: 'saveMaterial', material: { folderId: f, title: 'v1', uploadId: first.uploadId } })
    assert.equal((await h({ action: 'saveMaterial', material: { folderId: f, title: '重复', uploadId: first.uploadId } })).code, 'CONFLICT')
    // 只改标题，不换文件
    await h({ action: 'saveMaterial', id: data.id, material: { folderId: f, title: 'v1 改名' } })
    assert.equal(store.data[COLLECTIONS.materials][0].fileID, 'cloud://env/materials/original/rndrnd.pdf')
    store.data[COLLECTIONS.uploads].push({ _id: 'u2', fileID: 'cloud://env/new.pdf', fileName: 'new.pdf', size: 5 })
    await h({ action: 'saveMaterial', id: data.id, material: { folderId: f, title: 'v2', uploadId: 'u2' } })
    assert.deepEqual(removed, ['cloud://env/materials/original/rndrnd.pdf'])
    await h({ action: 'deleteMaterial', id: data.id })
    assert.deepEqual(removed, ['cloud://env/materials/original/rndrnd.pdf', 'cloud://env/new.pdf'])
  })

  it('lets staff preview the original with a short-lived link', async () => {
    as('writer@example.com')
    const h = handler()
    const f = await folder(h)
    const { uploadId } = await upload(h)
    const { data } = await h({ action: 'saveMaterial', material: { folderId: f, title: '方案', uploadId } })
    as('reader@example.com')
    const res = await h({ action: 'previewMaterial', id: data.id })
    assert.match(res.data.url, /\?t=300$/)
  })
})

describe('visitor review', () => {
  beforeEach(() => {
    store.data[COLLECTIONS.visitors] = [{ _id: 'v1', email: 'guest@client.com', company: '客户公司', name: '张三', phone: '13800001234', status: 'pending', uid: 'secret-uid' }]
  })

  it('approves a visitor for chosen approved-only folders until the end of a day (Beijing time) and emails them', async () => {
    as('writer@example.com')
    const h = handler()
    const f1 = await folder(h, 'approved', 'A')
    const f2 = await folder(h, 'login', 'B')
    // 只能限定到「审核后可看」的目录
    assert.equal((await h({ action: 'reviewVisitor', id: 'v1', review: { decision: 'approve', folderIds: [f2] } })).code, 'INVALID')
    const res = await h({ action: 'reviewVisitor', id: 'v1', review: { decision: 'approve', folderIds: [f1], expiresOn: '2027-01-31' } })
    assert.equal(res.ok, true, res.message)
    const v = store.data[COLLECTIONS.visitors][0]
    assert.equal(v.status, 'approved')
    assert.deepEqual(v.folderIds, [f1])
    assert.equal(v.expiresAt, '2027-01-31T15:59:59.000Z')
    assert.equal(v.reviewedBy, 'writer@example.com')
    assert.deepEqual(notices, [['visitorApproved', { email: 'guest@client.com', expiresAt: '2027-01-31T15:59:59.000Z' }]])
  })

  it('viewer can list visitors (without login ids) but cannot review', async () => {
    as('reader@example.com')
    const h = handler()
    const list = await h({ action: 'listVisitors' })
    assert.equal(list.data[0].uid, undefined)
    assert.equal(list.data[0].phone, '13800001234')
    assert.equal((await h({ action: 'reviewVisitor', id: 'v1', review: { decision: 'approve' } })).code, 'FORBIDDEN')
  })

  it('rejecting or disabling clears the folder scope and expiry', async () => {
    as('writer@example.com')
    const h = handler()
    await h({ action: 'reviewVisitor', id: 'v1', review: { decision: 'disable' } })
    const v = store.data[COLLECTIONS.visitors][0]
    assert.equal(v.status, 'disabled')
    assert.deepEqual(v.folderIds, [])
    assert.equal(v.expiresAt, '')
    assert.equal(notices.length, 0)
  })
})

describe('download requests', () => {
  beforeEach(() => {
    store.data[COLLECTIONS.downloads] = [{ _id: 'd1', email: 'guest@client.com', company: '客户公司', materialTitle: '方案', status: 'pending', createdAt: '2026-12-04' }]
  })

  it('approval needs an expiry date and notifies the visitor', async () => {
    as('writer@example.com')
    const h = handler()
    assert.equal((await h({ action: 'reviewDownload', id: 'd1', decision: 'approve' })).code, 'INVALID')
    await h({ action: 'reviewDownload', id: 'd1', decision: 'approve', expiresOn: '2026-12-12' })
    assert.equal(store.data[COLLECTIONS.downloads][0].status, 'approved')
    assert.equal(store.data[COLLECTIONS.downloads][0].expiresAt, '2026-12-12T15:59:59.000Z')
    assert.equal(notices[0][0], 'downloadApproved')
  })

  it('can be rejected with a note', async () => {
    as('writer@example.com')
    await handler()({ action: 'reviewDownload', id: 'd1', decision: 'reject', note: '请联系销售' })
    assert.equal(store.data[COLLECTIONS.downloads][0].status, 'rejected')
    assert.equal(store.data[COLLECTIONS.downloads][0].note, '请联系销售')
  })
})
