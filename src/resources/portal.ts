/**
 * 官网资料中心调用云函数 cms-portal。CloudBase SDK 只在资料中心页面加载。
 */
import { reactive } from 'vue'

export type Visibility = 'public' | 'login' | 'approved'
export type VisitorStatus = 'pending' | 'approved' | 'rejected' | 'disabled'

export interface MaterialItem {
  id: string
  title: string
  description: string
  cover: string
  pages: number
  size: number
  allowDownload: boolean
  updatedAt: string
}

export interface FolderItem {
  id: string
  name: string
  description: string
  visibility: Visibility
  locked: boolean
  materials: MaterialItem[]
}

export interface Catalog {
  folders: FolderItem[]
  moreAfterLogin: boolean
  moreAfterRegister: boolean
}

export interface VisitorProfile {
  company: string
  name: string
  title: string
  phone: string
  status: VisitorStatus
  expiresAt: string
}

export interface DownloadRequest {
  id: string
  materialId: string
  materialTitle: string
  status: 'pending' | 'approved' | 'rejected' | 'expired'
  expiresAt: string
  createdAt: string
  note: string
}

export const VISITOR_STATUS_LABEL: Record<VisitorStatus, string> = {
  pending: '待审核',
  approved: '已通过审核',
  rejected: '未通过审核',
  disabled: '已停用',
}

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  public: '公开',
  login: '登录可看',
  approved: '审核后可看',
}

const client = () => import('@/cloudbase/client')

export const isConfigured = Boolean(import.meta.env.VITE_CLOUDBASE_ENV)

/** 资料中心的访客状态（多个页面共用） */
export const visitorState = reactive<{ ready: boolean; email: string; visitor: VisitorProfile | null }>({
  ready: false,
  email: '',
  visitor: null,
})

export async function portal<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const c = await client()
  await c.ensureSession()
  return c.callFunction<T>('cms-portal', action, params)
}

export async function refreshVisitor(): Promise<void> {
  const me = await portal<{ email: string; visitor: VisitorProfile | null }>('me')
  visitorState.email = me.email
  visitorState.visitor = me.visitor
  visitorState.ready = true
}

export async function sendCode(email: string) {
  return (await client()).sendLoginCode(email)
}

export async function verifyCode(code: string) {
  await (await client()).verifyLoginCode(code)
  await refreshVisitor()
}

export async function logout() {
  const c = await client()
  await c.signOut()
  visitorState.email = ''
  visitorState.visitor = null
}

export function formatSize(bytes: number): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
