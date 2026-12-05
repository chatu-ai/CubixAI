/** 后台调用服务接口 /api/admin/<操作>（server/src/admin/lib.js）；登录相关见 src/cms/client.ts */
import { ApiError, call } from '@/cms/client'

export { ApiError, currentEmail, sendLoginCode, signOut, verifyLoginCode } from '@/cms/client'

export function api<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  return call<T>('admin', action, params)
}

function readBase64(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new ApiError('INVALID', '读取文件失败'))
    reader.readAsDataURL(file)
  })
}

/** 上传图片，返回图片的长期地址 */
export async function uploadImage(file: File): Promise<string> {
  if (file.size > 2 * 1024 * 1024) throw new ApiError('INVALID', '图片不能超过 2MB')
  const { url } = await api<{ url: string }>('uploadImage', { contentType: file.type, base64: await readBase64(file) })
  return url
}

/** 上传资料 PDF：先取有时效的上传链接，再由浏览器把文件直接传给服务器，返回登记资料时要用的 uploadId */
export async function uploadMaterialFile(file: File, onProgress?: (ratio: number) => void): Promise<string> {
  const ticket = await api<{ uploadId: string; url: string; headers: Record<string, string> }>('prepareUpload', {
    fileName: file.name,
    size: file.size,
    contentType: file.type || 'application/pdf',
  })
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', ticket.url)
    for (const [k, v] of Object.entries(ticket.headers || {})) if (v) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError('UPLOAD_FAILED', `上传失败（${xhr.status}）`)))
    xhr.onerror = () => reject(new ApiError('UPLOAD_FAILED', '上传失败，请检查网络后重试'))
    xhr.send(file)
  })
  return ticket.uploadId
}
