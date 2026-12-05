import type { ArticleCategory } from '@/data/cms'

export type Role = 'viewer' | 'editor' | 'admin'

export const ROLE_LABEL: Record<Role, string> = { viewer: '只读', editor: '可修改', admin: '管理员' }
export const ROLE_HINT: Record<Role, string> = {
  viewer: '能查看所有文章和案例（含草稿），不能修改',
  editor: '能新建、修改、删除文章和案例，上传图片，发布网站',
  admin: '在「可修改」基础上，还能管理后台人员',
}

export interface Article {
  _id?: string
  slug: string
  title: string
  summary: string
  cover: string
  category: ArticleCategory
  body: string
  status: 'draft' | 'published'
  publishedAt: string
  author: string
  updatedAt?: string
  updatedBy?: string
}

export interface CaseRecord {
  _id?: string
  caseId: string
  title: string
  client: string
  subtitle: string
  location: string
  tag: string
  category: string
  icon: string
  image: string
  background: string
  pain: string[]
  solution: string[]
  solved: string[]
  effect: string
  result: string
  metrics: { label: string; value: string }[]
  status: 'published' | 'hidden'
  order: number
  updatedAt?: string
  updatedBy?: string
}

export interface AdminUser {
  _id?: string
  email: string
  role: Role
  name: string
  lastLoginAt?: string
}

export interface Build {
  status: string
  conclusion: string | null
  event: string
  createdAt: string
  url: string
}

export interface AuditEntry {
  _id: string
  at: string
  email: string
  action: string
  target: string
}

export const CASE_CATEGORY_LABEL: Record<string, string> = {
  enterprise: '企业服务',
  opc: 'OPC产业生态',
  training: '培训',
  other: '其他',
}

export function formatTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export type Visibility = 'public' | 'login' | 'approved'
export const VISIBILITY_LABEL: Record<Visibility, string> = { public: '公开', login: '登录可看', approved: '审核后可看' }
export const VISIBILITY_HINT: Record<Visibility, string> = {
  public: '任何人都能看，不用登录',
  login: '邮箱登录并登记公司、电话后可看',
  approved: '登记后经审核通过才能看',
}

export interface Folder {
  _id?: string
  name: string
  description: string
  visibility: Visibility
  order: number
  count?: number
}

export interface Material {
  _id?: string
  folderId: string
  title: string
  description: string
  cover: string
  allowDownload: boolean
  status: 'published' | 'hidden'
  order: number
  fileName?: string
  size?: number
  pages?: number
  updatedAt?: string
  updatedBy?: string
}

export type VisitorStatus = 'pending' | 'approved' | 'rejected' | 'disabled'
export const VISITOR_STATUS_LABEL: Record<VisitorStatus, string> = { pending: '待审核', approved: '已通过', rejected: '未通过', disabled: '已停用' }

export interface Visitor {
  _id: string
  email: string
  company: string
  name: string
  title?: string
  phone: string
  status: VisitorStatus
  folderIds: string[]
  expiresAt: string
  note?: string
  createdAt: string
  reviewedBy?: string
  reviewedAt?: string
}

export interface DownloadRecord {
  _id: string
  email: string
  company: string
  name: string
  materialId: string
  materialTitle: string
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  expiresAt: string
  downloads: number
  createdAt: string
  reviewedBy?: string
  note?: string
}

export interface AccessRecord {
  _id: string
  at: string
  action: 'view' | 'download'
  email: string
  company: string
  materialTitle: string
}

export function formatSize(bytes?: number): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 今天往后 n 天的日期（YYYY-MM-DD，本地时间） */
export function daysFromToday(n: number): string {
  const d = new Date(Date.now() + n * 86400000)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
