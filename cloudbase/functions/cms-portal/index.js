/**
 * 云函数 cms-portal：官网资料中心（/resources）调用。业务逻辑见 lib.js，水印见 watermark.js。
 * 访客先匿名登录（看公开目录），用邮箱验证码登录后可登记、查看更多目录、申请下载。
 * 邮件通知的环境变量见 notify.js（可选）。
 */

'use strict'

const tcb = require('@cloudbase/node-sdk')
const { cleanupDerived, createPortalHandler } = require('./lib')
const { watermarkPdf } = require('./watermark')
const { notify } = require('./notify')
const { createStore, getCallerFrom } = require('./cloudbase')

const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV })

const files = {
  async read(fileID) {
    const { fileContent } = await app.downloadFile({ fileID })
    return Buffer.isBuffer(fileContent) ? fileContent : Buffer.from(fileContent)
  },
  async write(path, buffer) {
    const { fileID } = await app.uploadFile({ cloudPath: path, fileContent: buffer })
    return fileID
  },
  async url(fileID, seconds) {
    const { fileList } = await app.getTempFileURL({ fileList: [{ fileID, maxAge: seconds }] })
    const url = fileList && fileList[0] && fileList[0].tempFileURL
    if (!url) throw new Error('获取文件链接失败')
    return url
  },
  async remove(fileList) {
    await app.deleteFile({ fileList })
  },
}

const store = createStore(app.database())

const handle = createPortalHandler({
  store,
  getCaller: () => getCallerFrom(app),
  files,
  watermark: watermarkPdf,
  notify,
})

exports.main = async (event) => {
  // 定时触发器（cloudbaserc.json 里的 cleanup，每天一次）
  if (event && event.Type === 'Timer') return cleanupDerived({ store, files })
  return handle(event || {})
}
