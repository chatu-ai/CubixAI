<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { Icon } from '@iconify/vue'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useLocalePath } from '../composables/useLocalePath'
import VisitorAuthDialog from '../components/resources/VisitorAuthDialog.vue'
import { errorMessage, isConfigured, portal, refreshVisitor, visitorState } from '../resources/portal'

/**
 * 资料在线查看：云函数返回一份带查看人水印的 PDF（链接 10 分钟有效），用 pdf.js 逐页画在页面上，
 * 每页再叠一层显示公司、姓名的水印。不提供保存按钮；需要文件请「申请下载」。
 */
const route = useRoute()
const lp = useLocalePath()

const title = ref('')
const overlay = ref('')
const allowDownload = ref(false)
const status = ref<'loading' | 'ready' | 'error' | 'auth'>('loading')
const error = ref('')
const pageCount = ref(0)
const rendered = ref(0)
const authOpen = ref(false)
const notice = ref('')
const pagesEl = ref<HTMLDivElement>()
const doc = shallowRef<PDFDocumentProxy | null>(null)
let loadingTask: { destroy: () => Promise<void> } | null = null

const id = computed(() => String(route.params.materialId ?? ''))
const watermarkTiles = computed(() => Array.from({ length: 80 }, () => overlay.value))

async function open() {
  status.value = 'loading'
  error.value = ''
  try {
    await refreshVisitor()
    const res = await portal<{ url: string; title: string; overlay: string; allowDownload: boolean }>('viewMaterial', { id: id.value })
    title.value = res.title
    overlay.value = `${res.overlay}  ${new Date().toISOString().slice(0, 10)}`
    allowDownload.value = res.allowDownload
    document.title = `${res.title} | 资料中心 | 软积木 CubixAI`
    await render(res.url)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'UNAUTHENTICATED' || code === 'NOT_REGISTERED') {
      status.value = 'auth'
      error.value = errorMessage(e)
    } else {
      status.value = 'error'
      error.value = errorMessage(e)
    }
  }
}

async function render(url: string) {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  const task = pdfjs.getDocument({ url })
  loadingTask = task
  const pdf = await task.promise
  doc.value = pdf
  pageCount.value = pdf.numPages
  rendered.value = 0
  status.value = 'ready'
  await nextTick()
  const container = pagesEl.value
  if (!container) return
  const width = Math.min(container.clientWidth, 1100)
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  for (let n = 1; n <= pdf.numPages; n++) {
    if (doc.value !== pdf) return // 已离开页面
    const page = await pdf.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: (width / base.width) * ratio })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    canvas.style.width = '100%'
    canvas.style.height = 'auto'
    canvas.className = 'block'
    container.querySelector(`[data-page="${n}"] .page-canvas`)?.appendChild(canvas)
    await page.render({ canvas, viewport }).promise
    rendered.value = n
  }
}

async function requestDownload() {
  if (!visitorState.visitor) {
    authOpen.value = true
    return
  }
  const reason = window.prompt(`申请下载「${title.value}」\n请简单说明用途（选填）：`)
  if (reason === null) return
  try {
    await portal('requestDownload', { id: id.value, reason })
    notice.value = '下载申请已提交，审核通过后会邮件通知你，可在资料中心「我的下载申请」中下载。'
  } catch (e) {
    notice.value = errorMessage(e)
  }
}

onMounted(() => {
  if (isConfigured) open()
  else {
    status.value = 'error'
    error.value = '资料中心即将开放，敬请期待。'
  }
})
onBeforeUnmount(() => {
  doc.value = null
  loadingTask?.destroy()
})
</script>

<template>
  <div class="min-h-screen bg-[#EEF1EF]">
    <div class="sticky top-16 z-20 bg-white/95 backdrop-blur border-b border-line">
      <div class="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center gap-4">
        <RouterLink :to="lp('/resources')" class="inline-flex items-center gap-1 text-sm text-ink-secondary hover:text-brand-deep">
          <Icon icon="lucide:arrow-left" class="w-4 h-4" />资料中心
        </RouterLink>
        <h1 class="flex-1 min-w-0 truncate text-sm md:text-base font-medium text-ink-primary">{{ title }}</h1>
        <span v-if="pageCount" class="hidden sm:inline text-xs text-ink-tertiary">{{ rendered < pageCount ? `加载中 ${rendered}/${pageCount}` : `共 ${pageCount} 页` }}</span>
        <button
          v-if="allowDownload"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm text-ink-primary hover:bg-surface-muted"
          @click="requestDownload"
        >
          <Icon icon="lucide:download" class="w-4 h-4" />申请下载
        </button>
      </div>
    </div>

    <div class="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      <div v-if="notice" class="mb-4 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-primary" role="status">{{ notice }}</div>

      <div v-if="status === 'loading'" class="py-24 text-center text-ink-tertiary">正在准备资料…</div>
      <div v-else-if="status === 'error'" class="py-24 text-center">
        <p class="text-ink-secondary">{{ error }}</p>
        <RouterLink :to="lp('/resources')" class="mt-4 inline-block text-brand-deep hover:underline">返回资料中心</RouterLink>
      </div>
      <div v-else-if="status === 'auth'" class="py-24 text-center">
        <p class="text-ink-secondary">{{ error }}</p>
        <button type="button" class="mt-4 rounded-lg bg-brand-deep px-5 py-2 text-sm text-white hover:bg-[#23794A]" @click="authOpen = true">
          {{ visitorState.email ? '登记信息' : '登录 / 登记' }}
        </button>
      </div>

      <div v-show="status === 'ready'" ref="pagesEl" class="space-y-4 select-none" @contextmenu.prevent>
        <div v-for="n in pageCount" :key="n" :data-page="n" class="relative bg-white shadow-card overflow-hidden min-h-[200px]">
          <div class="page-canvas" />
          <!-- 页面水印：公司、姓名、日期 -->
          <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <div class="absolute -inset-1/2 flex flex-wrap content-start gap-x-24 gap-y-20 rotate-[-24deg] opacity-[0.07]">
              <span v-for="(t, i) in watermarkTiles" :key="i" class="text-lg md:text-2xl font-semibold text-ink-primary whitespace-nowrap">{{ t }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <VisitorAuthDialog :open="authOpen" @close="authOpen = false" @done="open" />
  </div>
</template>
