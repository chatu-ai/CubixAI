/**
 * 发邮件：登录验证码（必需）和审核通知（配置了 NOTIFY_EMAILS 才通知后台人员）。
 * SMTP 配置见 config.js（SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASS、SMTP_FROM）。
 * 没配 SMTP_HOST 时不发信，验证码打印到服务日志（只适合本地开发）。
 */

'use strict'

function createMailer(config, { transport } = {}) {
  let t = transport || null
  function getTransport() {
    if (t) return t
    if (!config.smtp.host) return null
    const nodemailer = require('nodemailer')
    t = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
    })
    return t
  }

  async function sendMail(to, subject, text) {
    const list = (Array.isArray(to) ? to : [to]).filter(Boolean)
    if (!list.length) return false
    const tr = getTransport()
    if (!tr) {
      console.log(`[mail] 未配置 SMTP，未发送：${list.join(',')} ${subject}\n${text}`)
      return false
    }
    await tr.sendMail({ from: config.smtp.from || config.smtp.user, to: list.join(','), subject, text })
    return true
  }

  const site = config.siteUrl

  const TEMPLATES = {
    loginCode: (p) => [
      p.email,
      `【软积木】登录验证码 ${p.code}`,
      `您的登录验证码是 ${p.code}，${p.minutes} 分钟内有效。\n\n如果不是您本人操作，请忽略这封邮件。`,
    ],
    visitorRegistered: (p) => [
      config.notifyEmails,
      `【资料中心】新访客登记：${p.company} ${p.name}`,
      `${p.company} 的 ${p.name}（${p.email}，${p.phone}）登记了资料中心，等待审核。\n\n审核：${site}/mgr/#/visitors`,
    ],
    downloadRequested: (p) => [
      config.notifyEmails,
      `【资料中心】下载申请：${p.materialTitle}`,
      `${p.company}（${p.email}）申请下载「${p.materialTitle}」。\n用途：${p.reason || '未填写'}\n\n审核：${site}/mgr/#/downloads`,
    ],
    visitorApproved: (p) => [
      p.email,
      '【软积木】资料中心访问申请已通过',
      `您好，您的资料中心访问申请已通过审核${p.expiresAt ? `，有效期至 ${p.expiresAt.slice(0, 10)}` : ''}。\n\n查看资料：${site}/`,
    ],
    downloadApproved: (p) => [
      p.email,
      `【软积木】下载申请已通过：${p.materialTitle}`,
      `您好，您申请下载的「${p.materialTitle}」已通过审核${p.expiresAt ? `，请在 ${p.expiresAt.slice(0, 10)} 前下载` : ''}。\n\n前往下载（资料中心 → 我的申请）：${site}/`,
    ],
  }

  /** 按模板发信；kind 不认识时什么都不做 */
  async function notify(kind, payload) {
    const template = TEMPLATES[kind]
    if (!template) return false
    const [to, subject, text] = template(payload)
    return sendMail(to, subject, text)
  }

  return { notify, sendMail, get configured() {
    return Boolean(t || config.smtp.host)
  } }
}

module.exports = { createMailer }
