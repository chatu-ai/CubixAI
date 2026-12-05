/**
 * 把各部分接起来：数据库、文件、登录、后台和资料中心的业务逻辑、邮件、GitHub 发布、定时任务。
 */

'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { AsyncLocalStorage } = require('node:async_hooks')

const { openDatabase, createSqliteStore } = require('./store')
const { createFiles } = require('./files')
const { createAuth } = require('./auth')
const { createMailer } = require('./mail')
const { createGithub } = require('./github')
const { publishedContent } = require('./content')
const { createServer } = require('./http')
const { createHandler, COLLECTIONS } = require('./admin/lib')
const { createPortalHandler, cleanupDerived } = require('./portal/lib')
const { watermarkPdf } = require('./portal/watermark')

/** 没配置 CMS_SECRET 时，首次启动生成一个存进数据目录，之后一直用它 */
function loadSecret(config) {
  if (config.secret) return config.secret
  const file = path.join(config.dataDir, 'secret.key')
  try {
    return fs.readFileSync(file, 'utf8').trim()
  } catch {
    const secret = crypto.randomBytes(32).toString('hex')
    fs.writeFileSync(file, secret, { mode: 0o600 })
    return secret
  }
}

/**
 * 首次启动的初始化（以后每次启动也会检查，不会重复导入）：
 *   - 后台还没有任何案例、也没导入过时，导入网站内置案例（部署时生成的 seed/cases.json）
 *   - CMS_BOOTSTRAP_ADMINS 里的邮箱不在后台人员里时，加为管理员
 */
async function bootstrap(store, config, seedFile) {
  const meta = (await store.get('cms_meta', 'seed')) || {}
  if (!meta.casesImported && fs.existsSync(seedFile)) {
    const existing = await store.list(COLLECTIONS.cases)
    if (!existing.length) {
      const now = new Date().toISOString()
      const records = JSON.parse(fs.readFileSync(seedFile, 'utf8'))
      for (const r of records) await store.add(COLLECTIONS.cases, { ...r, createdAt: now, updatedAt: now, updatedBy: 'seed' })
      console.log(`[cms] 已导入内置案例 ${records.length} 个`)
    }
    await store.set('cms_meta', 'seed', { ...meta, casesImported: new Date().toISOString() })
  }
  for (const email of config.bootstrapAdmins) {
    if (await store.find(COLLECTIONS.admins, { email })) continue
    await store.add(COLLECTIONS.admins, { email, role: 'admin', name: '', uid: '', createdAt: new Date().toISOString() })
    console.log(`[cms] 已添加管理员 ${email}`)
  }
}

/** 每天备份数据库到 data/backups/，保留最近 14 份（文件目录请另做整机或云硬盘快照） */
function backupDatabase(store, config, keep = 14) {
  const dir = path.join(config.dataDir, 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `cms-${new Date().toISOString().slice(0, 10)}.db`)
  fs.rmSync(file, { force: true })
  store.backup(file)
  const old = fs
    .readdirSync(dir)
    .filter((f) => /^cms-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort()
    .slice(0, -keep)
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true })
  return file
}

function createCms(config, overrides = {}) {
  fs.mkdirSync(config.dataDir, { recursive: true })
  const secret = loadSecret(config)
  const store = overrides.store || createSqliteStore(openDatabase(path.join(config.dataDir, 'cms.db')))
  const files = createFiles({ root: path.join(config.dataDir, 'files'), secret, siteUrl: config.siteUrl })
  const mailer = overrides.mailer || createMailer(config)
  const github = createGithub(config.github)
  const auth = createAuth({ store, secret, sendCode: (p) => mailer.notify('loginCode', p) })

  const callerContext = new AsyncLocalStorage()
  const getCaller = async () => callerContext.getStore() || null
  const notify = (kind, payload) => mailer.notify(kind, payload)

  const admin = createHandler({
    store,
    getCaller,
    files,
    notify,
    async uploadImage({ path: p, buffer }) {
      await files.write(p, buffer)
      return files.publicUrl(p)
    },
    dispatchBuild: () => github.dispatchBuild(),
    listBuilds: () => github.listBuilds(),
  })
  const portal = createPortalHandler({ store, getCaller, files, watermark: watermarkPdf, notify })

  const server = createServer({
    config,
    auth,
    files,
    adminHandler: (event, caller) => callerContext.run(caller, () => admin(event)),
    portalHandler: (event, caller) => callerContext.run(caller, () => portal(event)),
    publishedContent: () => publishedContent(store),
  })

  async function daily() {
    try {
      const removed = await cleanupDerived({ store, files })
      const sessions = await auth.cleanup()
      const backup = backupDatabase(store, config)
      console.log(`[cms] 每日维护：清理水印副本 ${JSON.stringify(removed)}，过期登录 ${sessions} 条，数据库备份 ${backup}`)
    } catch (e) {
      console.error('[cms] 每日维护失败', e)
    }
  }

  return { config, store, files, auth, server, daily, bootstrap: (seedFile) => bootstrap(store, config, seedFile) }
}

module.exports = { createCms, backupDatabase }
