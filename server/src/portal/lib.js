/**
 * 资料中心的业务逻辑：访客调用 POST /api/portal/<操作>（见 http.js）。
 *
 * 资料放在目录里，目录有三种可见范围：
 *   public    公开：任何人（含未登录访客）可看
 *   login     登录可看：邮箱验证码登录并登记了公司名称、手机号的访客可看
 *   approved  审核后可看：登记后经后台审核通过的访客可看（审核时可限定目录、设有效期）
 *
 * 资料（方案 PPT 导出的 PDF）不直接给出原文件：
 *   在线预览 → 每位访客单独生成一份带其邮箱、手机号（打码）、日期水印的 PDF，链接 10 分钟内有效
 *   下载     → 先「申请下载」，后台批准后在有效期内可下载，文件同样带水印并含申请编号
 * 每次预览、下载都记入访问记录。
 */

'use strict'

const COLLECTIONS = {
  folders: 'cms_folders',
  materials: 'cms_materials',
  visitors: 'cms_visitors',
  downloads: 'cms_downloads',
  accessLog: 'cms_access_log',
  derived: 'cms_derived',
}

const VISIBILITIES = ['public', 'login', 'approved']
const PREVIEW_URL_SECONDS = 600
const DOWNLOAD_URL_SECONDS = 600

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// 手机号（11 位，1 开头）或座机（区号-号码，可带分机）
const PHONE_RE = /^(1[3-9]\d{9}|0\d{2,3}-?\d{7,8}(-\d{1,6})?)$/

class PortalError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const str = (v) => (typeof v === 'string' ? v.trim() : '')

function normalizePhone(phone) {
  return str(phone).replace(/[\s()（）]/g, '').replace(/^\+?86-?/, '')
}

function maskPhone(phone) {
  const p = normalizePhone(phone)
  if (/^1\d{10}$/.test(p)) return `${p.slice(0, 3)}****${p.slice(7)}`
  return p.length > 4 ? `${'*'.repeat(p.length - 4)}${p.slice(-4)}` : p
}

function validateRegistration(input) {
  const errors = []
  const value = {
    company: str(input.company),
    name: str(input.name),
    phone: normalizePhone(input.phone),
    title: str(input.title),
  }
  if (!value.company) errors.push('请填写公司名称')
  if (value.company.length > 100) errors.push('公司名称不能超过 100 字')
  if (!value.name) errors.push('请填写姓名')
  if (value.name.length > 50) errors.push('姓名不能超过 50 字')
  if (!PHONE_RE.test(value.phone)) errors.push('请填写有效的手机号或座机号（座机请带区号）')
  if (value.title.length > 50) errors.push('职务不能超过 50 字')
  if (input.agree !== true) errors.push('请阅读并同意隐私政策')
  return { value, errors }
}

/** 访客是否能看某个目录 */
function canViewFolder(folder, visitor, now) {
  if (!folder) return false
  if (folder.visibility === 'public') return true
  if (!visitor || visitor.status === 'disabled') return false
  if (folder.visibility === 'login') return true
  if (folder.visibility === 'approved') {
    if (visitor.status !== 'approved') return false
    if (visitor.expiresAt && String(visitor.expiresAt) < now.toISOString()) return false
    const scope = Array.isArray(visitor.folderIds) ? visitor.folderIds : []
    return scope.length === 0 || scope.includes(folder._id)
  }
  return false
}

/** 写入 PDF 的水印文字（只用 ASCII，避免内嵌中文字体） */
function watermarkText(visitor, now, extra) {
  const ascii = (s) => String(s || '').replace(/[^\x20-\x7e]/g, '?')
  const parts = [ascii(visitor.email), maskPhone(visitor.phone), now.toISOString().slice(0, 10)]
  if (extra) parts.push(ascii(extra))
  return parts.filter(Boolean).join('  ')
}

/**
 * deps:
 *   store       同后台：list(coll) get find add update remove，另有 filter(coll, where) 返回所有匹配项
 *   getCaller() => Promise<{ uid, email, isAnonymous } | null>   未登录访客为匿名
 *   files       { read(fileID) => Buffer, write(path, buffer) => fileID, url(fileID, seconds, { download? }) => string, remove(list) }
 *   watermark(buffer, text) => Promise<Buffer>
 *   notify(kind, payload)   可选：通知后台人员（新访客登记、新下载申请）
 *   now() random()
 */
function createPortalHandler(deps) {
  const now = () => (deps.now ? deps.now() : new Date())
  const random = () => (deps.random ? deps.random() : require('crypto').randomBytes(16).toString('hex'))
  const notify = async (kind, payload) => {
    try {
      if (deps.notify) await deps.notify(kind, payload)
    } catch (e) {
      console.warn('notify failed', e && e.message)
    }
  }
  const filter = async (coll, where) =>
    deps.store.filter ? deps.store.filter(coll, where) : (await deps.store.list(coll)).filter((d) => Object.entries(where).every(([k, v]) => d[k] === v))

  async function resolveCaller(requireEmail) {
    const caller = await deps.getCaller()
    if (!caller || !caller.uid) throw new PortalError('UNAUTHENTICATED', '请先登录')
    const email = caller.isAnonymous ? '' : String(caller.email || '').trim().toLowerCase()
    if (requireEmail && !email) throw new PortalError('UNAUTHENTICATED', '请先用邮箱验证码登录')
    let visitor = null
    if (email) {
      visitor = await deps.store.find(COLLECTIONS.visitors, { email })
      if (!visitor) visitor = await deps.store.find(COLLECTIONS.visitors, { uid: caller.uid })
    }
    return { uid: caller.uid, email, visitor }
  }

  function requireVisitor(caller) {
    if (!caller.visitor) throw new PortalError('NOT_REGISTERED', '请先登记公司名称和联系电话')
    if (caller.visitor.status === 'disabled') throw new PortalError('FORBIDDEN', '你的访问权限已被停用，如有疑问请联系我们')
    return caller.visitor
  }

  async function loadViewable(caller, materialId) {
    const material = await deps.store.get(COLLECTIONS.materials, materialId)
    if (!material || material.status !== 'published') throw new PortalError('NOT_FOUND', '资料不存在或已下线')
    const folder = await deps.store.get(COLLECTIONS.folders, material.folderId)
    if (!canViewFolder(folder, caller.visitor, now())) {
      if (!caller.email) throw new PortalError('UNAUTHENTICATED', '请先登录后查看')
      if (!caller.visitor) throw new PortalError('NOT_REGISTERED', '请先登记公司名称和联系电话')
      throw new PortalError('FORBIDDEN', folder && folder.visibility === 'approved' ? '该资料需审核通过后才能查看' : '你没有查看该资料的权限')
    }
    return { material, folder }
  }

  async function log(caller, action, material, extra) {
    try {
      await deps.store.add(COLLECTIONS.accessLog, {
        at: now().toISOString(),
        action,
        email: caller.email || '',
        visitorId: caller.visitor ? caller.visitor._id : '',
        company: caller.visitor ? caller.visitor.company : '',
        materialId: material._id,
        materialTitle: material.title,
        ...(extra || {}),
      })
    } catch (e) {
      // 记录失败不影响访问
    }
  }

  /** 生成（或复用）带水印的文件，返回临时链接 */
  async function watermarkedUrl(cacheKey, material, text, seconds, options) {
    const cached = await deps.store.find(COLLECTIONS.derived, { key: cacheKey })
    if (cached && cached.sourceFileID === material.fileID) return deps.files.url(cached.fileID, seconds, options)
    const source = await deps.files.read(material.fileID)
    const output = await deps.watermark(source, text)
    const fileID = await deps.files.write(`materials/derived/${random()}.pdf`, output)
    const doc = { key: cacheKey, sourceFileID: material.fileID, fileID, createdAt: now().toISOString() }
    if (cached) await deps.store.update(COLLECTIONS.derived, cached._id, doc)
    else await deps.store.add(COLLECTIONS.derived, doc)
    return deps.files.url(fileID, seconds, options)
  }

  const publicVisitor = (v) =>
    v && {
      company: v.company,
      name: v.name,
      title: v.title || '',
      phone: maskPhone(v.phone),
      status: v.status,
      expiresAt: v.expiresAt || '',
    }

  const handlers = {
    async me(caller) {
      return { email: caller.email, visitor: publicVisitor(caller.visitor) }
    },

    async catalog(caller) {
      const t = now()
      const folders = (await deps.store.list(COLLECTIONS.folders)).sort((a, b) => (a.order || 0) - (b.order || 0))
      const materials = (await filter(COLLECTIONS.materials, { status: 'published' })).sort((a, b) => (a.order || 0) - (b.order || 0))
      const registered = caller.visitor && caller.visitor.status !== 'disabled'
      const result = []
      for (const f of folders) {
        const open = canViewFolder(f, caller.visitor, t)
        // 未登记的访客看不到「登录可看」「审核后可看」的目录；已登记的访客能看到审核目录的名称（带锁），可申请
        if (!open && !(registered && f.visibility === 'approved')) continue
        result.push({
          id: f._id,
          name: f.name,
          description: f.description || '',
          visibility: f.visibility,
          locked: !open,
          materials: open
            ? materials
                .filter((m) => m.folderId === f._id)
                .map((m) => ({
                  id: m._id,
                  title: m.title,
                  description: m.description || '',
                  cover: m.cover || '',
                  pages: m.pages || 0,
                  size: m.size || 0,
                  allowDownload: Boolean(m.allowDownload),
                  updatedAt: m.updatedAt || '',
                }))
            : [],
        })
      }
      const hasHidden = folders.some((f) => f.visibility !== 'public' && !result.find((r) => r.id === f._id))
      return { folders: result, moreAfterLogin: !caller.email && hasHidden, moreAfterRegister: Boolean(caller.email) && !caller.visitor && hasHidden }
    },

    async register(caller, { profile }) {
      const value = (() => {
        const { value, errors } = validateRegistration(profile || {})
        if (errors.length) throw new PortalError('INVALID', errors.join('；'))
        return value
      })()
      const stamp = now().toISOString()
      if (caller.visitor) {
        if (caller.visitor.status === 'disabled') throw new PortalError('FORBIDDEN', '你的访问权限已被停用，如有疑问请联系我们')
        await deps.store.update(COLLECTIONS.visitors, caller.visitor._id, { ...value, uid: caller.uid, updatedAt: stamp })
        return { id: caller.visitor._id }
      }
      const id = await deps.store.add(COLLECTIONS.visitors, {
        ...value,
        email: caller.email,
        uid: caller.uid,
        status: 'pending',
        folderIds: [],
        expiresAt: '',
        createdAt: stamp,
        updatedAt: stamp,
      })
      await notify('visitorRegistered', { email: caller.email, ...value })
      return { id }
    },

    async viewMaterial(caller, { id }) {
      const { material } = await loadViewable(caller, id)
      if (!material.fileID) throw new PortalError('NOT_FOUND', '资料文件不存在')
      // 公开资料的未登录访客：水印写「CubixAI」和日期
      const who = caller.visitor || { email: caller.email || 'CubixAI public preview', phone: '' }
      const key = `preview:${material._id}:${caller.visitor ? caller.visitor._id : 'public'}:${now().toISOString().slice(0, 10)}`
      const url = await watermarkedUrl(key, material, watermarkText(who, now()), PREVIEW_URL_SECONDS)
      await log(caller, 'view', material)
      return {
        url,
        title: material.title,
        allowDownload: Boolean(material.allowDownload),
        overlay: caller.visitor ? `${caller.visitor.company} ${caller.visitor.name} ${maskPhone(caller.visitor.phone)}` : '软积木 CubixAI',
      }
    },

    async requestDownload(caller, { id, reason }) {
      const visitor = requireVisitor(caller)
      const { material } = await loadViewable(caller, id)
      if (!material.allowDownload) throw new PortalError('FORBIDDEN', '该资料不提供下载，可在线查看')
      const text = str(reason)
      if (text.length > 300) throw new PortalError('INVALID', '用途说明不能超过 300 字')
      const t = now().toISOString()
      const mine = await filter(COLLECTIONS.downloads, { visitorId: visitor._id, materialId: material._id })
      const open = mine.find((r) => r.status === 'pending' || (r.status === 'approved' && (!r.expiresAt || r.expiresAt > t)))
      if (open) throw new PortalError('CONFLICT', open.status === 'pending' ? '已提交过申请，请等待审核' : '已获批准，可在「我的申请」中下载')
      const requestId = await deps.store.add(COLLECTIONS.downloads, {
        visitorId: visitor._id,
        email: visitor.email,
        company: visitor.company,
        name: visitor.name,
        materialId: material._id,
        materialTitle: material.title,
        reason: text,
        status: 'pending',
        expiresAt: '',
        downloads: 0,
        createdAt: t,
      })
      await notify('downloadRequested', { email: visitor.email, company: visitor.company, materialTitle: material.title, reason: text })
      return { id: requestId }
    },

    async myRequests(caller) {
      const visitor = requireVisitor(caller)
      const t = now().toISOString()
      return (await filter(COLLECTIONS.downloads, { visitorId: visitor._id }))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map((r) => ({
          id: r._id,
          materialId: r.materialId,
          materialTitle: r.materialTitle,
          status: r.status === 'approved' && r.expiresAt && r.expiresAt <= t ? 'expired' : r.status,
          expiresAt: r.expiresAt || '',
          createdAt: r.createdAt,
          note: r.note || '',
        }))
    },

    async download(caller, { requestId }) {
      const visitor = requireVisitor(caller)
      const request = await deps.store.get(COLLECTIONS.downloads, requestId)
      if (!request || request.visitorId !== visitor._id) throw new PortalError('NOT_FOUND', '申请不存在')
      if (request.status !== 'approved') throw new PortalError('FORBIDDEN', request.status === 'pending' ? '申请还在审核中' : '申请未获批准')
      const t = now()
      if (request.expiresAt && request.expiresAt <= t.toISOString()) throw new PortalError('FORBIDDEN', '下载有效期已过，请重新申请')
      // 下载时仍要有查看权限（权限被收回、资料下线后不能再下载）
      const { material } = await loadViewable(caller, request.materialId)
      if (!material.allowDownload) throw new PortalError('FORBIDDEN', '该资料已不提供下载')
      const url = await watermarkedUrl(`download:${request._id}`, material, watermarkText(visitor, t, `#${request._id}`), DOWNLOAD_URL_SECONDS, {
        download: `${material.title}.pdf`,
      })
      await deps.store.update(COLLECTIONS.downloads, request._id, { downloads: (request.downloads || 0) + 1, lastDownloadAt: t.toISOString() })
      await log(caller, 'download', material, { requestId: request._id })
      return { url, fileName: `${material.title}.pdf` }
    },
  }

  const NEEDS_EMAIL = new Set(['register', 'requestDownload', 'myRequests', 'download'])

  return async function handle(event) {
    try {
      const action = event && event.action
      if (!Object.prototype.hasOwnProperty.call(handlers, action)) throw new PortalError('INVALID', `未知操作：${action}`)
      const caller = await resolveCaller(NEEDS_EMAIL.has(action))
      return { ok: true, data: await handlers[action](caller, event) }
    } catch (e) {
      if (e instanceof PortalError) return { ok: false, code: e.code, message: e.message }
      console.error(e)
      return { ok: false, code: 'INTERNAL', message: '服务出错，请稍后再试' }
    }
  }
}

/**
 * 定时清理（每天）：删除 2 天前生成的水印副本。临时链接 10 分钟就失效，旧副本没有用处。
 * deps: { store, files: { remove(fileIDs) }, now }
 */
async function cleanupDerived(deps, keepHours = 48) {
  const cutoff = new Date((deps.now ? deps.now() : new Date()).getTime() - keepHours * 3600 * 1000).toISOString()
  const old = (await deps.store.list(COLLECTIONS.derived)).filter((d) => String(d.createdAt) < cutoff)
  for (let i = 0; i < old.length; i += 50) {
    const batch = old.slice(i, i + 50)
    await deps.files.remove(batch.map((d) => d.fileID)).catch((e) => console.warn('remove failed', e && e.message))
    for (const d of batch) await deps.store.remove(COLLECTIONS.derived, d._id)
  }
  return { removed: old.length }
}

module.exports = {
  COLLECTIONS,
  cleanupDerived,
  PortalError,
  VISIBILITIES,
  canViewFolder,
  createPortalHandler,
  maskPhone,
  normalizePhone,
  validateRegistration,
  watermarkText,
}
