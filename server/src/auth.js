/**
 * 邮箱验证码登录和会话。后台人员和资料中心访客用同一套登录（同一个网站，登录一次两边都有效）。
 *
 *   发验证码：6 位数字，10 分钟有效，同一邮箱 60 秒内只能发一次、每天最多 10 次，同一 IP 每小时最多 20 次
 *   验证：    最多试 5 次，之后要重新获取；数据库里只存验证码的摘要
 *   会话：    登录成功后发一个随机令牌放进 Cookie（HttpOnly），30 天有效；数据库里只存令牌的摘要
 */

'use strict'

const crypto = require('node:crypto')

const CODE_MINUTES = 10
const RESEND_SECONDS = 60
const MAX_PER_DAY = 10
const MAX_ATTEMPTS = 5
const IP_PER_HOUR = 20
const SESSION_DAYS = 30

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

class AuthError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const C = { codes: 'auth_codes', sessions: 'auth_sessions', users: 'auth_users' }

function createAuth({ store, secret, sendCode, now = () => new Date() }) {
  const digest = (...parts) => crypto.createHmac('sha256', secret).update(parts.join('\n')).digest('hex')
  const ipHits = new Map()

  function normalizeEmail(email) {
    const e = String(email || '').trim().toLowerCase()
    if (!EMAIL_RE.test(e) || e.length > 200) throw new AuthError('INVALID', '请输入正确的邮箱')
    return e
  }

  function checkIp(ip) {
    if (!ip) return
    const t = now().getTime()
    const hits = (ipHits.get(ip) || []).filter((x) => t - x < 3600_000)
    if (hits.length >= IP_PER_HOUR) throw new AuthError('RATE_LIMITED', '请求太频繁，请稍后再试')
    hits.push(t)
    ipHits.set(ip, hits)
  }

  return {
    async sendLoginCode(rawEmail, ip) {
      const email = normalizeEmail(rawEmail)
      const t = now()
      const day = t.toISOString().slice(0, 10)
      const prev = await store.get(C.codes, email)
      if (prev && t.getTime() - Date.parse(prev.sentAt) < RESEND_SECONDS * 1000) {
        throw new AuthError('RATE_LIMITED', '验证码已发送，请 60 秒后再试')
      }
      const dayCount = prev && prev.day === day ? prev.dayCount || 0 : 0
      if (dayCount >= MAX_PER_DAY) throw new AuthError('RATE_LIMITED', '今天获取验证码的次数太多，请明天再试')
      checkIp(ip)
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
      await store.set(C.codes, email, {
        hash: digest('code', email, code),
        sentAt: t.toISOString(),
        expiresAt: new Date(t.getTime() + CODE_MINUTES * 60_000).toISOString(),
        attempts: 0,
        day,
        dayCount: dayCount + 1,
      })
      try {
        await sendCode({ email, code, minutes: CODE_MINUTES })
      } catch (e) {
        console.error('[auth] 发送验证码失败', e && e.message)
        // 发送失败不占用 60 秒间隔
        await store.update(C.codes, email, { sentAt: new Date(0).toISOString() })
        throw new AuthError('SEND_FAILED', '验证码发送失败，请稍后再试')
      }
    },

    /** 验证成功返回 { token, user }；token 只在这里出现一次，放进 Cookie */
    async verifyLoginCode(rawEmail, rawCode) {
      const email = normalizeEmail(rawEmail)
      const code = String(rawCode || '').trim()
      const rec = await store.get(C.codes, email)
      const t = now()
      if (!rec || !rec.hash || Date.parse(rec.expiresAt) < t.getTime()) throw new AuthError('VERIFY_FAILED', '验证码已过期，请重新获取')
      if ((rec.attempts || 0) >= MAX_ATTEMPTS) throw new AuthError('VERIFY_FAILED', '验证码错误次数太多，请重新获取')
      const ok = /^\d{6}$/.test(code) && crypto.timingSafeEqual(Buffer.from(digest('code', email, code)), Buffer.from(rec.hash))
      if (!ok) {
        await store.update(C.codes, email, { attempts: (rec.attempts || 0) + 1 })
        throw new AuthError('VERIFY_FAILED', '验证码不正确')
      }
      // 用过即作废（保留发送次数统计）
      await store.update(C.codes, email, { hash: '', attempts: 0 })

      let user = await store.find(C.users, { email })
      if (!user) {
        const id = await store.add(C.users, { email, createdAt: t.toISOString() })
        user = { _id: id, email }
      }
      await store.update(C.users, user._id, { lastLoginAt: t.toISOString() })
      const token = crypto.randomBytes(32).toString('base64url')
      await store.set(C.sessions, digest('session', token), {
        uid: user._id,
        email,
        createdAt: t.toISOString(),
        expiresAt: new Date(t.getTime() + SESSION_DAYS * 86400_000).toISOString(),
      })
      return { token, user: { uid: user._id, email }, maxAgeSeconds: SESSION_DAYS * 86400 }
    },

    /** 由 Cookie 里的令牌找到登录用户；无效或过期返回 null */
    async getSession(token) {
      if (!token || typeof token !== 'string' || token.length > 100) return null
      const s = await store.get(C.sessions, digest('session', token))
      if (!s) return null
      if (Date.parse(s.expiresAt) < now().getTime()) {
        await store.remove(C.sessions, s._id)
        return null
      }
      return { uid: s.uid, email: s.email }
    },

    async logout(token) {
      if (token && typeof token === 'string' && token.length <= 100) await store.remove(C.sessions, digest('session', token))
    },

    /** 清理过期的会话和验证码（每天一次） */
    async cleanup() {
      const t = now().getTime()
      let removed = 0
      for (const s of await store.list(C.sessions)) {
        if (Date.parse(s.expiresAt) < t) {
          await store.remove(C.sessions, s._id)
          removed++
        }
      }
      for (const c of await store.list(C.codes)) {
        if (t - Date.parse(c.sentAt || 0) > 2 * 86400_000) {
          await store.remove(C.codes, c._id)
          removed++
        }
      }
      ipHits.clear()
      return removed
    },
  }
}

module.exports = { createAuth, AuthError, AUTH_COLLECTIONS: C }
