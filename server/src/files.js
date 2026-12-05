/**
 * 文件存放在服务器数据目录的 files/ 下，按用途分路径：
 *   cms/images/...          后台上传的图片，公开（/uploads/...），官网文章和案例直接引用
 *   materials/original/...  资料原文件，不公开
 *   materials/derived/...   带水印的副本，不公开
 * 不公开的文件只能通过带签名、有时效的链接访问（/files/<路径>?exp=&sig=），签名用服务密钥算出，
 * 链接过期或被改动就失效。后台上传资料也用签名链接（PUT /upload/<路径>），由浏览器直接传给服务器。
 */

'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')

const PUBLIC_PREFIX = 'cms/images/'
const SAFE_PATH = /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\/[a-z0-9_-]+\.[a-z0-9]+$/i

function isSafePath(p) {
  return typeof p === 'string' && p.length < 300 && SAFE_PATH.test(p)
}

function createFiles({ root, secret, siteUrl, now = () => Date.now() }) {
  const abs = (p) => {
    if (!isSafePath(p)) throw new Error(`文件路径不合法：${p}`)
    return path.join(root, p)
  }
  const sign = (...parts) => crypto.createHmac('sha256', secret).update(parts.join('\n')).digest('base64url')
  const sameSig = (a, b) => {
    const x = Buffer.from(String(a || ''))
    const y = Buffer.from(String(b || ''))
    return x.length === y.length && crypto.timingSafeEqual(x, y)
  }

  async function write(p, buffer) {
    const file = abs(p)
    await fsp.mkdir(path.dirname(file), { recursive: true })
    // 先写临时文件再改名，避免读到写了一半的文件
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`
    await fsp.writeFile(tmp, buffer)
    await fsp.rename(tmp, file)
    return p
  }

  return {
    root,
    isPublic: (p) => isSafePath(p) && p.startsWith(PUBLIC_PREFIX),
    abs,
    read: (p) => fsp.readFile(abs(p)),
    write,
    async exists(p) {
      try {
        return (await fsp.stat(abs(p))).isFile()
      } catch {
        return false
      }
    },
    async remove(list) {
      for (const p of list || []) {
        if (!isSafePath(p)) continue
        await fsp.rm(abs(p), { force: true })
      }
    },
    /** 公开图片的长期地址 */
    publicUrl: (p) => `${siteUrl}/uploads/${p}`,
    /** 有时效的下载链接；options.download 为下载时的文件名，不填则在浏览器里打开 */
    async url(p, seconds, options = {}) {
      abs(p)
      const exp = Math.floor(now() / 1000) + Math.max(1, Math.floor(seconds))
      const name = options.download ? String(options.download).slice(0, 150) : ''
      const sig = sign('get', p, exp, name)
      const qs = new URLSearchParams({ exp: String(exp), sig })
      if (name) qs.set('name', name)
      return `${siteUrl}/files/${p}?${qs}`
    },
    /** 检查下载链接，有效时返回 { path, name } */
    verifyGet(p, query) {
      const exp = Number(query.exp)
      if (!isSafePath(p) || !Number.isFinite(exp) || exp < now() / 1000) return null
      const name = query.name ? String(query.name) : ''
      return sameSig(query.sig, sign('get', p, exp, name)) ? { path: p, name } : null
    },
    /** 后台直传：生成上传链接，最多 maxBytes 字节，30 分钟内有效 */
    async prepareUpload(p, maxBytes) {
      abs(p)
      const exp = Math.floor(now() / 1000) + 30 * 60
      const sig = sign('put', p, exp, maxBytes)
      const qs = new URLSearchParams({ exp: String(exp), max: String(maxBytes), sig })
      return { url: `${siteUrl}/upload/${p}?${qs}`, fileID: p, headers: {} }
    },
    verifyPut(p, query) {
      const exp = Number(query.exp)
      const max = Number(query.max)
      if (!isSafePath(p) || !Number.isFinite(exp) || exp < now() / 1000 || !Number.isFinite(max)) return null
      return sameSig(query.sig, sign('put', p, exp, max)) ? { path: p, maxBytes: max } : null
    },
    /** 把请求体流式写入文件，超过 maxBytes 中止 */
    async receive(p, stream, maxBytes) {
      const file = abs(p)
      await fsp.mkdir(path.dirname(file), { recursive: true })
      const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`
      let size = 0
      try {
        await new Promise((resolve, reject) => {
          const out = fs.createWriteStream(tmp)
          stream.on('data', (chunk) => {
            size += chunk.length
            if (size > maxBytes) {
              stream.destroy()
              out.destroy()
              reject(Object.assign(new Error('文件太大'), { status: 413 }))
            }
          })
          stream.on('error', reject)
          out.on('error', reject)
          out.on('finish', resolve)
          stream.pipe(out)
        })
        await fsp.rename(tmp, file)
        return size
      } catch (e) {
        await fsp.rm(tmp, { force: true })
        throw e
      }
    },
  }
}

module.exports = { createFiles, isSafePath }
