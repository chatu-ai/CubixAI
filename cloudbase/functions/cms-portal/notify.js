/**
 * 邮件通知（可选）：配置了 SMTP_HOST 等环境变量才发送，没配置时什么都不做。
 *   SMTP_HOST / SMTP_PORT（默认 465）/ SMTP_USER / SMTP_PASS / SMTP_FROM（默认同 SMTP_USER）
 *   NOTIFY_EMAILS  收通知的后台人员邮箱，逗号分隔（新访客登记、新下载申请）
 *   SITE_URL       官网地址，默认 https://www.cubixai.com
 * cms-admin 和 cms-portal 各带一份同样的文件（云函数分别打包）。
 */

'use strict'

const SITE_URL = process.env.SITE_URL || 'https://www.cubixai.com'

let transport = null
function getTransport() {
  if (!process.env.SMTP_HOST) return null
  if (!transport) {
    const nodemailer = require('nodemailer')
    const port = Number(process.env.SMTP_PORT || 465)
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  }
  return transport
}

async function sendMail(to, subject, text) {
  const t = getTransport()
  const list = (Array.isArray(to) ? to : [to]).filter(Boolean)
  if (!t || !list.length) return
  await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: list.join(','), subject, text })
}

const adminEmails = () =>
  String(process.env.NOTIFY_EMAILS || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)

const TEMPLATES = {
  visitorRegistered: (p) => [
    adminEmails(),
    `【资料中心】新访客登记：${p.company} ${p.name}`,
    `${p.company} 的 ${p.name}（${p.email}，${p.phone}）登记了资料中心，等待审核。\n\n审核：${SITE_URL}/mgr/#/visitors`,
  ],
  downloadRequested: (p) => [
    adminEmails(),
    `【资料中心】下载申请：${p.materialTitle}`,
    `${p.company}（${p.email}）申请下载「${p.materialTitle}」。\n用途：${p.reason || '未填写'}\n\n审核：${SITE_URL}/mgr/#/downloads`,
  ],
  visitorApproved: (p) => [
    p.email,
    '【软积木】资料中心访问申请已通过',
    `您好，您的资料中心访问申请已通过审核${p.expiresAt ? `，有效期至 ${p.expiresAt.slice(0, 10)}` : ''}。\n\n查看资料：${SITE_URL}/resources`,
  ],
  downloadApproved: (p) => [
    p.email,
    `【软积木】下载申请已通过：${p.materialTitle}`,
    `您好，您申请下载的「${p.materialTitle}」已通过审核${p.expiresAt ? `，请在 ${p.expiresAt.slice(0, 10)} 前下载` : ''}。\n\n前往下载（资料中心 → 我的申请）：${SITE_URL}/resources`,
  ],
}

async function notify(kind, payload) {
  const template = TEMPLATES[kind]
  if (!template) return
  const [to, subject, text] = template(payload)
  await sendMail(to, subject, text)
}

module.exports = { notify }
