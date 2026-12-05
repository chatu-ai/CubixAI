'use strict'

/**
 * 整体测试：在临时目录里启动真实的服务（SQLite、本地文件、HTTP），模拟浏览器走一遍
 * 登录 → 后台建目录、上传资料 → 访客登记、预览、申请下载 → 审核 → 下载。
 */

const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { PDFDocument } = require('pdf-lib')
const { loadConfig } = require('../src/config')
const { createCms, backupDatabase } = require('../src/app')

async function samplePdf() {
  const doc = await PDFDocument.create()
  doc.addPage([400, 300])
  doc.addPage([400, 300])
  return Buffer.from(await doc.save())
}

describe('self-hosted server', () => {
  let dir
  let cms
  let base
  const sent = []

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cms-test-'))
    const staticDir = path.join(dir, 'public')
    fs.mkdirSync(path.join(staticDir, 'mgr'), { recursive: true })
    fs.mkdirSync(path.join(staticDir, 'assets'), { recursive: true })
    fs.writeFileSync(path.join(staticDir, 'index.html'), '<html>portal</html>')
    fs.writeFileSync(path.join(staticDir, 'mgr', 'index.html'), '<html>mgr</html>')
    fs.writeFileSync(path.join(staticDir, 'assets', 'app-abc.js'), 'console.log(1)')
    const seed = path.join(dir, 'cases.json')
    fs.writeFileSync(seed, JSON.stringify([{ caseId: 'c1', title: '案例', client: '客户', category: 'enterprise', status: 'published', order: 10 }]))

    // 先找一个空闲端口：签名链接里的对外地址要和实际端口一致
    const probe = require('node:net').createServer()
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
    const port = probe.address().port
    await new Promise((resolve) => probe.close(resolve))
    base = `http://127.0.0.1:${port}`
    const config = loadConfig({
      PORT: String(port),
      SITE_URL: base,
      CMS_DATA_DIR: path.join(dir, 'data'),
      CMS_STATIC_DIR: staticDir,
      CMS_BOOTSTRAP_ADMINS: 'Boss@Example.com',
      CMS_TRUST_PROXY: 'true',
    })
    const mailer = {
      async notify(kind, payload) {
        sent.push({ kind, ...payload })
        return true
      },
    }
    cms = createCms(config, { mailer })
    await cms.bootstrap(seed)
    await cms.bootstrap(seed) // 重复启动不重复导入
    await new Promise((resolve) => cms.server.listen(port, '127.0.0.1', resolve))
  })

  after(async () => {
    await new Promise((resolve) => cms.server.close(resolve))
    cms.store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  // 简单的「浏览器」：记住 Cookie，POST 带上本站 Origin
  function browser(ip) {
    let cookie = ''
    return {
      get cookie() {
        return cookie
      },
      async call(p, body, extra = {}) {
        const res = await fetch(base + p, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            ...(body === undefined ? {} : { 'Content-Type': 'application/json', Origin: base }),
            ...(cookie ? { Cookie: cookie } : {}),
            ...(ip ? { 'X-Forwarded-For': ip } : {}),
            ...extra,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        const setCookie = res.headers.get('set-cookie')
        if (setCookie) cookie = setCookie.split(';')[0]
        return { status: res.status, body: await res.json() }
      },
      async login(email) {
        const r1 = await this.call('/api/auth/send', { email })
        assert.equal(r1.status, 200, JSON.stringify(r1.body))
        const code = sent.filter((m) => m.kind === 'loginCode' && m.email === email.toLowerCase()).at(-1).code
        const r2 = await this.call('/api/auth/verify', { email, code })
        assert.equal(r2.status, 200, JSON.stringify(r2.body))
        return r2
      },
    }
  }

  const boss = browser('10.0.0.1')
  const visitor = browser('10.0.0.2')
  const anon = browser('10.0.0.3')
  let folderPublic
  let folderLogin
  let materialId

  it('serves health check, portal, mgr and assets', async () => {
    assert.equal((await fetch(`${base}/healthz`)).status, 200)
    assert.match(await (await fetch(`${base}/some/deep/link`)).text(), /portal/)
    assert.match(await (await fetch(`${base}/mgr/`)).text(), /mgr/)
    const asset = await fetch(`${base}/assets/app-abc.js`)
    assert.match(asset.headers.get('cache-control'), /immutable/)
    assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404)
    assert.equal((await fetch(`${base}/../data/cms.db`)).status, 404)
    assert.equal((await fetch(`${base}/%2e%2e/data/cms.db`)).status, 404)
  })

  it('imports seed cases once and exposes published content', async () => {
    const r = await anon.call('/api/public/content')
    assert.equal(r.body.data.cases.length, 1)
    assert.deepEqual(r.body.data.articles, [])
  })

  it('rejects cross-site and non-JSON posts', async () => {
    const r = await anon.call('/api/auth/send', { email: 'x@example.com' }, { Origin: 'https://evil.example' })
    assert.equal(r.status, 403)
    const res = await fetch(`${base}/api/auth/send`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: base }, body: '{}' })
    assert.equal(res.status, 415)
  })

  it('logs in with an email code; wrong codes and resends are limited', async () => {
    const r = await anon.call('/api/auth/verify', { email: 'nobody@example.com', code: '123456' })
    assert.equal(r.status, 400)
    await boss.login('Boss@Example.com')
    assert.match(boss.cookie, /^cms_session=/)
    const me = await boss.call('/api/auth/me')
    assert.equal(me.body.data.email, 'boss@example.com')
    const again = await boss.call('/api/auth/send', { email: 'boss@example.com' })
    assert.equal(again.status, 429)
    // 用过的验证码不能再用
    const code = sent.filter((m) => m.kind === 'loginCode').at(-1).code
    const reuse = await anon.call('/api/auth/verify', { email: 'boss@example.com', code })
    assert.equal(reuse.status, 400)
  })

  it('bootstrap admin can manage folders and upload a PDF directly', async () => {
    const me = await boss.call('/api/admin/me', {})
    assert.equal(me.body.data.role, 'admin')
    folderPublic = (await boss.call('/api/admin/saveFolder', { folder: { name: '公开', visibility: 'public' } })).body.data.id
    folderLogin = (await boss.call('/api/admin/saveFolder', { folder: { name: '方案', visibility: 'login' } })).body.data.id
    assert.ok(folderPublic && folderLogin)

    const pdf = await samplePdf()
    const ticket = (await boss.call('/api/admin/prepareUpload', { fileName: 'a.pdf', size: pdf.length, contentType: 'application/pdf' })).body.data
    // 还没传文件就登记：拒绝
    const early = await boss.call('/api/admin/saveMaterial', { material: { folderId: folderLogin, title: '方案A', uploadId: ticket.uploadId } })
    assert.equal(early.status, 400)
    // 改了签名的上传链接无效
    const bad = await fetch(ticket.url.replace(/sig=[^&]+/, 'sig=xxx'), { method: 'PUT', body: pdf, headers: { Origin: base } })
    assert.equal(bad.status, 403)
    // 比登记的大小大：拒绝
    const big = await fetch(ticket.url, { method: 'PUT', body: Buffer.concat([pdf, Buffer.alloc(10)]), headers: { Origin: base } })
    assert.equal(big.status, 413)
    const put = await fetch(ticket.url, { method: 'PUT', body: pdf, headers: { Origin: base } })
    assert.equal(put.status, 200)
    const saved = await boss.call('/api/admin/saveMaterial', {
      material: { folderId: folderLogin, title: '方案A', uploadId: ticket.uploadId, allowDownload: true, status: 'published', pages: 2 },
    })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    materialId = saved.body.data.id
  })

  it('uploads a public image', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5d70000000049454e44ae426082', 'hex')
    const r = await boss.call('/api/admin/uploadImage', { contentType: 'image/png', base64: png.toString('base64') })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const img = await fetch(r.body.data.url)
    assert.equal(img.status, 200)
    assert.equal(img.headers.get('content-type'), 'image/png')
    // 资料原文件不能经公开地址访问
    assert.equal((await fetch(`${base}/uploads/materials/original/x.pdf`)).status, 404)
  })

  it('non-admins get no backend access', async () => {
    const r = await anon.call('/api/admin/listArticles', {})
    assert.equal(r.status, 401)
    await visitor.login('guest@corp.com')
    const r2 = await visitor.call('/api/admin/listArticles', {})
    assert.equal(r2.status, 403)
  })

  it('anonymous visitors only see public folders; registered visitors view watermarked copies', async () => {
    const cat = await anon.call('/api/portal/catalog', {})
    assert.deepEqual(cat.body.data.folders.map((f) => f.name), ['公开'])
    const denied = await anon.call('/api/portal/viewMaterial', { id: materialId })
    assert.equal(denied.status, 401)

    const reg = await visitor.call('/api/portal/register', { profile: { company: '某公司', name: '张三', phone: '13800138000', title: '经理', agree: true } })
    assert.equal(reg.status, 200, JSON.stringify(reg.body))
    assert.ok(sent.some((m) => m.kind === 'visitorRegistered'))
    const cat2 = await visitor.call('/api/portal/catalog', {})
    assert.deepEqual(cat2.body.data.folders.map((f) => f.name).sort(), ['公开', '方案'].sort())

    const view = await visitor.call('/api/portal/viewMaterial', { id: materialId })
    assert.equal(view.status, 200, JSON.stringify(view.body))
    const file = await fetch(view.body.data.url)
    assert.equal(file.status, 200)
    assert.match(file.headers.get('content-disposition'), /^inline/)
    const text = Buffer.from(await file.arrayBuffer()).toString('latin1')
    assert.match(text, /^%PDF/)
    // 链接被改动即失效
    assert.equal((await fetch(view.body.data.url.replace(/exp=\d+/, 'exp=9999999999'))).status, 403)
  })

  it('download needs approval and is served as an attachment', async () => {
    const req = await visitor.call('/api/portal/requestDownload', { id: materialId, reason: '内部评估' })
    assert.equal(req.status, 200, JSON.stringify(req.body))
    const list = (await boss.call('/api/admin/listDownloads', {})).body.data
    const expiresOn = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
    const ok = await boss.call('/api/admin/reviewDownload', { id: list[0]._id, decision: 'approve', expiresOn })
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    const dl = await visitor.call('/api/portal/download', { requestId: list[0]._id })
    assert.equal(dl.status, 200, JSON.stringify(dl.body))
    const file = await fetch(dl.body.data.url)
    assert.match(file.headers.get('content-disposition'), /^attachment; .*filename\*=UTF-8''%E6%96%B9%E6%A1%88A\.pdf/)
  })

  it('logout clears the session', async () => {
    await visitor.call('/api/auth/logout', {})
    const me = await visitor.call('/api/auth/me')
    assert.equal(me.body.data.email, '')
  })

  it('daily maintenance backs up the database', async () => {
    const file = backupDatabase(cms.store, cms.config)
    assert.ok(fs.statSync(file).size > 0)
    await cms.daily()
  })
})
