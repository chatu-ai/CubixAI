/**
 * 给 PDF 每一页加水印：斜向平铺的半透明文字（访客邮箱、打码手机号、日期等），页脚再加一行授权说明。
 * 只用 PDF 内置字体，水印文字须为 ASCII（见 lib.js watermarkText）。
 */

'use strict'

const { PDFDocument, StandardFonts, degrees, rgb } = require('pdf-lib')

async function watermarkPdf(input, text) {
  const pdf = await PDFDocument.load(input, { ignoreEncryption: true, updateMetadata: false })
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const tile = `${text}`
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize()
    const size = Math.max(10, Math.min(width, height) / 40)
    const textWidth = font.widthOfTextAtSize(tile, size)
    const stepX = textWidth + size * 6
    const stepY = size * 9
    // 旋转 30° 平铺，范围放大到对角线，保证旋转后铺满整页
    const diag = Math.hypot(width, height)
    for (let y = -diag / 2; y < height + diag / 2; y += stepY) {
      const offset = (Math.round(y / stepY) % 2) * (stepX / 2)
      for (let x = -diag / 2 - offset; x < width + diag / 2; x += stepX) {
        page.drawText(tile, { x, y, size, font, color: rgb(0.45, 0.45, 0.45), opacity: 0.13, rotate: degrees(30) })
      }
    }
    const footer = `CubixAI  Licensed to ${text}  Do not distribute`
    const footerSize = Math.max(6, size * 0.6)
    page.drawText(footer, { x: 12, y: 8, size: footerSize, font, color: rgb(0.4, 0.4, 0.4), opacity: 0.6 })
  }
  pdf.setProducer('CubixAI')
  return Buffer.from(await pdf.save())
}

module.exports = { watermarkPdf }
