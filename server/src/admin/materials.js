/**
 * 后台的资料中心部分：资料目录、资料（PDF）、访客审核、下载申请、访问记录。
 * 由 lib.js 的 createHandler 合并进后台的操作列表。
 *
 * 资料文件的上传：PDF 可能很大，不放进接口请求里。
 *   1. 后台网页调 prepareUpload，服务生成一个随机存储路径和有时效的上传链接（限定文件大小）
 *   2. 网页用这个链接把文件直接传给服务器（PUT /upload/...）
 *   3. 网页调 saveMaterial 登记资料（只认第 1 步生成的路径）
 * 原文件路径不会发给访客；访客看到的都是资料中心生成的带水印副本。
 */

'use strict'

const MATERIAL_COLLECTIONS = {
  folders: 'cms_folders',
  materials: 'cms_materials',
  visitors: 'cms_visitors',
  downloads: 'cms_downloads',
  accessLog: 'cms_access_log',
  uploads: 'cms_uploads',
  derived: 'cms_derived',
}

const VISIBILITIES = ['public', 'login', 'approved']
const VISIBILITY_LABEL = { public: '公开', login: '登录可看', approved: '审核后可看' }
const MAX_MATERIAL_BYTES = 100 * 1024 * 1024
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const str = (v) => (typeof v === 'string' ? v.trim() : '')

function validateFolder(input) {
  const errors = []
  const value = {
    name: str(input.name),
    description: str(input.description),
    visibility: str(input.visibility) || 'login',
    order: Number.isFinite(Number(input.order)) ? Number(input.order) : 0,
  }
  if (!value.name) errors.push('目录名称不能为空')
  if (value.name.length > 50) errors.push('目录名称不能超过 50 字')
  if (value.description.length > 300) errors.push('目录说明不能超过 300 字')
  if (!VISIBILITIES.includes(value.visibility)) errors.push('可见范围不正确')
  return { value, errors }
}

function validateMaterial(input) {
  const errors = []
  const value = {
    folderId: str(input.folderId),
    title: str(input.title),
    description: str(input.description),
    cover: str(input.cover),
    allowDownload: input.allowDownload === true,
    status: str(input.status) || 'published',
    order: Number.isFinite(Number(input.order)) ? Number(input.order) : 0,
    uploadId: str(input.uploadId),
    pages: Number.isInteger(input.pages) && input.pages > 0 ? input.pages : 0,
  }
  if (!value.folderId) errors.push('请选择目录')
  if (!value.title) errors.push('标题不能为空')
  if (value.title.length > 100) errors.push('标题不能超过 100 字')
  if (value.description.length > 500) errors.push('说明不能超过 500 字')
  if (!['published', 'hidden'].includes(value.status)) errors.push('状态不正确')
  if (value.cover && !/^https:\/\//.test(value.cover)) errors.push('封面图需为 https 地址（请用上传按钮）')
  return { value, errors }
}

/** 审核结果：通过时可限定目录、设有效期 */
function validateReview(input, folders) {
  const errors = []
  const decision = str(input.decision)
  const folderIds = Array.isArray(input.folderIds) ? [...new Set(input.folderIds.map(str).filter(Boolean))] : []
  const expiresOn = str(input.expiresOn)
  if (!['approve', 'reject', 'disable', 'pending'].includes(decision)) errors.push('审核结果不正确')
  const known = new Set(folders.filter((f) => f.visibility === 'approved').map((f) => f._id))
  if (folderIds.some((id) => !known.has(id))) errors.push('只能选择「审核后可看」的目录')
  if (expiresOn && !DATE_RE.test(expiresOn)) errors.push('有效期格式应为 YYYY-MM-DD')
  return { value: { decision, folderIds, expiresOn, note: str(input.note).slice(0, 300) }, errors }
}

/** 有效期按北京时间当天结束计算 */
const endOfDayCST = (date) => new Date(`${date}T23:59:59+08:00`).toISOString()

function createMaterialHandlers({ deps, now, random, audit, CmsError, assertValid }) {
  const C = MATERIAL_COLLECTIONS
  const filter = async (coll, where) =>
    deps.store.filter ? deps.store.filter(coll, where) : (await deps.store.list(coll)).filter((d) => Object.entries(where).every(([k, v]) => d[k] === v))
  const notify = async (kind, payload) => {
    try {
      if (deps.notify) await deps.notify(kind, payload)
    } catch (e) {
      console.warn('notify failed', e && e.message)
    }
  }
  const mustGet = async (coll, id, what) => {
    const doc = await deps.store.get(coll, id)
    if (!doc) throw new CmsError('NOT_FOUND', `${what}不存在`)
    return doc
  }

  return {
    // ---------- 目录 ----------
    async listFolders() {
      const [folders, materials] = await Promise.all([deps.store.list(C.folders), deps.store.list(C.materials)])
      return folders
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((f) => ({ ...f, count: materials.filter((m) => m.folderId === f._id).length }))
    },
    async saveFolder(caller, { id, folder }) {
      const value = assertValid(validateFolder(folder || {}))
      const stamp = { updatedAt: now().toISOString(), updatedBy: caller.email }
      if (id) {
        await mustGet(C.folders, id, '目录')
        await deps.store.update(C.folders, id, { ...value, ...stamp })
      } else {
        id = await deps.store.add(C.folders, { ...value, ...stamp, createdAt: stamp.updatedAt })
      }
      await audit(caller, 'saveFolder', `${value.name}（${VISIBILITY_LABEL[value.visibility]}）`)
      return { id }
    },
    async deleteFolder(caller, { id }) {
      const folder = await mustGet(C.folders, id, '目录')
      if ((await filter(C.materials, { folderId: id })).length) throw new CmsError('FORBIDDEN', '目录里还有资料，请先移走或删除')
      await deps.store.remove(C.folders, id)
      await audit(caller, 'deleteFolder', folder.name)
      return { id }
    },

    // ---------- 资料 ----------
    async listMaterials(_c, { folderId }) {
      const rows = folderId ? await filter(C.materials, { folderId }) : await deps.store.list(C.materials)
      return rows.sort((a, b) => (a.order || 0) - (b.order || 0)).map(({ fileID, ...rest }) => rest)
    },
    async getMaterial(_c, { id }) {
      const { fileID, ...rest } = await mustGet(C.materials, id, '资料')
      return rest
    },
    async prepareUpload(caller, { fileName, size, contentType }) {
      const name = str(fileName)
      if (contentType !== 'application/pdf' && !/\.pdf$/i.test(name)) {
        throw new CmsError('INVALID', '请上传 PDF 文件（PPT 可在 PowerPoint / WPS 里「另存为 PDF」）')
      }
      if (!Number.isFinite(size) || size <= 0) throw new CmsError('INVALID', '文件为空')
      if (size > MAX_MATERIAL_BYTES) throw new CmsError('INVALID', '文件不能超过 100MB')
      const path = `materials/original/${random()}${random()}.pdf`
      const ticket = await deps.files.prepareUpload(path, size)
      const uploadId = await deps.store.add(C.uploads, {
        path,
        fileID: ticket.fileID,
        fileName: name.slice(0, 200),
        size,
        by: caller.email,
        createdAt: now().toISOString(),
      })
      return { uploadId, url: ticket.url, headers: ticket.headers }
    },
    async saveMaterial(caller, { id, material }) {
      const value = assertValid(validateMaterial(material || {}))
      await mustGet(C.folders, value.folderId, '目录')
      const { uploadId, pages, ...fields } = value
      const doc = { ...fields, updatedAt: now().toISOString(), updatedBy: caller.email }
      let previous = null
      if (id) previous = await mustGet(C.materials, id, '资料')
      if (uploadId) {
        const upload = await mustGet(C.uploads, uploadId, '上传记录')
        if (upload.usedBy) throw new CmsError('CONFLICT', '这个文件已登记过，请重新上传')
        if (deps.files.exists && !(await deps.files.exists(upload.fileID))) throw new CmsError('INVALID', '文件还没有上传完成，请重新上传')
        Object.assign(doc, { fileID: upload.fileID, fileName: upload.fileName, size: upload.size, pages })
      } else if (!previous) {
        throw new CmsError('INVALID', '请上传资料文件')
      }
      if (id) {
        await deps.store.update(C.materials, id, doc)
      } else {
        id = await deps.store.add(C.materials, { ...doc, createdAt: doc.updatedAt })
      }
      if (uploadId) {
        await deps.store.update(C.uploads, uploadId, { usedBy: id })
        // 换了文件：删掉旧文件
        if (previous && previous.fileID && previous.fileID !== doc.fileID) await deps.files.remove([previous.fileID]).catch(() => {})
      }
      await audit(caller, 'saveMaterial', value.title)
      return { id }
    },
    async deleteMaterial(caller, { id }) {
      const material = await mustGet(C.materials, id, '资料')
      await deps.store.remove(C.materials, id)
      if (material.fileID) await deps.files.remove([material.fileID]).catch(() => {})
      await audit(caller, 'deleteMaterial', material.title)
      return { id }
    },
    /** 后台人员查看原文件（不带水印，链接 5 分钟有效） */
    async previewMaterial(caller, { id }) {
      const material = await mustGet(C.materials, id, '资料')
      if (!material.fileID) throw new CmsError('NOT_FOUND', '资料文件不存在')
      return { url: await deps.files.url(material.fileID, 300) }
    },

    // ---------- 访客 ----------
    async listVisitors(_c, { status }) {
      const rows = status ? await filter(C.visitors, { status }) : await deps.store.list(C.visitors)
      return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(({ uid, ...rest }) => rest)
    },
    async reviewVisitor(caller, { id, review }) {
      const visitor = await mustGet(C.visitors, id, '访客')
      const folders = await deps.store.list(C.folders)
      const { decision, folderIds, expiresOn, note } = assertValid(validateReview(review || {}, folders))
      const status = { approve: 'approved', reject: 'rejected', disable: 'disabled', pending: 'pending' }[decision]
      const patch = {
        status,
        folderIds: decision === 'approve' ? folderIds : [],
        expiresAt: decision === 'approve' && expiresOn ? endOfDayCST(expiresOn) : '',
        note,
        reviewedBy: caller.email,
        reviewedAt: now().toISOString(),
      }
      await deps.store.update(C.visitors, id, patch)
      if (decision === 'approve' && visitor.status !== 'approved') await notify('visitorApproved', { email: visitor.email, expiresAt: patch.expiresAt })
      await audit(caller, 'reviewVisitor', `${visitor.company} ${visitor.email}：${{ approved: '通过', rejected: '不通过', disabled: '停用', pending: '待审核' }[status]}`)
      return { id }
    },

    // ---------- 下载申请 ----------
    async listDownloads(_c, { status }) {
      const rows = status ? await filter(C.downloads, { status }) : await deps.store.list(C.downloads)
      return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    },
    async reviewDownload(caller, { id, decision, expiresOn, note }) {
      const request = await mustGet(C.downloads, id, '申请')
      if (!['approve', 'reject'].includes(decision)) throw new CmsError('INVALID', '审核结果不正确')
      const date = str(expiresOn)
      if (decision === 'approve' && !DATE_RE.test(date)) throw new CmsError('INVALID', '请设置下载有效期')
      const patch = {
        status: decision === 'approve' ? 'approved' : 'rejected',
        expiresAt: decision === 'approve' ? endOfDayCST(date) : '',
        note: str(note).slice(0, 300),
        reviewedBy: caller.email,
        reviewedAt: now().toISOString(),
      }
      await deps.store.update(C.downloads, id, patch)
      if (decision === 'approve') await notify('downloadApproved', { email: request.email, materialTitle: request.materialTitle, expiresAt: patch.expiresAt })
      await audit(caller, 'reviewDownload', `${request.company} 「${request.materialTitle}」：${decision === 'approve' ? '批准' : '拒绝'}`)
      return { id }
    },

    async listAccessLog(_c, { visitorId, materialId }) {
      const where = {}
      if (visitorId) where.visitorId = visitorId
      if (materialId) where.materialId = materialId
      const rows = Object.keys(where).length ? await filter(C.accessLog, where) : await deps.store.list(C.accessLog)
      return rows.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 500)
    },
  }
}

/** 各操作需要的最低角色：只读可以查看（含访客信息、访问记录），上传、修改、审核需要「可修改」以上 */
const MATERIAL_ACTIONS = {
  listFolders: 'viewer',
  saveFolder: 'editor',
  deleteFolder: 'editor',
  listMaterials: 'viewer',
  getMaterial: 'viewer',
  prepareUpload: 'editor',
  saveMaterial: 'editor',
  deleteMaterial: 'editor',
  previewMaterial: 'viewer',
  listVisitors: 'viewer',
  reviewVisitor: 'editor',
  listDownloads: 'viewer',
  reviewDownload: 'editor',
  listAccessLog: 'viewer',
}

module.exports = {
  MATERIAL_ACTIONS,
  MATERIAL_COLLECTIONS,
  VISIBILITY_LABEL,
  createMaterialHandlers,
  validateFolder,
  validateMaterial,
  validateReview,
}
