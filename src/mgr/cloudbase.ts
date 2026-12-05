/**
 * 后台与 CloudBase 的连接：邮箱验证码登录、调用云函数 cms-admin。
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
  if (!ENV) throw new Error('后台尚未配置 CloudBase 环境（VITE_CLOUDBASE_ENV）')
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

export async function isSignedIn(): Promise<boolean> {
  if (!isConfigured) return false
  try {
    const state = await auth().getLoginState()
    return Boolean(state)
  } catch {
    return false
  }
}

export async function signOut(): Promise<void> {
  await auth().signOut()
}

/** 调用后台云函数；失败时抛出 ApiError（含云函数给出的中文原因） */
export async function api<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  let res
  try {
    res = await getApp().callFunction({ name: 'cms-admin', data: { action, ...params } })
  } catch (e) {
    throw new ApiError('NETWORK', `连接后台服务失败：${(e as Error).message || e}`)
  }
  const result = res.result as { ok: boolean; data?: T; code?: string; message?: string } | undefined
  if (!result) throw new ApiError('INTERNAL', '后台服务没有返回结果')
  if (!result.ok) throw new ApiError(result.code || 'INTERNAL', result.message || '操作失败')
  return result.data as T
}

/** 读取图片文件并上传，返回图片地址 */
export async function uploadImage(file: File): Promise<string> {
  if (file.size > 2 * 1024 * 1024) throw new ApiError('INVALID', '图片不能超过 2MB')
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new ApiError('INVALID', '读取图片失败'))
    reader.readAsDataURL(file)
  })
  const { url } = await api<{ url: string }>('uploadImage', { contentType: file.type, base64 })
  return url
}
