/**
 * 资料中心和后台调用自建服务（server/）：邮箱验证码登录、调用接口。
 * 网页和接口在同一个网站上（资料中心在 /，后台在 /mgr/），登录状态放在 HttpOnly Cookie 里，两边共用。
 * 本地开发时 Vite 把 /api 等转发到 http://localhost:8787（见 vite.cms.config.ts）。
 */

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

interface ApiResult<T> {
  ok: boolean
  data?: T
  code?: string
  message?: string
}

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    throw new ApiError('NETWORK', `连接服务失败：${(e as Error).message || e}`)
  }
  let result: ApiResult<T> | null = null
  try {
    result = (await res.json()) as ApiResult<T>
  } catch {
    // 不是 JSON（例如服务没启动、网关报错）
  }
  if (!result) throw new ApiError('INTERNAL', `服务暂时不可用（${res.status}），请稍后再试`)
  if (!result.ok) throw new ApiError(result.code || 'INTERNAL', result.message || '操作失败')
  return result.data as T
}

let pendingEmail = ''

/** 发送登录验证码到邮箱 */
export async function sendLoginCode(email: string): Promise<void> {
  pendingEmail = email.trim().toLowerCase()
  await request('/api/auth/send', { email: pendingEmail })
}

/** 用邮箱收到的验证码完成登录 */
export async function verifyLoginCode(code: string): Promise<void> {
  if (!pendingEmail) throw new ApiError('NO_CODE', '请先获取验证码')
  await request('/api/auth/verify', { email: pendingEmail, code: code.trim() })
  pendingEmail = ''
}

/** 当前登录的邮箱，未登录为空 */
export async function currentEmail(): Promise<string> {
  try {
    return (await request<{ email: string }>('/api/auth/me')).email || ''
  } catch {
    return ''
  }
}

export async function signOut(): Promise<void> {
  await request('/api/auth/logout', {})
}

/** 调用接口；失败时抛出 ApiError（含服务给出的中文原因） */
export function call<T = unknown>(area: 'admin' | 'portal', action: string, params: Record<string, unknown> = {}): Promise<T> {
  return request<T>(`/api/${area}/${action}`, params)
}

/** 官网地址 */
export const MAIN_SITE_URL = (import.meta.env.VITE_MAIN_SITE_URL || 'https://www.cubixai.com').replace(/\/+$/, '')
