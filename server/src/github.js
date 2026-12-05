/**
 * 后台「发布网站」：调 GitHub 接口触发官网构建（官网构建时从本服务拉取已发布的文章和案例）。
 * 需要环境变量 GITHUB_TOKEN：细粒度令牌，仓库只选本仓库，权限只给 Actions: Read and write。
 */

'use strict'

const { CmsError } = require('./admin/lib')

function createGithub({ token, repo, workflow, ref }, fetchImpl = globalThis.fetch) {
  async function call(p, init = {}) {
    if (!token) throw new CmsError('NOT_CONFIGURED', '服务器未配置 GITHUB_TOKEN，暂时无法发布网站')
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${p}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'cubixai-cms',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${await res.text()}`)
    return res.status === 204 ? null : res.json()
  }

  return {
    async dispatchBuild() {
      await call(`/actions/workflows/${workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref }) })
    },
    async listBuilds() {
      const data = await call(`/actions/workflows/${workflow}/runs?per_page=5&branch=${encodeURIComponent(ref)}`)
      return (data.workflow_runs || []).map((r) => ({
        status: r.status,
        conclusion: r.conclusion,
        event: r.event,
        createdAt: r.created_at,
        url: r.html_url,
      }))
    },
  }
}

module.exports = { createGithub }
