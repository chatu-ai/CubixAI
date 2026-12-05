'use strict'

/** 测试用的内存数据库，接口同云函数里的 store（cloudbase.js createStore） */
function memoryStore(seed = {}) {
  const data = {}
  let n = 0
  for (const [coll, rows] of Object.entries(seed)) data[coll] = rows.map((r) => ({ ...r }))
  const rows = (coll) => (data[coll] ||= [])
  const matches = (doc, where) => Object.entries(where).every(([k, v]) => doc[k] === v)
  return {
    data,
    async list(coll) {
      return rows(coll).map((r) => ({ ...r }))
    },
    async filter(coll, where) {
      return rows(coll).filter((d) => matches(d, where)).map((r) => ({ ...r }))
    },
    async get(coll, id) {
      const r = rows(coll).find((d) => d._id === id)
      return r ? { ...r } : null
    },
    async find(coll, where) {
      const r = rows(coll).find((d) => matches(d, where))
      return r ? { ...r } : null
    },
    async add(coll, doc) {
      const _id = `id${++n}`
      rows(coll).push({ ...doc, _id })
      return _id
    },
    async update(coll, id, patch) {
      Object.assign(rows(coll).find((d) => d._id === id), patch)
    },
    async remove(coll, id) {
      data[coll] = rows(coll).filter((d) => d._id !== id)
    },
  }
}

module.exports = { memoryStore }
