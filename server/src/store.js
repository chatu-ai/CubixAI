/**
 * 数据库：一个 SQLite 文件（数据目录下的 cms.db），用 Node 自带的 node:sqlite，不需要另装数据库。
 *
 * 每条记录是一份 JSON，按「集合」分组，接口和业务代码里的 store 一致：
 *   list(coll) filter(coll, where) get(coll, id) find(coll, where) add(coll, doc) update(coll, id, patch) remove(coll, id)
 * 另有 set(coll, id, doc) 按指定编号写入（登录验证码、会话用）。
 * 数据量是几百到几万条的规模，查询在内存里按字段相等过滤即可。
 */

'use strict'

const crypto = require('node:crypto')

function openDatabase(file) {
  // node:sqlite 在 Node 22 上会打印一次「实验性功能」警告，不影响使用
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS docs (
      coll TEXT NOT NULL,
      id   TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (coll, id)
    );
  `)
  return db
}

const matches = (doc, where) => Object.entries(where || {}).every(([k, v]) => doc[k] === v)

function createSqliteStore(db) {
  const q = {
    list: db.prepare('SELECT id, data FROM docs WHERE coll = ? ORDER BY rowid'),
    get: db.prepare('SELECT id, data FROM docs WHERE coll = ? AND id = ?'),
    insert: db.prepare('INSERT INTO docs (coll, id, data) VALUES (?, ?, ?)'),
    upsert: db.prepare('INSERT INTO docs (coll, id, data) VALUES (?, ?, ?) ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data'),
    update: db.prepare('UPDATE docs SET data = ? WHERE coll = ? AND id = ?'),
    remove: db.prepare('DELETE FROM docs WHERE coll = ? AND id = ?'),
  }
  const parse = (row) => ({ ...JSON.parse(row.data), _id: row.id })
  const encode = (doc) => {
    const { _id, ...rest } = doc
    return JSON.stringify(rest)
  }
  const listSync = (coll) => q.list.all(coll).map(parse)

  return {
    db,
    async list(coll) {
      return listSync(coll)
    },
    async filter(coll, where) {
      return listSync(coll).filter((d) => matches(d, where))
    },
    async get(coll, id) {
      if (!id) return null
      const row = q.get.get(coll, String(id))
      return row ? parse(row) : null
    },
    async find(coll, where) {
      return listSync(coll).find((d) => matches(d, where)) || null
    },
    async add(coll, doc) {
      const id = crypto.randomBytes(12).toString('hex')
      q.insert.run(coll, id, encode(doc))
      return id
    },
    async set(coll, id, doc) {
      q.upsert.run(coll, String(id), encode(doc))
    },
    async update(coll, id, patch) {
      const row = q.get.get(coll, String(id))
      if (!row) throw new Error(`${coll}/${id} 不存在`)
      const next = { ...JSON.parse(row.data), ...patch }
      delete next._id
      q.update.run(JSON.stringify(next), coll, String(id))
    },
    async remove(coll, id) {
      q.remove.run(coll, String(id))
    },
    /** 在线备份到一个新文件（服务运行中也能安全执行） */
    backup(file) {
      db.prepare('VACUUM INTO ?').run(file)
    },
    close() {
      db.close()
    },
  }
}

module.exports = { openDatabase, createSqliteStore }
