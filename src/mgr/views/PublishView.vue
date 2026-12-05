<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit, isAdmin } from '../session'
import { formatTime, type AuditEntry, type Build } from '../types'

const builds = ref<Build[]>([])
const audit = ref<AuditEntry[]>([])
const busy = ref(false)
const statusError = ref('')
let timer: ReturnType<typeof setInterval> | undefined

const ACTION_LABEL: Record<string, string> = {
  saveArticle: '保存文章',
  deleteArticle: '删除文章',
  saveCase: '保存案例',
  deleteCase: '删除案例',
  uploadImage: '上传图片',
  publish: '发布网站',
  saveAdmin: '设置人员',
  deleteAdmin: '移除人员',
  saveFolder: '保存资料目录',
  deleteFolder: '删除资料目录',
  saveMaterial: '保存资料',
  deleteMaterial: '删除资料',
  reviewVisitor: '审核访客',
  reviewDownload: '审核下载申请',
}

function describe(b: Build) {
  if (b.status !== 'completed') return { text: b.status === 'queued' ? '排队中' : '进行中', cls: 'bg-amber-50 text-amber-700' }
  if (b.conclusion === 'success') return { text: '成功', cls: 'bg-brand-soft text-brand-deep' }
  return { text: '失败', cls: 'bg-red-50 text-red-700' }
}

async function refresh() {
  try {
    builds.value = await api<Build[]>('publishStatus')
    statusError.value = ''
  } catch (e) {
    statusError.value = (e as Error).message
  }
}

async function publish() {
  if (!window.confirm('确定发布吗？将用后台当前已发布的文章和展示的案例重新生成官网，约需 3～5 分钟。')) return
  busy.value = true
  try {
    await api('publish')
    toast('已开始发布，几分钟后官网更新')
    setTimeout(refresh, 4000)
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  await refresh()
  timer = setInterval(refresh, 15000)
  if (isAdmin.value) {
    try {
      audit.value = await api<AuditEntry[]>('listAudit')
    } catch (e) {
      toastError(e)
    }
  }
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="space-y-6">
    <div class="admin-card p-6">
      <h1 class="text-xl font-semibold">发布网站</h1>
      <p class="mt-2 text-sm text-ink-secondary leading-relaxed">
        后台里保存的修改不会马上出现在官网上。点「发布」后会重新生成并上传官网（约 3～5 分钟），文章和案例以发布那一刻后台的内容为准。
      </p>
      <button v-if="canEdit" type="button" class="admin-btn-primary mt-4" :disabled="busy" @click="publish">
        {{ busy ? '提交中…' : '发布到官网' }}
      </button>
      <p v-else class="mt-4 text-sm text-ink-tertiary">「只读」权限不能发布。</p>
    </div>

    <div class="admin-card overflow-x-auto">
      <div class="px-4 py-3 font-medium">最近的构建</div>
      <p v-if="statusError" class="px-4 pb-4 text-sm text-red-600">{{ statusError }}</p>
      <table v-else class="admin-table">
        <thead>
          <tr><th>开始时间</th><th>触发方式</th><th>状态</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-if="!builds.length"><td colspan="4" class="text-center text-ink-tertiary">暂无记录</td></tr>
          <tr v-for="b in builds" :key="b.url">
            <td class="whitespace-nowrap">{{ formatTime(b.createdAt) }}</td>
            <td>{{ b.event === 'workflow_dispatch' ? '后台发布' : '代码更新' }}</td>
            <td><span class="px-2 py-0.5 rounded-full text-xs" :class="describe(b).cls">{{ describe(b).text }}</span></td>
            <td><a :href="b.url" target="_blank" rel="noopener" class="text-brand-deep text-xs hover:underline">详情</a></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="isAdmin" class="admin-card overflow-x-auto">
      <div class="px-4 py-3 font-medium">操作记录（最近 200 条）</div>
      <table class="admin-table">
        <thead>
          <tr><th>时间</th><th>人员</th><th>操作</th><th>对象</th></tr>
        </thead>
        <tbody>
          <tr v-if="!audit.length"><td colspan="4" class="text-center text-ink-tertiary">暂无记录</td></tr>
          <tr v-for="a in audit" :key="a._id">
            <td class="whitespace-nowrap">{{ formatTime(a.at) }}</td>
            <td>{{ a.email }}</td>
            <td class="whitespace-nowrap">{{ ACTION_LABEL[a.action] || a.action }}</td>
            <td class="text-ink-secondary">{{ a.target }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
