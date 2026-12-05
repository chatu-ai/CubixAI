/**
 * 服务配置，全部来自环境变量（服务器上写在 /etc/cubixai-cms.env，见 deploy/cubixai-cms.env.example）。
 */

'use strict'

const path = require('node:path')

const list = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.CMS_DATA_DIR || path.join(__dirname, '..', 'data'))
  const siteUrl = String(env.SITE_URL || 'http://localhost:8787').replace(/\/+$/, '')
  return {
    port: Number(env.PORT || 8787),
    host: env.HOST || '127.0.0.1',
    siteUrl,
    dataDir,
    staticDir: env.CMS_STATIC_DIR ? path.resolve(env.CMS_STATIC_DIR) : path.join(__dirname, '..', 'public'),
    // 签名临时文件链接、验证码摘要用的密钥；不配置时首次启动在数据目录里生成一个
    secret: env.CMS_SECRET || '',
    secureCookie: env.CMS_SECURE_COOKIE ? env.CMS_SECURE_COOKIE === 'true' : siteUrl.startsWith('https://'),
    // 允许调用接口的网页来源（防跨站请求）；默认只有 SITE_URL 自己
    allowedOrigins: [siteUrl, ...list(env.CMS_ALLOWED_ORIGINS)],
    bootstrapAdmins: list(env.CMS_BOOTSTRAP_ADMINS).map((e) => e.toLowerCase()),
    notifyEmails: list(env.NOTIFY_EMAILS),
    smtp: {
      host: env.SMTP_HOST || '',
      port: Number(env.SMTP_PORT || 465),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.SMTP_FROM || '',
    },
    github: {
      token: env.GITHUB_TOKEN || '',
      repo: env.GITHUB_REPO || 'chatu-ai/CubixAI',
      workflow: env.GITHUB_WORKFLOW || 'ci.yml',
      ref: env.GITHUB_REF || 'main',
    },
    // 经 Nginx 转发时信任 X-Forwarded-For（取访客 IP 做频率限制）；服务只监听 127.0.0.1 时才安全
    trustProxy: env.CMS_TRUST_PROXY ? env.CMS_TRUST_PROXY === 'true' : true,
  }
}

module.exports = { loadConfig }
