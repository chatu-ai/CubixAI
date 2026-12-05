<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ARTICLE_CATEGORY_LABEL } from '@/data/cms'
import { api } from '../cloudbase'
import { toastError } from '../notice'
import { canEdit } from '../session'
import { formatTime, type Article } from '../types'

const rows = ref<Article[]>([])
const loading = ref(true)
const keyword = ref('')

const filtered = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  return k ? rows.value.filter((a) => `${a.title} ${a.slug}`.toLowerCase().includes(k)) : rows.value
})

onMounted(async () => {
  try {
    rows.value = await api<Article[]>('listArticles')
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
      <h1 class="text-xl font-semibold">AI 洞察文章</h1>
      <input v-model="keyword" class="admin-input max-w-xs ml-auto" placeholder="搜索标题或网址标识" />
      <RouterLink v-if="canEdit" to="/articles/new" class="admin-btn-primary">新建文章</RouterLink>
    </div>

    <div class="admin-card overflow-x-auto">
      <table class="admin-table">
        <thead>
          <tr>
            <th>标题</th>
            <th>栏目</th>
            <th>状态</th>
            <th>发布日期</th>
            <th>最后修改</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="loading"><td colspan="5" class="text-center text-ink-tertiary">加载中…</td></tr>
          <tr v-else-if="!filtered.length"><td colspan="5" class="text-center text-ink-tertiary">还没有文章</td></tr>
          <tr v-for="a in filtered" :key="a._id" class="hover:bg-surface-base">
            <td>
              <RouterLink :to="`/articles/${a._id}`" class="font-medium hover:text-brand-deep">{{ a.title }}</RouterLink>
              <div class="text-xs text-ink-tertiary mt-0.5">/ai-insight/{{ a.slug }}</div>
            </td>
            <td class="whitespace-nowrap">{{ ARTICLE_CATEGORY_LABEL[a.category] }}</td>
            <td>
              <span
                class="px-2 py-0.5 rounded-full text-xs whitespace-nowrap"
                :class="a.status === 'published' ? 'bg-brand-soft text-brand-deep' : 'bg-surface-muted text-ink-secondary'"
              >{{ a.status === 'published' ? '已发布' : '草稿' }}</span>
            </td>
            <td class="whitespace-nowrap">{{ a.publishedAt }}</td>
            <td class="text-xs text-ink-secondary whitespace-nowrap">{{ formatTime(a.updatedAt) }}<br />{{ a.updatedBy }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="admin-hint mt-3">保存后的修改要点「发布网站」才会出现在官网上。</p>
  </div>
</template>
