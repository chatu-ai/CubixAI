<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { ARTICLE_CATEGORY_LABEL, type ArticleCategory } from '@/data/cms'
import { renderMarkdown } from '@/utils/markdown'
import ImageField from '../components/ImageField.vue'
import { api, uploadImage } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit } from '../session'
import { formatTime, type Article } from '../types'

const route = useRoute()
const router = useRouter()

const blank = (): Article => ({
  slug: '',
  title: '',
  summary: '',
  cover: '',
  category: 'industry',
  body: '',
  status: 'draft',
  publishedAt: '',
  author: '',
})

const id = computed(() => (route.params.id === 'new' ? '' : String(route.params.id)))
const form = ref<Article>(blank())
const saved = ref('')
const loading = ref(true)
const busy = ref(false)
const tab = ref<'write' | 'preview'>('write')
const bodyEl = ref<HTMLTextAreaElement>()
const readonly = computed(() => !canEdit.value)
const dirty = computed(() => !readonly.value && JSON.stringify(form.value) !== saved.value)
const preview = computed(() => renderMarkdown(form.value.body))
const categories = Object.entries(ARTICLE_CATEGORY_LABEL) as [ArticleCategory, string][]

onMounted(async () => {
  try {
    if (id.value) form.value = { ...blank(), ...(await api<Article>('getArticle', { id: id.value })) }
  } catch (e) {
    toastError(e)
  } finally {
    saved.value = JSON.stringify(form.value)
    loading.value = false
  }
})

onBeforeRouteLeave(() => (dirty.value ? window.confirm('有未保存的修改，确定离开吗？') : true))

async function save(status?: Article['status']) {
  busy.value = true
  try {
    const article = { ...form.value, ...(status ? { status } : {}) }
    const res = await api<{ id: string }>('saveArticle', { id: id.value || undefined, article })
    const fresh = await api<Article>('getArticle', { id: res.id })
    form.value = { ...blank(), ...fresh }
    saved.value = JSON.stringify(form.value)
    toast(fresh.status === 'published' ? '已保存（已发布状态），点「发布网站」后上线' : '草稿已保存')
    if (!id.value) router.replace(`/articles/${res.id}`)
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (!window.confirm(`确定删除「${form.value.title}」吗？删除后无法恢复。`)) return
  busy.value = true
  try {
    await api('deleteArticle', { id: id.value })
    saved.value = JSON.stringify(form.value)
    toast('已删除，点「发布网站」后从官网下线')
    router.replace('/articles')
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

/** 在正文光标处插入上传的图片 */
async function insertImage(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const url = await uploadImage(file)
    const el = bodyEl.value
    const pos = el ? el.selectionStart : form.value.body.length
    const snippet = `\n![${file.name.replace(/\.[^.]+$/, '')}](${url})\n`
    form.value.body = form.value.body.slice(0, pos) + snippet + form.value.body.slice(pos)
  } catch (err) {
    toastError(err)
  }
}
</script>

<template>
  <div v-if="loading" class="text-ink-tertiary">加载中…</div>
  <div v-else>
    <div class="flex flex-wrap items-center gap-3 mb-6">
      <RouterLink to="/articles" class="text-sm text-ink-secondary hover:text-ink-primary">← 文章列表</RouterLink>
      <h1 class="text-xl font-semibold">{{ id ? (readonly ? '查看文章' : '编辑文章') : '新建文章' }}</h1>
      <span v-if="id" class="px-2 py-0.5 rounded-full text-xs" :class="form.status === 'published' ? 'bg-brand-soft text-brand-deep' : 'bg-surface-muted text-ink-secondary'">
        {{ form.status === 'published' ? '已发布' : '草稿' }}
      </span>
      <div v-if="!readonly" class="ml-auto flex flex-wrap gap-2">
        <button v-if="id" type="button" class="admin-btn-danger" :disabled="busy" @click="remove">删除</button>
        <button type="button" class="admin-btn-ghost" :disabled="busy" @click="save('draft')">
          {{ form.status === 'published' ? '撤回为草稿' : '保存草稿' }}
        </button>
        <button type="button" class="admin-btn-primary" :disabled="busy" @click="save('published')">
          {{ form.status === 'published' ? '保存' : '保存并设为发布' }}
        </button>
      </div>
    </div>

    <p v-if="readonly" class="mb-4 text-sm text-ink-secondary">你的权限是「只读」，可以查看但不能修改。</p>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 space-y-5">
        <div>
          <label class="admin-label" for="title">标题</label>
          <input id="title" v-model="form.title" class="admin-input text-base" :disabled="readonly" maxlength="100" />
        </div>
        <div>
          <label class="admin-label" for="summary">摘要</label>
          <textarea id="summary" v-model="form.summary" rows="2" class="admin-input" :disabled="readonly" maxlength="300" />
          <p class="admin-hint">显示在文章列表里，也用作搜索引擎描述。最多 300 字。</p>
        </div>
        <div>
          <div class="flex items-center gap-2 mb-1">
            <span class="admin-label mb-0">正文</span>
            <div class="flex rounded-lg border border-line overflow-hidden text-xs ml-2">
              <button type="button" class="px-3 py-1" :class="tab === 'write' ? 'bg-surface-muted font-medium' : ''" @click="tab = 'write'">编辑</button>
              <button type="button" class="px-3 py-1" :class="tab === 'preview' ? 'bg-surface-muted font-medium' : ''" @click="tab = 'preview'">预览</button>
            </div>
            <label v-if="!readonly && tab === 'write'" class="ml-auto text-xs text-brand-deep cursor-pointer hover:underline">
              插入图片
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" @change="insertImage" />
            </label>
          </div>
          <textarea
            v-show="tab === 'write'"
            ref="bodyEl"
            v-model="form.body"
            rows="24"
            class="admin-input font-mono leading-relaxed"
            :disabled="readonly"
            placeholder="支持 Markdown：## 小标题、**加粗**、- 列表、[链接](https://...)、表格等"
          />
          <!-- eslint-disable-next-line vue/no-v-html -- 已经过 DOMPurify 清理 -->
          <div v-show="tab === 'preview'" class="admin-card p-6 min-h-[24rem] article-preview" v-html="preview || '<p>（正文为空）</p>'" />
        </div>
      </div>

      <div class="space-y-5">
        <div class="admin-card p-5 space-y-5">
          <div>
            <label class="admin-label" for="slug">网址标识</label>
            <input id="slug" v-model="form.slug" class="admin-input" :disabled="readonly" placeholder="rag-tuning-guide" />
            <p class="admin-hint">文章地址：/ai-insight/{{ form.slug || '…' }}。只用小写字母、数字和中划线，发布后尽量不要改。</p>
          </div>
          <div>
            <label class="admin-label" for="category">栏目</label>
            <select id="category" v-model="form.category" class="admin-input" :disabled="readonly">
              <option v-for="[value, label] in categories" :key="value" :value="value">{{ label }}</option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="date">发布日期</label>
            <input id="date" v-model="form.publishedAt" type="date" class="admin-input" :disabled="readonly" />
            <p class="admin-hint">留空则在设为发布时自动填当天。</p>
          </div>
          <div>
            <label class="admin-label" for="author">作者</label>
            <input id="author" v-model="form.author" class="admin-input" :disabled="readonly" placeholder="可不填" />
          </div>
          <div>
            <span class="admin-label">封面图</span>
            <ImageField v-model="form.cover" :disabled="readonly" />
          </div>
        </div>
        <p v-if="form.updatedAt" class="text-xs text-ink-tertiary">最后修改：{{ formatTime(form.updatedAt) }} {{ form.updatedBy }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.article-preview {
  @apply text-[15px] leading-[1.8];
}
.article-preview :deep(h1),
.article-preview :deep(h2) {
  @apply mt-6 mb-3 text-xl font-semibold;
}
.article-preview :deep(h3) {
  @apply mt-5 mb-2 text-lg font-semibold;
}
.article-preview :deep(p) {
  @apply my-3;
}
.article-preview :deep(ul) {
  @apply my-3 pl-6 list-disc;
}
.article-preview :deep(ol) {
  @apply my-3 pl-6 list-decimal;
}
.article-preview :deep(a) {
  @apply text-brand-deep underline;
}
.article-preview :deep(blockquote) {
  @apply my-4 border-l-4 border-brand pl-4 text-ink-secondary;
}
.article-preview :deep(img) {
  @apply my-4 rounded-lg max-w-full;
}
.article-preview :deep(code) {
  @apply rounded bg-surface-muted px-1;
}
.article-preview :deep(pre) {
  @apply my-4 overflow-x-auto rounded-lg bg-[#0F1F17] p-3 text-white text-sm;
}
.article-preview :deep(th),
.article-preview :deep(td) {
  @apply border border-line px-2 py-1;
}
</style>
