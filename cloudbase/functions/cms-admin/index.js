/**
 * 云函数 cms-admin：后台（/mgr）的所有读写都经过这里。业务逻辑见 lib.js（文章、案例、人员、发布）和 materials.js（资料中心）。
 *
 * 云函数环境变量（CloudBase 控制台 → 云函数 → cms-admin → 函数配置）：
 *   GITHUB_TOKEN     GitHub 细粒度令牌，只授予本仓库 Actions 读写权限，用于「发布网站」触发重新构建
 *   GITHUB_REPO      仓库，默认 chatu-ai/CubixAI
 *   GITHUB_WORKFLOW  工作流文件名，默认 ci.yml
 *   GITHUB_REF       构建的分支，默认 main
 *   邮件通知（可选）见 notify.js
 */

'use strict'

const tcb = require('@cloudbase/node-sdk')
const { CmsError, createHandler } = require('./lib')
const { createStore, getCallerFrom } = require('./cloudbase')
const { notify } = require('./notify')

const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV })

const GITHUB_REPO = process.env.GITHUB_REPO || 'chatu-ai/CubixAI'
const GITHUB_WORKFLOW = process.env.GITHUB_WORKFLOW || 'ci.yml'
const GITHUB_REF = process.env.GITHUB_REF || 'main'

async function tempUrl(fileID, seconds) {
  const { fileList } = await app.getTempFileURL({ fileList: [{ fileID, maxAge: seconds }] })
  const url = fileList && fileList[0] && fileList[0].tempFileURL
  if (!url) throw new Error('获取文件地址失败')
  return url
}

async function uploadImage({ path, buffer }) {
  const { fileID } = await app.uploadFile({ cloudPath: path, fileContent: buffer })
  // cms/images/ 的图片官网直接引用，去掉临时签名参数即为长期地址（存储权限见 cloudbase/storage-rules.json）
  return (await tempUrl(fileID, 3600)).split('?')[0]
}

const files = {
  /** 生成直传凭证：网页用 PUT 把文件传到 url，带上 headers */
  async prepareUpload(path) {
    const res = await app.getUploadMetadata({ cloudPath: path })
    const { url, token, authorization, fileId, cosFileId } = (res && res.data) || {}
    if (!url) throw new Error('获取上传凭证失败')
    return {
      url,
      fileID: fileId,
      headers: { Authorization: authorization, 'x-cos-security-token': token, 'x-cos-meta-fileid': cosFileId },
    }
  },
  url: tempUrl,
  async remove(fileList) {
    await app.deleteFile({ fileList })
  },
}

async function github(path, init = {}) {
  const token = process.env.GITHUB_TOKEN
  if (!token) throw new CmsError('NOT_CONFIGURED', '云函数未配置 GITHUB_TOKEN，暂时无法发布网站')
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
  await github(`/actions/workflows/${GITHUB_WORKFLOW}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: GITHUB_REF }) })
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

const handle = createHandler({
  store: createStore(app.database()),
  getCaller: () => getCallerFrom(app),
  uploadImage,
  files,
  notify,
  dispatchBuild,
  listBuilds,
})

exports.main = async (event) => handle(event || {})
