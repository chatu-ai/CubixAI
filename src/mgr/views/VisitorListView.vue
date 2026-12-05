<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit } from '../session'
import { VISITOR_STATUS_LABEL, daysFromToday, formatTime, type AccessRecord, type Folder, type Visitor, type VisitorStatus } from '../types'

const filter = ref<VisitorStatus | ''>('pending')
const rows = ref<Visitor[]>([])
const folders = ref<Folder[]>([])
const loading = ref(true)
const selected = ref<Visitor | null>(null)
const logs = ref<AccessRecord[]>([])
const busy = ref(false)
const keyword = ref('')

const approvedFolders = computed(() => folders.value.filter((f) => f.visibility === 'approved'))
const review = ref({ decision: 'approve', scope: 'all' as 'all' | 'some', folderIds: [] as string[], expiresOn: '', note: '' })

const shown = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  return k ? rows.value.filter((v) => `${v.company} ${v.name} ${v.email} ${v.phone}`.toLowerCase().includes(k)) : rows.value
})

async function load() {
  loading.value = true
  try {
    rows.value = await api<Visitor[]>('listVisitors', filter.value ? { status: filter.value } : {})
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
}
watch(filter, load)
onMounted(async () => {
  try {
    folders.value = await api<Folder[]>('listFolders')
  } catch (e) {
    toastError(e)
  }
  await load()
})

async function open(v: Visitor) {
  selected.value = v
  review.value = {
    decision: v.status === 'pending' ? 'approve' : { approved: 'approve', rejected: 'reject', disabled: 'disable', pending: 'pending' }[v.status],
    scope: v.folderIds?.length ? 'some' : 'all',
    folderIds: [...(v.folderIds ?? [])],
    expiresOn: v.expiresAt ? v.expiresAt.slice(0, 10) : v.status === 'pending' ? daysFromToday(365) : '',
    note: v.note ?? '',
  }
  logs.value = []
  try {
    logs.value = (await api<AccessRecord[]>('listAccessLog', { visitorId: v._id })).slice(0, 30)
  } catch {
    // 访问记录读不到不影响审核
  }
}

async function submit() {
  if (!selected.value) return
  const r = review.value
  if (r.decision === 'approve' && r.scope === 'some' && !r.folderIds.length) return toastError('请至少选择一个目录，或选「全部审核目录」')
  busy.value = true
  try {
    await api('reviewVisitor', {
      id: selected.value._id,
      review: { decision: r.decision, folderIds: r.scope === 'some' ? r.folderIds : [], expiresOn: r.expiresOn, note: r.note },
    })
    toast('已保存审核结果')
    selected.value = null
    await load()
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

const STATUS_CLASS: Record<VisitorStatus, string> = {
  pending: 'bg-amber-50 text-amber-700',
  approved: 'bg-brand-soft text-brand-deep',
  rejected: 'bg-red-50 text-red-700',
  disabled: 'bg-surface-muted text-ink-secondary',
}
const tabs: { value: VisitorStatus | ''; label: string }[] = [
  { value: 'pending', label: '待审核' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '未通过' },
  { value: 'disabled', label: '已停用' },
  { value: '', label: '全部' },
]
const folderName = (id: string) => folders.value.find((f) => f._id === id)?.name ?? '（已删除的目录）'
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-3 mb-2">
      <h1 class="text-xl font-semibold">访客审核</h1>
      <input v-model="keyword" class="admin-input max-w-xs ml-auto" placeholder="搜索公司、姓名、邮箱、电话" />
    </div>
    <p class="mb-6 text-sm text-ink-secondary">访客在资料中心用邮箱登录并登记后出现在这里。登记后即可看「登录可看」的目录；审核通过后才能看「审核后可看」的目录。</p>

    <div class="flex gap-1 mb-4 overflow-x-auto">
      <button
        v-for="t in tabs"
        :key="t.value"
        type="button"
        class="px-3 py-1.5 rounded-lg text-sm whitespace-nowrap"
        :class="filter === t.value ? 'bg-white border border-line shadow-card font-medium' : 'text-ink-secondary hover:bg-white/60'"
        @click="filter = t.value"
      >
        {{ t.label }}
      </button>
    </div>

    <div class="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-6 items-start">
      <div class="admin-card overflow-x-auto">
        <table class="admin-table">
          <thead>
            <tr><th>公司 / 姓名</th><th>联系方式</th><th>状态</th><th>登记时间</th></tr>
          </thead>
          <tbody>
            <tr v-if="loading"><td colspan="4" class="text-center text-ink-tertiary">加载中…</td></tr>
            <tr v-else-if="!shown.length"><td colspan="4" class="text-center text-ink-tertiary">没有访客</td></tr>
            <tr v-for="v in shown" :key="v._id" class="cursor-pointer hover:bg-surface-base" :class="{ 'bg-brand-soft/40': selected?._id === v._id }" @click="open(v)">
              <td>
                <div class="font-medium">{{ v.company }}</div>
                <div class="text-xs text-ink-tertiary">{{ v.name }}<template v-if="v.title"> · {{ v.title }}</template></div>
              </td>
              <td class="text-xs">{{ v.email }}<br />{{ v.phone }}</td>
              <td>
                <span class="px-2 py-0.5 rounded-full text-xs whitespace-nowrap" :class="STATUS_CLASS[v.status]">{{ VISITOR_STATUS_LABEL[v.status] }}</span>
                <div v-if="v.status === 'approved' && v.expiresAt" class="text-xs text-ink-tertiary mt-1">至 {{ v.expiresAt.slice(0, 10) }}</div>
              </td>
              <td class="text-xs text-ink-secondary whitespace-nowrap">{{ formatTime(v.createdAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <aside v-if="selected" class="admin-card p-5 space-y-4 xl:sticky xl:top-20">
        <div>
          <div class="font-semibold">{{ selected.company }}</div>
          <div class="text-sm text-ink-secondary">{{ selected.name }}<template v-if="selected.title"> · {{ selected.title }}</template></div>
          <div class="text-sm mt-2">{{ selected.email }}</div>
          <div class="text-sm">{{ selected.phone }}</div>
          <div v-if="selected.reviewedBy" class="text-xs text-ink-tertiary mt-2">上次审核：{{ formatTime(selected.reviewedAt) }} {{ selected.reviewedBy }}</div>
          <div v-if="selected.status === 'approved'" class="text-xs text-ink-tertiary mt-1">
            可看：{{ selected.folderIds?.length ? selected.folderIds.map(folderName).join('、') : '全部审核目录' }}
          </div>
        </div>

        <form v-if="canEdit" class="space-y-4 border-t border-line pt-4" @submit.prevent="submit">
          <fieldset>
            <legend class="admin-label">审核结果</legend>
            <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <label class="flex items-center gap-1.5"><input v-model="review.decision" type="radio" value="approve" class="accent-brand-deep" />通过</label>
              <label class="flex items-center gap-1.5"><input v-model="review.decision" type="radio" value="reject" class="accent-brand-deep" />不通过</label>
              <label class="flex items-center gap-1.5"><input v-model="review.decision" type="radio" value="disable" class="accent-brand-deep" />停用</label>
              <label class="flex items-center gap-1.5"><input v-model="review.decision" type="radio" value="pending" class="accent-brand-deep" />改回待审核</label>
            </div>
            <p class="admin-hint">
              不通过：仍可看「登录可看」的目录；停用：只能看公开目录。
            </p>
          </fieldset>

          <template v-if="review.decision === 'approve'">
            <fieldset>
              <legend class="admin-label">可看的审核目录</legend>
              <label class="flex items-center gap-1.5 text-sm"><input v-model="review.scope" type="radio" value="all" class="accent-brand-deep" />全部审核目录（含以后新建的）</label>
              <label class="flex items-center gap-1.5 text-sm mt-1"><input v-model="review.scope" type="radio" value="some" class="accent-brand-deep" />只开放以下目录</label>
              <div v-if="review.scope === 'some'" class="mt-2 ml-5 space-y-1">
                <label v-for="f in approvedFolders" :key="f._id" class="flex items-center gap-1.5 text-sm">
                  <input v-model="review.folderIds" type="checkbox" :value="f._id" class="accent-brand-deep" />{{ f.name }}
                </label>
                <p v-if="!approvedFolders.length" class="text-xs text-ink-tertiary">还没有「审核后可看」的目录</p>
              </div>
            </fieldset>
            <div>
              <label class="admin-label" for="v-exp">有效期至</label>
              <input id="v-exp" v-model="review.expiresOn" type="date" class="admin-input" />
              <p class="admin-hint">留空表示长期有效。到期后自动失去审核目录的权限。</p>
            </div>
          </template>

          <div>
            <label class="admin-label" for="v-note">备注（仅后台可见）</label>
            <input id="v-note" v-model="review.note" class="admin-input" maxlength="300" />
          </div>
          <div class="flex gap-2 justify-end">
            <button type="button" class="admin-btn-ghost" @click="selected = null">关闭</button>
            <button type="submit" class="admin-btn-primary" :disabled="busy">保存审核结果</button>
          </div>
        </form>
        <p v-else class="text-xs text-ink-tertiary border-t border-line pt-4">「只读」权限不能审核。</p>

        <div class="border-t border-line pt-4">
          <div class="text-sm font-medium mb-2">最近的查看和下载</div>
          <p v-if="!logs.length" class="text-xs text-ink-tertiary">暂无记录</p>
          <ul v-else class="space-y-1 text-xs text-ink-secondary">
            <li v-for="l in logs" :key="l._id">{{ formatTime(l.at) }} {{ l.action === 'download' ? '下载' : '查看' }}「{{ l.materialTitle }}」</li>
          </ul>
        </div>
      </aside>
    </div>
  </div>
</template>
