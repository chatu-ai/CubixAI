#!/usr/bin/env node
/**
 * 软积木资料中心与网站后台：一个 Node 服务（Node 22.13 以上），数据存 SQLite 和本地文件。
 *   node index.js           启动服务（配置见 src/config.js 和 deploy/cubixai-cms.env.example）
 *   node index.js backup    立即备份一次数据库
 */

'use strict'

const path = require('node:path')
const { loadConfig } = require('./src/config')
const { createCms, backupDatabase } = require('./src/app')

async function main() {
  const config = loadConfig()
  const cms = createCms(config)

  if (process.argv[2] === 'backup') {
    console.log(`已备份到 ${backupDatabase(cms.store, config)}`)
    cms.store.close()
    return
  }

  await cms.bootstrap(path.join(__dirname, 'seed', 'cases.json'))

  cms.server.listen(config.port, config.host, () => {
    console.log(`[cms] 已启动 http://${config.host}:${config.port}（对外地址 ${config.siteUrl}，数据目录 ${config.dataDir}）`)
  })

  // 每天维护一次：启动 10 分钟后第一次，之后每 24 小时
  setTimeout(() => {
    cms.daily()
    setInterval(() => cms.daily(), 24 * 3600 * 1000).unref()
  }, 10 * 60 * 1000).unref()

  const stop = () => {
    cms.server.close(() => {
      cms.store.close()
      process.exit(0)
    })
    setTimeout(() => process.exit(0), 5000).unref()
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
