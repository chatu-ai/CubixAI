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
