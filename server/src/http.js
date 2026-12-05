/**
 * 网址和接口：
 *   POST /api/auth/send      { email }          发登录验证码
 *   POST /api/auth/verify    { email, code }    验证并登录（设置 Cookie）
 *   POST /api/auth/logout                       退出
 *   GET  /api/auth/me                           当前登录邮箱
 *   POST /api/admin/<操作>   后台（见 admin/lib.js），需后台人员登录
 *   POST /api/portal/<操作>  资料中心（见 portal/lib.js），未登录也能看公开目录
 *   GET  /api/public/content 官网构建时拉取的已发布文章和案例
 *   GET  /files/<路径>?exp=&sig=    带签名的临时文件链接（水印副本、原文件预览）
 *   PUT  /upload/<路径>?exp=&max=&sig=  后台直传资料文件
 *   GET  /uploads/cms/images/...    后台上传的公开图片
 *   GET  /healthz                   健康检查
 *   其他 GET：前端网页（资料中心在 /，后台在 /mgr/）
 *
 * 防跨站：所有 POST 必须是 JSON，且 Origin 必须是本站（或 CMS_ALLOWED_ORIGINS 里的地址）。
 */

'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { AuthError } = require('./auth')

const SESSION_COOKIE = 'cms_session'
const MAX_JSON_BYTES = 4 * 1024 * 1024

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
}

function parseCookies(header) {
  const out = {}
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
    ...headers,
  })
  res.end(text)
}

async function readJson(req) {
  const type = String(req.headers['content-type'] || '')
  if (!type.startsWith('application/json')) throw new HttpError(415, 'INVALID', '请求格式不正确')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_JSON_BYTES) throw new HttpError(413, 'INVALID', '请求内容太大')
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
    return body
  } catch {
    throw new HttpError(400, 'INVALID', '请求内容不是有效的 JSON')
  }
}

/** 下载时的文件名（含中文）按 RFC 5987 编码 */
function contentDisposition(type, name) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

/**
 * deps: { config, auth, files, adminHandler, portalHandler, publishedContent }
 */
function createApp(deps) {
  const { config, auth, files } = deps

  const clientIp = (req) => {
    if (config.trustProxy) {
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
      if (fwd) return fwd
      if (req.headers['x-real-ip']) return String(req.headers['x-real-ip'])
    }
    return req.socket.remoteAddress || ''
  }

  const sessionCookie = (value, maxAge) =>
    [
      `${SESSION_COOKIE}=${value}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAge}`,
      ...(config.secureCookie ? ['Secure'] : []),
    ].join('; ')

  function checkOrigin(req) {
    const origin = req.headers.origin
    // 没有 Origin 头的（命令行工具等）不是浏览器跨站请求；浏览器的 POST 都会带
    if (origin && !config.allowedOrigins.includes(origin)) throw new HttpError(403, 'FORBIDDEN', '不允许的来源')
  }

  async function getCaller(req) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE]
    const user = await auth.getSession(token)
    return user ? { uid: user.uid, email: user.email, isAnonymous: false } : null
  }

  async function handleApi(req, res, pathname) {
    if (req.method === 'GET' && pathname === '/api/public/content') {
      return sendJson(res, 200, { ok: true, data: await deps.publishedContent() })
    }
    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const caller = await getCaller(req)
      return sendJson(res, 200, { ok: true, data: { email: caller ? caller.email : '' } })
    }
    if (req.method !== 'POST') throw new HttpError(405, 'INVALID', '不支持的请求方式')
    checkOrigin(req)
    const body = await readJson(req)

    if (pathname === '/api/auth/send') {
      await auth.sendLoginCode(body.email, clientIp(req))
      return sendJson(res, 200, { ok: true, data: null })
    }
    if (pathname === '/api/auth/verify') {
      const { token, user, maxAgeSeconds } = await auth.verifyLoginCode(body.email, body.code)
      return sendJson(res, 200, { ok: true, data: { email: user.email } }, { 'Set-Cookie': sessionCookie(token, maxAgeSeconds) })
    }
    if (pathname === '/api/auth/logout') {
      await auth.logout(parseCookies(req.headers.cookie)[SESSION_COOKIE])
      return sendJson(res, 200, { ok: true, data: null }, { 'Set-Cookie': sessionCookie('', 0) })
    }

    const m = pathname.match(/^\/api\/(admin|portal)\/([A-Za-z]+)$/)
    if (!m) throw new HttpError(404, 'NOT_FOUND', '接口不存在')
    const [, area, action] = m
    const caller = await getCaller(req)
    const event = { ...body, action }
    let result
    if (area === 'admin') {
      result = await deps.adminHandler(event, caller)
    } else {
      result = await deps.portalHandler(event, caller || { uid: 'anonymous', email: '', isAnonymous: true })
    }
    const status = result.ok ? 200 : { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, INTERNAL: 500 }[result.code] || 400
    return sendJson(res, status, result)
  }

  async function serveFile(req, res, file, headers) {
    let stat
    try {
      stat = await fsp.stat(file)
      if (!stat.isFile()) throw new Error('not a file')
    } catch {
      throw new HttpError(404, 'NOT_FOUND', '文件不存在')
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Last-Modified': stat.mtime.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    })
    if (req.method === 'HEAD') return res.end()
    await new Promise((resolve, reject) => {
      const s = fs.createReadStream(file)
      s.on('error', reject)
      res.on('close', resolve)
      s.pipe(res)
    })
  }

  /** 前端网页：存在的文件直接返回；其余地址返回对应单页应用的 index.html */
  async function serveStatic(req, res, pathname) {
    const root = config.staticDir
    let rel
    try {
      rel = decodeURIComponent(pathname)
    } catch {
      throw new HttpError(400, 'INVALID', '地址不正确')
    }
    const file = path.join(root, rel)
    if (!file.startsWith(root + path.sep) && file !== root) throw new HttpError(404, 'NOT_FOUND', '页面不存在')
    const isAsset = rel.startsWith('/assets/')
    try {
      const stat = await fsp.stat(file)
      if (stat.isFile()) {
        return await serveFile(req, res, file, {
          // 带内容哈希的构建产物可长期缓存；其他文件每次检查
          'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        })
      }
    } catch {
      // 不存在，按单页应用处理
    }
    if (isAsset || path.extname(rel)) throw new HttpError(404, 'NOT_FOUND', '文件不存在')
    const entry = rel === '/mgr' || rel.startsWith('/mgr/') ? path.join(root, 'mgr', 'index.html') : path.join(root, 'index.html')
    return serveFile(req, res, entry, { 'Cache-Control': 'no-cache' })
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost')
    const pathname = url.pathname
    const query = Object.fromEntries(url.searchParams)

    if (pathname === '/healthz') return sendJson(res, 200, { ok: true })
    if (pathname.startsWith('/api/')) return handleApi(req, res, pathname)

    if (pathname.startsWith('/upload/')) {
      if (req.method !== 'PUT') throw new HttpError(405, 'INVALID', '不支持的请求方式')
      checkOrigin(req)
      const ticket = files.verifyPut(pathname.slice('/upload/'.length), query)
      if (!ticket) throw new HttpError(403, 'FORBIDDEN', '上传链接无效或已过期，请重新选择文件')
      const declared = Number(req.headers['content-length'])
      if (Number.isFinite(declared) && declared > ticket.maxBytes) throw new HttpError(413, 'INVALID', '文件比登记的大小大')
      await files.receive(ticket.path, req, ticket.maxBytes)
      return sendJson(res, 200, { ok: true })
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'INVALID', '不支持的请求方式')

    if (pathname.startsWith('/files/')) {
      const ok = files.verifyGet(pathname.slice('/files/'.length), query)
      if (!ok) throw new HttpError(403, 'FORBIDDEN', '链接已过期，请返回页面重新打开')
      return serveFile(req, res, files.abs(ok.path), {
        'Cache-Control': 'private, no-store',
        'Content-Disposition': contentDisposition(ok.name ? 'attachment' : 'inline', ok.name || 'document.pdf'),
        'X-Robots-Tag': 'noindex',
      })
    }
    if (pathname.startsWith('/uploads/')) {
      const p = pathname.slice('/uploads/'.length)
      if (!files.isPublic(p)) throw new HttpError(404, 'NOT_FOUND', '文件不存在')
      return serveFile(req, res, files.abs(p), {
        'Cache-Control': 'public, max-age=31536000, immutable',
        // 官网（另一个域名）引用这里的图片
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
    }
    return serveStatic(req, res, pathname)
  }

  return async function handler(req, res) {
    try {
      await route(req, res)
    } catch (e) {
      if (res.headersSent) return res.destroy()
      if (e instanceof AuthError) {
        const status = e.code === 'RATE_LIMITED' ? 429 : e.code === 'SEND_FAILED' ? 502 : 400
        return sendJson(res, status, { ok: false, code: e.code, message: e.message })
      }
      if (e instanceof HttpError || e.status) {
        return sendJson(res, e.status || 400, { ok: false, code: e.code || 'INVALID', message: e.message })
      }
      console.error(e)
      sendJson(res, 500, { ok: false, code: 'INTERNAL', message: '服务出错，请稍后再试' })
    }
  }
}

function createServer(deps) {
  return http.createServer(createApp(deps))
}

module.exports = { createApp, createServer, parseCookies, SESSION_COOKIE }
