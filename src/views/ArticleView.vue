<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { Icon } from '@iconify/vue'
import { useLocalePath } from '../composables/useLocalePath'
import { ARTICLE_CATEGORY_LABEL, findArticle } from '../data/cms'
import { renderMarkdown } from '../utils/markdown'

const route = useRoute()
const lp = useLocalePath()

const article = computed(() => findArticle(String(route.params.slug ?? '')))
const html = computed(() => (article.value ? renderMarkdown(article.value.body) : ''))

// 文章页的标题和描述用文章自己的（路由里的 meta 只是栏目通用信息）
watchEffect(() => {
  const a = article.value
  if (!a || typeof document === 'undefined') return
  document.title = `${a.title} | 软积木 CubixAI`
  document.querySelector('meta[name="description"]')?.setAttribute('content', a.summary || a.title)
})
</script>

<template>
  <div class="min-h-screen bg-surface-base">
    <article v-if="article" class="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 md:pt-16 pb-20">
      <RouterLink :to="lp('/ai-insight')" class="inline-flex items-center gap-1 text-sm text-ink-secondary hover:text-brand-deep">
        <Icon icon="lucide:arrow-left" class="w-4 h-4" />
        AI 洞察
      </RouterLink>
      <p class="mt-6 text-sm font-medium text-brand-deep">{{ ARTICLE_CATEGORY_LABEL[article.category] }}</p>
      <h1 class="mt-2 text-[28px] leading-tight md:text-[38px] font-semibold tracking-tight text-ink-primary">
        {{ article.title }}
      </h1>
      <p class="mt-4 text-sm text-ink-tertiary">
        <time :datetime="article.publishedAt">{{ article.publishedAt }}</time>
        <template v-if="article.author"> · {{ article.author }}</template>
      </p>
      <img
        v-if="article.cover"
        :src="article.cover"
        :alt="article.title"
        class="mt-8 w-full rounded-2xl border border-line object-cover"
      />
      <!-- eslint-disable-next-line vue/no-v-html -- 已经过 DOMPurify 清理 -->
      <div class="article-body mt-8" v-html="html" />
    </article>

    <div v-else class="max-w-3xl mx-auto px-4 pt-24 pb-32 text-center">
      <h1 class="text-2xl font-semibold text-ink-primary">文章不存在或已下线</h1>
      <RouterLink :to="lp('/ai-insight')" class="mt-6 inline-block text-brand-deep hover:underline">返回 AI 洞察</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.article-body {
  @apply text-[17px] leading-[1.85] text-ink-primary break-words;
}
.article-body :deep(h1),
.article-body :deep(h2) {
  @apply mt-10 mb-4 text-2xl font-semibold leading-snug;
}
.article-body :deep(h3) {
  @apply mt-8 mb-3 text-xl font-semibold;
}
.article-body :deep(h4) {
  @apply mt-6 mb-2 text-lg font-semibold;
}
.article-body :deep(p) {
  @apply my-4;
}
.article-body :deep(ul) {
  @apply my-4 pl-6 list-disc;
}
.article-body :deep(ol) {
  @apply my-4 pl-6 list-decimal;
}
.article-body :deep(li) {
  @apply my-1;
}
.article-body :deep(a) {
  @apply text-brand-deep underline underline-offset-2;
}
.article-body :deep(blockquote) {
  @apply my-6 border-l-4 border-brand pl-4 text-ink-secondary;
}
.article-body :deep(img) {
  @apply my-6 rounded-xl border border-line max-w-full h-auto;
}
.article-body :deep(code) {
  @apply rounded bg-surface-muted px-1.5 py-0.5 text-[0.9em];
}
.article-body :deep(pre) {
  @apply my-6 overflow-x-auto rounded-xl bg-[#0F1F17] p-4 text-sm text-white;
}
.article-body :deep(pre code) {
  @apply bg-transparent p-0;
}
.article-body :deep(table) {
  @apply my-6 w-full border-collapse text-sm;
}
.article-body :deep(th),
.article-body :deep(td) {
  @apply border border-line px-3 py-2 text-left;
}
.article-body :deep(th) {
  @apply bg-surface-muted font-semibold;
}
.article-body :deep(hr) {
  @apply my-10 border-line;
}
</style>
