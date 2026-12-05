/**
 * CloudBase 数据库读写与调用者身份（cms-admin、cms-portal 各带一份同样的文件）。
 */

'use strict'

function createStore(db) {
  const all = async (query) => {
    const rows = []
    // 服务端单次最多取 1000 条
    for (let skip = 0; ; skip += 1000) {
      const { data } = await query.skip(skip).limit(1000).get()
      rows.push(...data)
      if (data.length < 1000) return rows
    }
  }
  return {
    list: (coll) => all(db.collection(coll)),
    filter: (coll, where) => all(db.collection(coll).where(where)),
    async get(coll, id) {
      if (!id) return null
      const { data } = await db.collection(coll).doc(String(id)).get()
      return (data && data[0]) || null
    },
    async find(coll, where) {
      const { data } = await db.collection(coll).where(where).limit(1).get()
      return data[0] || null
    },
    async add(coll, doc) {
      const res = await db.collection(coll).add(doc)
      return res.id
    },
    async update(coll, id, patch) {
      await db.collection(coll).doc(String(id)).update(patch)
    },
    async remove(coll, id) {
      await db.collection(coll).doc(String(id)).remove()
    },
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 从 CloudBase 用户信息里取邮箱（不同版本的字段名略有不同） */
function extractEmail(userInfo) {
  if (!userInfo || typeof userInfo !== 'object') return ''
  for (const c of [userInfo.email, userInfo.emailAddress, userInfo.userInfo && userInfo.userInfo.email]) {
    if (typeof c === 'string' && EMAIL_RE.test(c.trim())) return c.trim().toLowerCase()
  }
  return ''
}

/** 调用云函数的用户：uid、是否匿名、邮箱 */
async function getCallerFrom(app) {
  const auth = app.auth()
  const { uid, isAnonymous } = auth.getUserInfo()
  if (!uid) return null
  let email = ''
  if (!isAnonymous) {
    try {
      const res = await auth.getEndUserInfo(uid)
      email = extractEmail(res && res.userInfo)
    } catch (e) {
      console.warn('getEndUserInfo failed', e && e.message)
    }
  }
  return { uid, email, isAnonymous }
}

module.exports = { createStore, extractEmail, getCallerFrom }
