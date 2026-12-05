<script setup lang="ts">
import { computed, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { useLocalePath } from '../composables/useLocalePath'
import { ARTICLE_CATEGORY_LABEL, cmsArticles, type ArticleCategory } from '../data/cms'

const lp = useLocalePath()

// 后台发布的文章（构建时拉取，见 src/data/cms.ts）
const filter = ref<ArticleCategory | 'all'>('all')
const filters = computed(() => {
  const present = new Set(cmsArticles.map((a) => a.category))
  return (Object.keys(ARTICLE_CATEGORY_LABEL) as ArticleCategory[]).filter((c) => present.has(c))
})
const articles = computed(() =>
  filter.value === 'all' ? cmsArticles : cmsArticles.filter((a) => a.category === filter.value),
)
</script>

<template>
  <div class="min-h-screen bg-surface-base relative overflow-hidden">
    <!-- 装饰光晕 -->
    <div class="absolute -top-40 -right-40 w-[500px] h-[500px] rounded-full pointer-events-none"
      style="background: radial-gradient(circle, rgba(85,173,115,0.06) 0%, transparent 70%); filter: blur(80px);" />
    <div class="absolute top-[40%] -left-20 w-[400px] h-[400px] rounded-full pointer-events-none"
      style="background: radial-gradient(circle, rgba(85,173,115,0.04) 0%, transparent 70%); filter: blur(80px);" />

    <!-- Hero -->
    <section class="relative pt-10 md:pt-16 pb-6 md:pb-8">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <h1 class="page-title">
          AI 洞察 · 预见未来
        </h1>
        <p class="mt-3 text-lg text-ink-secondary">
          行业前沿、公司动态、产品进化
        </p>
      </div>
    </section>

    <!-- 文章列表（后台发布） -->
    <section v-if="cmsArticles.length" class="relative pb-12 md:pb-16">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div v-if="filters.length > 1" class="flex flex-wrap gap-2 mb-6">
          <button
            v-for="f in ['all', ...filters] as const"
            :key="f"
            type="button"
            class="px-4 py-1.5 rounded-full text-sm border transition-colors"
            :class="filter === f ? 'bg-brand-deep text-white border-brand-deep' : 'bg-white text-ink-secondary border-line hover:border-brand'"
            @click="filter = f"
          >
            {{ f === 'all' ? '全部' : ARTICLE_CATEGORY_LABEL[f] }}
          </button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <RouterLink
            v-for="a in articles"
            :key="a.slug"
            :to="lp(`/ai-insight/${a.slug}`)"
            class="group flex flex-col rounded-2xl bg-white border border-line shadow-sm overflow-hidden hover:shadow-card-hover hover:-translate-y-1 transition-all duration-300"
          >
            <div v-if="a.cover" class="aspect-[16/9] bg-surface-muted overflow-hidden">
              <img :src="a.cover" :alt="a.title" loading="lazy" class="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300" />
            </div>
            <div class="flex flex-col flex-1 p-6">
              <p class="text-xs font-medium text-brand-deep">{{ ARTICLE_CATEGORY_LABEL[a.category] }}</p>
              <h2 class="mt-2 text-lg font-semibold text-ink-primary leading-snug line-clamp-2 group-hover:text-brand-deep">{{ a.title }}</h2>
              <p v-if="a.summary" class="mt-2 text-sm text-ink-secondary leading-relaxed line-clamp-2">{{ a.summary }}</p>
              <p class="mt-auto pt-4 text-xs text-ink-tertiary">{{ a.publishedAt }}</p>
            </div>
          </RouterLink>
        </div>
      </div>
    </section>

    <!-- 订阅入口 -->
    <section class="relative pb-16 md:pb-24">
      <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <!-- ChatU -->
          <div class="group flex flex-col items-center p-6 md:p-7 rounded-2xl bg-white border border-line shadow-sm hover:shadow-card hover:-translate-y-1 transition-all duration-300">
            <div class="w-12 h-12 rounded-xl bg-[#EFF6FF] flex items-center justify-center mb-4">
              <Icon icon="lucide:box" class="w-6 h-6 text-[#2563EB]" />
            </div>
            <h3 class="text-lg font-semibold text-ink-primary">ChatU 产品资讯</h3>
            <p class="mt-2 text-sm text-ink-secondary leading-relaxed max-w-[240px]">
              获取产品更新、功能亮点与最佳实践
            </p>
            <div class="mt-5 w-[150px] h-[150px] rounded-xl bg-surface-muted overflow-hidden border border-line/50 flex items-center justify-center">
              <img src="@/assets/chatU.webp" alt="ChatU 公众号" class="w-full h-full object-cover" />
            </div>
            <p class="mt-4 text-xs text-ink-tertiary">扫码关注，掌握产品动态</p>
          </div>

          <!-- PEC -->
          <div class="group flex flex-col items-center p-6 md:p-7 rounded-2xl bg-white border border-line shadow-sm hover:shadow-card hover:-translate-y-1 transition-all duration-300">
            <div class="w-12 h-12 rounded-xl bg-[#E8F5EE] flex items-center justify-center mb-4">
              <Icon icon="lucide:flame" class="w-6 h-6 text-[#2E8B57]" />
            </div>
            <h3 class="text-lg font-semibold text-ink-primary">AI 行业热点</h3>
            <p class="mt-2 text-sm text-ink-secondary leading-relaxed max-w-[240px]">
              追踪前沿技术、行业趋势与深度解读
            </p>
            <div class="mt-5 w-[150px] h-[150px] rounded-xl bg-surface-muted overflow-hidden border border-line/50 flex items-center justify-center">
              <img src="@/assets/PEC.webp" alt="PEC 公众号" class="w-full h-full object-cover" />
            </div>
            <p class="mt-4 text-xs text-ink-tertiary">扫码关注，洞悉 AI 风向</p>
          </div>

          <!-- 软积木 -->
          <div class="group flex flex-col items-center p-6 md:p-7 rounded-2xl bg-white border border-line shadow-sm hover:shadow-card hover:-translate-y-1 transition-all duration-300">
            <div class="w-12 h-12 rounded-xl bg-[#FFF3E0] flex items-center justify-center mb-4">
              <Icon icon="lucide:building-2" class="w-6 h-6 text-[#D97706]" />
            </div>
            <h3 class="text-lg font-semibold text-ink-primary">公司动态</h3>
            <p class="mt-2 text-sm text-ink-secondary leading-relaxed max-w-[240px]">
              了解企业新闻、活动资讯与成长故事
            </p>
            <div class="mt-5 w-[150px] h-[150px] rounded-xl bg-surface-muted overflow-hidden border border-line/50 flex items-center justify-center">
              <img src="@/assets/rjm.webp" alt="软积木公众号" class="w-full h-full object-cover" />
            </div>
            <p class="mt-4 text-xs text-ink-tertiary">扫码关注，见证每一步成长</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.line-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
