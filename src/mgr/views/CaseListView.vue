<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getImageUrl } from '@/utils/image'
import { api } from '../cloudbase'
import { toastError } from '../notice'
import { canEdit } from '../session'
import { CASE_CATEGORY_LABEL, formatTime, type CaseRecord } from '../types'

const rows = ref<CaseRecord[]>([])
const loading = ref(true)

const imageSrc = (image: string) => (!image ? '' : /^https:\/\//.test(image) ? image : getImageUrl(image))

onMounted(async () => {
  try {
    rows.value = await api<CaseRecord[]>('listCases')
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-3 mb-6">
      <h1 class="text-xl font-semibold">客户案例</h1>
      <RouterLink v-if="canEdit" to="/cases/new" class="admin-btn-primary ml-auto">新建案例</RouterLink>
    </div>

    <div v-if="!loading && !rows.length" class="admin-card p-6 text-sm text-ink-secondary leading-relaxed mb-6">
      后台还没有案例，官网目前显示的是网站内置的案例。可以让开发运行一次导入脚本（<code>npm run cms:seed</code>），把内置案例导入后台再修改；
      后台一旦有案例，官网就改为显示后台里状态为「展示」的案例。
    </div>

    <div class="admin-card overflow-x-auto">
      <table class="admin-table">
        <thead>
          <tr>
            <th>排序</th>
            <th>案例</th>
            <th>分类</th>
            <th>状态</th>
            <th>最后修改</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="loading"><td colspan="5" class="text-center text-ink-tertiary">加载中…</td></tr>
          <tr v-for="c in rows" :key="c._id" class="hover:bg-surface-base">
            <td class="text-ink-secondary">{{ c.order }}</td>
            <td>
              <RouterLink :to="`/cases/${c._id}`" class="flex items-center gap-3 group">
                <img v-if="c.image" :src="imageSrc(c.image)" alt="" class="w-14 h-10 rounded object-cover border border-line" />
                <span>
                  <span class="font-medium group-hover:text-brand-deep">{{ c.title || c.client }}</span>
                  <span class="block text-xs text-ink-tertiary">{{ c.client }} · 编号 {{ c.caseId }}</span>
                </span>
              </RouterLink>
            </td>
            <td class="whitespace-nowrap">{{ CASE_CATEGORY_LABEL[c.category] || c.category }}</td>
            <td>
              <span class="px-2 py-0.5 rounded-full text-xs whitespace-nowrap" :class="c.status === 'published' ? 'bg-brand-soft text-brand-deep' : 'bg-surface-muted text-ink-secondary'">
                {{ c.status === 'published' ? '展示' : '隐藏' }}
              </span>
            </td>
            <td class="text-xs text-ink-secondary whitespace-nowrap">{{ formatTime(c.updatedAt) }}<br />{{ c.updatedBy }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="admin-hint mt-3">排序数字小的排在前面。后台只维护中文；已有案例的英日韩译文仍在网站代码里，新增案例在外语版本中显示中文。</p>
  </div>
</template>
