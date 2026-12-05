/**
 * 云函数 cms-admin：后台（/mgr）的所有读写都经过这里。业务逻辑见 lib.js。
 *
 * 云函数环境变量（CloudBase 控制台 → 云函数 → cms-admin → 函数配置）：
 *   GITHUB_TOKEN     GitHub 细粒度令牌，只授予本仓库 Actions 读写权限，用于「发布网站」触发重新构建
 *   GITHUB_REPO      仓库，默认 chatu-ai/CubixAI
 *   GITHUB_WORKFLOW  工作流文件名，默认 ci.yml
 *   GITHUB_REF       构建的分支，默认 main
 */

'use strict'

const tcb = require('@cloudbase/node-sdk')
const { CmsError, createHandler, extractEmail } = require('./lib')

const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV })
const db = app.database()

const GITHUB_REPO = process.env.GITHUB_REPO || 'chatu-ai/CubixAI'
const GITHUB_WORKFLOW = process.env.GITHUB_WORKFLOW || 'ci.yml'
const GITHUB_REF = process.env.GITHUB_REF || 'main'

const store = {
  async list(coll) {
    const all = []
    // 服务端单次最多取 1000 条
    for (let skip = 0; ; skip += 1000) {
      const { data } = await db.collection(coll).skip(skip).limit(1000).get()
      all.push(...data)
      if (data.length < 1000) return all
    }
  },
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

async function getCaller() {
  const auth = app.auth()
  const { uid, isAnonymous } = auth.getUserInfo()
  if (!uid) return null
  let email = ''
  try {
    const res = await auth.getEndUserInfo(uid)
    email = extractEmail(res && res.userInfo)
  } catch (e) {
    console.warn('getEndUserInfo failed', e && e.message)
  }
  return { uid, email, isAnonymous }
}

async function uploadImage({ path, buffer }) {
  const { fileID } = await app.uploadFile({ cloudPath: path, fileContent: buffer })
  const { fileList } = await app.getTempFileURL({ fileList: [{ fileID, maxAge: 3600 }] })
  const url = fileList && fileList[0] && fileList[0].tempFileURL
  if (!url) throw new Error('获取图片地址失败')
  // cms/images/ 在存储权限里设为所有人可读，去掉临时签名参数即为长期地址
  return url.split('?')[0]
}

async function github(path, init = {}) {
  const token = process.env.GITHUB_TOKEN
  if (!token) {
    throw new CmsError('NOT_CONFIGURED', '云函数未配置 GITHUB_TOKEN，暂时无法发布网站')
  }
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'cubixai-cms',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

async function dispatchBuild() {
  await github(`/actions/workflows/${GITHUB_WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: GITHUB_REF }),
  })
}

async function listBuilds() {
  const data = await github(`/actions/workflows/${GITHUB_WORKFLOW}/runs?per_page=5&branch=${encodeURIComponent(GITHUB_REF)}`)
  return (data.workflow_runs || []).map((r) => ({
    status: r.status,
    conclusion: r.conclusion,
    event: r.event,
    createdAt: r.created_at,
    url: r.html_url,
  }))
}

const handle = createHandler({ store, getCaller, uploadImage, dispatchBuild, listBuilds })

exports.main = async (event) => handle(event || {})
