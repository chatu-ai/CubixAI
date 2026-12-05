/**
 * 后台云函数 cms-admin 的业务逻辑（不直接依赖 CloudBase，便于测试）。
 *
 * 后台网页（/mgr）登录后调用云函数：app.callFunction({ name: 'cms-admin', data: { action, ...参数 } })。
 * 云函数先确认调用者是谁（邮箱验证码登录的 CloudBase 用户），再查 cms_admins 表里他的角色，
 * 角色够才执行。数据库和存储对网页端一律不开放，只能经由这个云函数读写。
 *
 * 角色：
 *   viewer  只读：能看所有内容（含草稿、隐藏的案例），不能改
 *   editor  可修改：能新建、修改、删除文章和案例，上传图片，发布网站
 *   admin   管理员：在 editor 基础上还能管理后台人员
 */

'use strict'

const { MATERIAL_ACTIONS, MATERIAL_COLLECTIONS, createMaterialHandlers } = require('./materials')

const COLLECTIONS = {
  articles: 'cms_articles',
  cases: 'cms_cases',
  admins: 'cms_admins',
  audit: 'cms_audit',
  ...MATERIAL_COLLECTIONS,
}

const ROLES = ['viewer', 'editor', 'admin']
const ROLE_LEVEL = { viewer: 1, editor: 2, admin: 3 }
const ROLE_LABEL = { viewer: '只读', editor: '可修改', admin: '管理员' }

const ARTICLE_CATEGORIES = ['industry', 'product', 'company']
const ARTICLE_STATUSES = ['draft', 'published']
const CASE_CATEGORIES = ['enterprise', 'opc', 'training', 'other']
const CASE_STATUSES = ['published', 'hidden']

const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const CASE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

class CmsError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

function hasRole(role, required) {
  return (ROLE_LEVEL[role] || 0) >= ROLE_LEVEL[required]
}

// ---------- 校验 ----------

const str = (v) => (typeof v === 'string' ? v.trim() : '')
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : [])

function validateArticle(input) {
  const errors = []
  const value = {
    slug: str(input.slug).toLowerCase(),
    title: str(input.title),
    summary: str(input.summary),
    cover: str(input.cover),
    category: str(input.category) || 'industry',
    body: typeof input.body === 'string' ? input.body.replace(/\r\n/g, '\n') : '',
    status: str(input.status) || 'draft',
    publishedAt: str(input.publishedAt),
    author: str(input.author),
  }
  if (!value.title) errors.push('标题不能为空')
  if (value.title.length > 100) errors.push('标题不能超过 100 字')
  if (!SLUG_RE.test(value.slug)) errors.push('网址标识只能用小写字母、数字和中划线，如 rag-tuning-guide')
  if (value.slug.length > 80) errors.push('网址标识不能超过 80 个字符')
  if (value.summary.length > 300) errors.push('摘要不能超过 300 字')
  if (!ARTICLE_CATEGORIES.includes(value.category)) errors.push('栏目不正确')
  if (!ARTICLE_STATUSES.includes(value.status)) errors.push('状态不正确')
  if (value.publishedAt && !DATE_RE.test(value.publishedAt)) errors.push('发布日期格式应为 YYYY-MM-DD')
  if (value.status === 'published' && !value.body.trim()) errors.push('发布的文章正文不能为空')
  if (value.cover && !/^https:\/\//.test(value.cover)) errors.push('封面图需为 https 地址（请用上传按钮）')
  return { value, errors }
}

function validateCase(input) {
  const errors = []
  const metrics = Array.isArray(input.metrics)
    ? input.metrics.map((m) => ({ label: str(m && m.label), value: str(m && m.value) })).filter((m) => m.label || m.value)
    : []
  const value = {
    caseId: str(input.caseId).toLowerCase(),
    title: str(input.title),
    client: str(input.client),
    subtitle: str(input.subtitle),
    location: str(input.location),
    tag: str(input.tag),
    category: str(input.category) || 'enterprise',
    icon: str(input.icon) || 'lucide:building',
    image: str(input.image),
    background: str(input.background),
    pain: strList(input.pain),
    solution: strList(input.solution),
    solved: strList(input.solved),
    effect: str(input.effect),
    result: str(input.result),
    metrics,
    status: str(input.status) || 'published',
    order: Number.isFinite(Number(input.order)) ? Number(input.order) : 0,
  }
  if (!CASE_ID_RE.test(value.caseId)) errors.push('案例编号只能用小写字母、数字和中划线，如 c12')
  // 标题、标签可以留空（现有案例 c9 就没有），客户名称必填
  if (!value.client) errors.push('客户名称不能为空')
  if (!CASE_CATEGORIES.includes(value.category)) errors.push('分类不正确')
  if (!CASE_STATUSES.includes(value.status)) errors.push('状态不正确')
  if (!/^[a-z0-9-]+:[a-z0-9-]+$/.test(value.icon)) errors.push('图标格式应为 lucide:building 这样的写法')
  if (value.metrics.some((m) => !m.label || !m.value)) errors.push('每个指标都要同时填写名称和数值')
  if (value.image && !/^https:\/\//.test(value.image) && !/^[\w-]+(\/[\w.-]+)+\.(webp|png|jpe?g|gif|svg)$/.test(value.image)) {
    errors.push('图片需为上传后的 https 地址，或网站内置图片路径（如 hzqy/zyxt.webp）')
  }
  return { value, errors }
}

function validateAdmin(input) {
  const errors = []
  const value = { email: normalizeEmail(input.email), role: str(input.role), name: str(input.name) }
  if (!EMAIL_RE.test(value.email)) errors.push('邮箱格式不正确')
  if (!ROLES.includes(value.role)) errors.push('角色不正确')
  return { value, errors }
}

function assertValid({ value, errors }) {
  if (errors.length) throw new CmsError('INVALID', errors.join('；'))
  return value
}

// ---------- 处理请求 ----------

/** 每个操作需要的最低角色 */
const ACTIONS = {
  me: null, // 任何登录用户都能问「我是谁、什么角色」
  listArticles: 'viewer',
  getArticle: 'viewer',
  saveArticle: 'editor',
  deleteArticle: 'editor',
  listCases: 'viewer',
  getCase: 'viewer',
  saveCase: 'editor',
  deleteCase: 'editor',
  uploadImage: 'editor',
  publish: 'editor',
  publishStatus: 'viewer',
  listAdmins: 'admin',
  saveAdmin: 'admin',
  deleteAdmin: 'admin',
  listAudit: 'admin',
  ...MATERIAL_ACTIONS,
}

/**
 * deps:
 *   store        { list(coll), get(coll, id), find(coll, where), add(coll, doc), update(coll, id, patch), remove(coll, id) }
 *   getCaller()  => Promise<{ uid, email, isAnonymous }>
 *   uploadImage({ path, buffer, contentType }) => Promise<string>  返回可公开访问的 https 地址
 *   files        { prepareUpload(path) => { url, headers, fileID }, url(fileID, seconds), remove(fileIDs) }  资料文件
 *   notify(kind, payload)  可选：邮件通知访客（审核通过）
 *   dispatchBuild() => Promise<void>        触发 GitHub Actions 重新构建部署
 *   listBuilds()  => Promise<Array<{ status, conclusion, createdAt, url }>>
 *   now()         => Date
 *   random()      => string
 */
function createHandler(deps) {
  const now = () => (deps.now ? deps.now() : new Date())
  const random = () => (deps.random ? deps.random() : require('crypto').randomBytes(12).toString('hex'))

  async function resolveCaller() {
    const caller = await deps.getCaller()
    if (!caller || !caller.uid || caller.isAnonymous) throw new CmsError('UNAUTHENTICATED', '请先登录')
    const email = normalizeEmail(caller.email)
    let admin = null
    if (email) admin = await deps.store.find(COLLECTIONS.admins, { email })
    // 拿不到邮箱时退而按 uid 找（该人员之前登录过、已记下 uid）
    if (!admin) admin = await deps.store.find(COLLECTIONS.admins, { uid: caller.uid })
    if (admin && admin.uid !== caller.uid) {
      await deps.store.update(COLLECTIONS.admins, admin._id, { uid: caller.uid })
      admin = { ...admin, uid: caller.uid }
    }
    return { uid: caller.uid, email: email || (admin && admin.email) || '', admin }
  }

  async function audit(caller, action, target) {
    try {
      await deps.store.add(COLLECTIONS.audit, { at: now().toISOString(), email: caller.email, action, target: target || '' })
    } catch (e) {
      // 记录失败不影响操作本身
    }
  }

  async function ensureUnique(coll, field, value, selfId, message) {
    const existing = await deps.store.find(coll, { [field]: value })
    if (existing && existing._id !== selfId) throw new CmsError('CONFLICT', message)
  }

  const handlers = {
    async me(caller) {
      if (caller.admin) await deps.store.update(COLLECTIONS.admins, caller.admin._id, { lastLoginAt: now().toISOString() })
      return {
        email: caller.email,
        role: caller.admin ? caller.admin.role : null,
        roleLabel: caller.admin ? ROLE_LABEL[caller.admin.role] : null,
        name: caller.admin ? caller.admin.name || '' : '',
      }
    },

    async listArticles() {
      const rows = await deps.store.list(COLLECTIONS.articles)
      return rows
        .map(({ body, ...rest }) => rest)
        .sort((a, b) => String(b.publishedAt || b.updatedAt).localeCompare(String(a.publishedAt || a.updatedAt)))
    },
    async getArticle(_c, { id }) {
      const doc = await deps.store.get(COLLECTIONS.articles, id)
      if (!doc) throw new CmsError('NOT_FOUND', '文章不存在')
      return doc
    },
    async saveArticle(caller, { id, article }) {
      const value = assertValid(validateArticle(article || {}))
      await ensureUnique(COLLECTIONS.articles, 'slug', value.slug, id, '网址标识已被其他文章使用')
      if (value.status === 'published' && !value.publishedAt) value.publishedAt = now().toISOString().slice(0, 10)
      const stamp = { updatedAt: now().toISOString(), updatedBy: caller.email }
      if (id) {
        if (!(await deps.store.get(COLLECTIONS.articles, id))) throw new CmsError('NOT_FOUND', '文章不存在')
        await deps.store.update(COLLECTIONS.articles, id, { ...value, ...stamp })
      } else {
        id = await deps.store.add(COLLECTIONS.articles, { ...value, ...stamp, createdAt: stamp.updatedAt })
      }
      await audit(caller, 'saveArticle', `${value.title}（${value.slug}）`)
      return { id }
    },
    async deleteArticle(caller, { id }) {
      const doc = await deps.store.get(COLLECTIONS.articles, id)
      if (!doc) throw new CmsError('NOT_FOUND', '文章不存在')
      await deps.store.remove(COLLECTIONS.articles, id)
      await audit(caller, 'deleteArticle', `${doc.title}（${doc.slug}）`)
      return { id }
    },

    async listCases() {
      const rows = await deps.store.list(COLLECTIONS.cases)
      return rows.sort((a, b) => (a.order || 0) - (b.order || 0))
    },
    async getCase(_c, { id }) {
      const doc = await deps.store.get(COLLECTIONS.cases, id)
      if (!doc) throw new CmsError('NOT_FOUND', '案例不存在')
      return doc
    },
    async saveCase(caller, { id, item }) {
      const value = assertValid(validateCase(item || {}))
      await ensureUnique(COLLECTIONS.cases, 'caseId', value.caseId, id, '案例编号已被其他案例使用')
      const stamp = { updatedAt: now().toISOString(), updatedBy: caller.email }
      if (id) {
        if (!(await deps.store.get(COLLECTIONS.cases, id))) throw new CmsError('NOT_FOUND', '案例不存在')
        await deps.store.update(COLLECTIONS.cases, id, { ...value, ...stamp })
      } else {
        id = await deps.store.add(COLLECTIONS.cases, { ...value, ...stamp, createdAt: stamp.updatedAt })
      }
      await audit(caller, 'saveCase', `${value.title}（${value.caseId}）`)
      return { id }
    },
    async deleteCase(caller, { id }) {
      const doc = await deps.store.get(COLLECTIONS.cases, id)
      if (!doc) throw new CmsError('NOT_FOUND', '案例不存在')
      await deps.store.remove(COLLECTIONS.cases, id)
      await audit(caller, 'deleteCase', `${doc.title}（${doc.caseId}）`)
      return { id }
    },

    async uploadImage(caller, { contentType, base64 }) {
      const ext = IMAGE_TYPES[contentType]
      if (!ext) throw new CmsError('INVALID', '只支持 PNG、JPG、WebP、GIF 图片')
      const buffer = Buffer.from(String(base64 || ''), 'base64')
      if (!buffer.length) throw new CmsError('INVALID', '图片内容为空')
      if (buffer.length > MAX_IMAGE_BYTES) throw new CmsError('INVALID', '图片不能超过 2MB')
      const d = now()
      const month = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      const path = `cms/images/${month}/${d.getTime()}-${random()}.${ext}`
      const url = await deps.uploadImage({ path, buffer, contentType })
      await audit(caller, 'uploadImage', path)
      return { url }
    },

    async publish(caller) {
      await deps.dispatchBuild()
      await audit(caller, 'publish', '')
      return { ok: true }
    },
    async publishStatus() {
      return deps.listBuilds()
    },

    async listAdmins() {
      const rows = await deps.store.list(COLLECTIONS.admins)
      return rows.map(({ _id, email, role, name, lastLoginAt }) => ({ _id, email, role, name, lastLoginAt }))
    },
    async saveAdmin(caller, { id, admin }) {
      const value = assertValid(validateAdmin(admin || {}))
      await ensureUnique(COLLECTIONS.admins, 'email', value.email, id, '该邮箱已在后台人员中')
      if (id) {
        const doc = await deps.store.get(COLLECTIONS.admins, id)
        if (!doc) throw new CmsError('NOT_FOUND', '人员不存在')
        if (doc._id === caller.admin._id && value.role !== 'admin') throw new CmsError('FORBIDDEN', '不能降低自己的权限')
        if (doc.role === 'admin' && value.role !== 'admin') await ensureAnotherAdmin(doc._id)
        // 换了邮箱就是换了人，原来记下的登录身份作废
        const patch = doc.email === value.email ? value : { ...value, uid: '' }
        await deps.store.update(COLLECTIONS.admins, id, patch)
      } else {
        id = await deps.store.add(COLLECTIONS.admins, { ...value, uid: '', createdAt: now().toISOString() })
      }
      await audit(caller, 'saveAdmin', `${value.email}：${ROLE_LABEL[value.role]}`)
      return { id }
    },
    async deleteAdmin(caller, { id }) {
      const doc = await deps.store.get(COLLECTIONS.admins, id)
      if (!doc) throw new CmsError('NOT_FOUND', '人员不存在')
      if (doc._id === caller.admin._id) throw new CmsError('FORBIDDEN', '不能删除自己')
      if (doc.role === 'admin') await ensureAnotherAdmin(doc._id)
      await deps.store.remove(COLLECTIONS.admins, id)
      await audit(caller, 'deleteAdmin', doc.email)
      return { id }
    },
    async listAudit() {
      const rows = await deps.store.list(COLLECTIONS.audit)
      return rows.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200)
    },
  }

  Object.assign(handlers, createMaterialHandlers({ deps, now, random, audit, CmsError, assertValid }))

  async function ensureAnotherAdmin(excludeId) {
    const admins = (await deps.store.list(COLLECTIONS.admins)).filter((a) => a.role === 'admin' && a._id !== excludeId)
    if (!admins.length) throw new CmsError('FORBIDDEN', '至少要保留一位管理员')
  }

  return async function handle(event) {
    try {
      const action = event && event.action
      if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) throw new CmsError('INVALID', `未知操作：${action}`)
      const caller = await resolveCaller()
      const required = ACTIONS[action]
      if (required) {
        if (!caller.admin) throw new CmsError('FORBIDDEN', '你的账号还没有后台权限，请联系管理员添加')
        if (!hasRole(caller.admin.role, required)) throw new CmsError('FORBIDDEN', `需要「${ROLE_LABEL[required]}」及以上权限`)
      }
      const data = await handlers[action](caller, event)
      return { ok: true, data }
    } catch (e) {
      if (e instanceof CmsError) return { ok: false, code: e.code, message: e.message }
      console.error(e)
      return { ok: false, code: 'INTERNAL', message: '服务出错，请稍后再试' }
    }
  }
}

module.exports = {
  ACTIONS,
  ARTICLE_CATEGORIES,
  CASE_CATEGORIES,
  COLLECTIONS,
  CmsError,
  ROLES,
  ROLE_LABEL,
  createHandler,
  hasRole,
  normalizeEmail,
  validateAdmin,
  validateArticle,
  validateCase,
}
