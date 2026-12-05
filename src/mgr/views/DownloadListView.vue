<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit } from '../session'
import { daysFromToday, formatTime, type DownloadRecord } from '../types'

type Status = DownloadRecord['status'] | ''
const filter = ref<Status>('pending')
const rows = ref<DownloadRecord[]>([])
const loading = ref(true)
const busyId = ref('')
// 每条申请的批准有效期，默认 7 天
const expires = ref<Record<string, string>>({})

async function load() {
  loading.value = true
  try {
    rows.value = await api<DownloadRecord[]>('listDownloads', filter.value ? { status: filter.value } : {})
    for (const r of rows.value) expires.value[r._id] ||= daysFromToday(7)
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
}
watch(filter, load)
onMounted(load)

async function decide(r: DownloadRecord, decision: 'approve' | 'reject') {
  let note = ''
  if (decision === 'reject') {
    const input = window.prompt('拒绝原因（会显示给访客，可不填）：')
    if (input === null) return
    note = input
  }
  busyId.value = r._id
  try {
    await api('reviewDownload', { id: r._id, decision, expiresOn: expires.value[r._id], note })
    toast(decision === 'approve' ? '已批准，访客会收到邮件通知' : '已拒绝')
    await load()
  } catch (e) {
    toastError(e)
  } finally {
    busyId.value = ''
  }
}

const tabs: { value: Status; label: string }[] = [
  { value: 'pending', label: '待审核' },
  { value: 'approved', label: '已批准' },
  { value: 'rejected', label: '已拒绝' },
  { value: '', label: '全部' },
]
const STATUS: Record<DownloadRecord['status'], { text: string; cls: string }> = {
  pending: { text: '待审核', cls: 'bg-amber-50 text-amber-700' },
  approved: { text: '已批准', cls: 'bg-brand-soft text-brand-deep' },
  rejected: { text: '已拒绝', cls: 'bg-red-50 text-red-700' },
}
</script>

<template>
  <div>
    <h1 class="text-xl font-semibold mb-2">下载申请</h1>
    <p class="mb-6 text-sm text-ink-secondary">访客在资料中心申请下载后出现在这里。批准后访客在有效期内可下载带其身份水印和申请编号的 PDF。</p>

    <div class="flex gap-1 mb-4">
      <button
        v-for="t in tabs"
        :key="t.value"
        type="button"
        class="px-3 py-1.5 rounded-lg text-sm"
        :class="filter === t.value ? 'bg-white border border-line shadow-card font-medium' : 'text-ink-secondary hover:bg-white/60'"
        @click="filter = t.value"
      >
        {{ t.label }}
      </button>
    </div>

    <div class="admin-card overflow-x-auto">
      <table class="admin-table">
        <thead>
          <tr><th>资料</th><th>申请人</th><th>用途</th><th>申请时间</th><th>状态</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-if="loading"><td colspan="6" class="text-center text-ink-tertiary">加载中…</td></tr>
          <tr v-else-if="!rows.length"><td colspan="6" class="text-center text-ink-tertiary">没有申请</td></tr>
          <tr v-for="r in rows" :key="r._id">
            <td class="font-medium">{{ r.materialTitle }}</td>
            <td class="text-xs">{{ r.company }}<br />{{ r.name }} · {{ r.email }}</td>
            <td class="text-xs text-ink-secondary max-w-[220px]">{{ r.reason || '—' }}</td>
            <td class="text-xs text-ink-secondary whitespace-nowrap">{{ formatTime(r.createdAt) }}</td>
            <td class="whitespace-nowrap">
              <span class="px-2 py-0.5 rounded-full text-xs" :class="STATUS[r.status].cls">{{ STATUS[r.status].text }}</span>
              <div v-if="r.status === 'approved'" class="text-xs text-ink-tertiary mt-1">至 {{ r.expiresAt.slice(0, 10) }} · 已下载 {{ r.downloads || 0 }} 次</div>
              <div v-if="r.reviewedBy" class="text-xs text-ink-tertiary">{{ r.reviewedBy }}</div>
            </td>
            <td class="whitespace-nowrap">
              <div v-if="canEdit && r.status === 'pending'" class="flex items-center gap-2">
                <input v-model="expires[r._id]" type="date" class="admin-input w-36 py-1" aria-label="下载有效期至" />
                <button type="button" class="admin-btn-primary py-1.5" :disabled="busyId === r._id" @click="decide(r, 'approve')">批准</button>
                <button type="button" class="admin-btn-ghost py-1.5" :disabled="busyId === r._id" @click="decide(r, 'reject')">拒绝</button>
              </div>
              <button v-else-if="canEdit && r.status === 'approved'" type="button" class="text-xs text-red-600 hover:underline" @click="decide(r, 'reject')">撤销</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
