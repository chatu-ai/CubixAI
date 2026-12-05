/**
 * 网页端连接 CloudBase：邮箱验证码登录、匿名登录、调用云函数。后台（/mgr）和官网资料中心（/resources）共用，
 * 同一浏览器里两边共享登录状态。只在需要时动态加载，不进官网首屏代码。
 *
 * 构建时的环境变量（GitHub Actions 里配置；本地可写在 .env.local）：
 *   VITE_CLOUDBASE_ENV         CloudBase 环境 ID
 *   VITE_CLOUDBASE_REGION      地域，默认 ap-shanghai
 *   VITE_CLOUDBASE_ACCESS_KEY  CloudBase 控制台「API Key 管理」里的 Publishable Key（可公开，网页端用）
 */
import cloudbase from '@cloudbase/js-sdk'

const ENV = import.meta.env.VITE_CLOUDBASE_ENV
const REGION = import.meta.env.VITE_CLOUDBASE_REGION || 'ap-shanghai'
const ACCESS_KEY = import.meta.env.VITE_CLOUDBASE_ACCESS_KEY

export const isConfigured = Boolean(ENV)

let app: ReturnType<typeof cloudbase.init> | null = null
function getApp() {
  if (!ENV) throw new ApiError('NOT_CONFIGURED', '尚未配置 CloudBase 环境（VITE_CLOUDBASE_ENV）')
  app ||= cloudbase.init({ env: ENV, region: REGION, ...(ACCESS_KEY ? { accessKey: ACCESS_KEY } : {}) })
  return app
}
const auth = () => getApp().auth({ persistence: 'local' })

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

type VerifyFn = (params: { token: string }) => Promise<{ error: { message?: string } | null }>
let pendingVerify: VerifyFn | null = null

/** 发送登录验证码到邮箱 */
export async function sendLoginCode(email: string): Promise<void> {
  const { data, error } = await auth().signInWithOtp({ email: email.trim().toLowerCase() })
  if (error || !data?.verifyOtp) throw new ApiError('SEND_FAILED', error?.message || '验证码发送失败，请稍后再试')
  pendingVerify = data.verifyOtp as unknown as VerifyFn
}

/** 用邮箱收到的验证码完成登录 */
export async function verifyLoginCode(code: string): Promise<void> {
  if (!pendingVerify) throw new ApiError('NO_CODE', '请先获取验证码')
  const { error } = await pendingVerify({ token: code.trim() })
  if (error) throw new ApiError('VERIFY_FAILED', error.message || '验证码不正确或已过期')
  pendingVerify = null
}

/** 是否有登录状态（含匿名登录） */
export async function hasSession(): Promise<boolean> {
  if (!isConfigured) return false
  try {
    return Boolean(await auth().getLoginState())
  } catch {
    return false
  }
}

/** 没有登录状态时匿名登录（资料中心浏览公开目录用） */
export async function ensureSession(): Promise<void> {
  if (await hasSession()) return
  const { error } = await auth().signInAnonymously()
  if (error) throw new ApiError('ANON_FAILED', error.message || '连接资料中心失败，请稍后再试')
}

export async function signOut(): Promise<void> {
  await auth().signOut()
}

/** 调用云函数；失败时抛出 ApiError（含云函数给出的中文原因） */
export async function callFunction<T = unknown>(name: string, action: string, params: Record<string, unknown> = {}): Promise<T> {
  let res
  try {
    res = await getApp().callFunction({ name, data: { action, ...params } })
  } catch (e) {
    throw new ApiError('NETWORK', `连接服务失败：${(e as Error).message || e}`)
  }
  const result = res.result as { ok: boolean; data?: T; code?: string; message?: string } | undefined
  if (!result) throw new ApiError('INTERNAL', '服务没有返回结果')
  if (!result.ok) throw new ApiError(result.code || 'INTERNAL', result.message || '操作失败')
  return result.data as T
}
