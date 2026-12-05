<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import { useLocalePath } from '../composables/useLocalePath'
import VisitorAuthDialog from '../components/resources/VisitorAuthDialog.vue'
import {
  VISIBILITY_LABEL,
  VISITOR_STATUS_LABEL,
  errorMessage,
  formatSize,
  isConfigured,
  logout,
  portal,
  refreshVisitor,
  visitorState,
  type Catalog,
  type DownloadRequest,
} from '../resources/portal'

const lp = useLocalePath()
const route = useRoute()
const router = useRouter()

const catalog = ref<Catalog | null>(null)
const loading = ref(true)
const error = ref('')
const authOpen = ref(false)
const requestsOpen = ref(false)
const requests = ref<DownloadRequest[]>([])
const message = ref('')

const activeId = computed({
  get: () => (typeof route.query.folder === 'string' ? route.query.folder : catalog.value?.folders[0]?.id ?? ''),
  set: (folder: string) => router.replace({ query: { ...route.query, folder } }),
})
const active = computed(() => catalog.value?.folders.find((f) => f.id === activeId.value) ?? catalog.value?.folders[0])
const visitor = computed(() => visitorState.visitor)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [c] = await Promise.all([portal<Catalog>('catalog'), refreshVisitor()])
    catalog.value = c
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (isConfigured) load()
  else loading.value = false
})

async function signOut() {
  await logout().catch(() => {})
  await load()
}

async function openRequests() {
  requestsOpen.value = true
  try {
    requests.value = await portal<DownloadRequest[]>('myRequests')
  } catch (e) {
    message.value = errorMessage(e)
  }
}

async function requestDownload(id: string, title: string) {
  if (!visitor.value) {
    authOpen.value = true
    return
  }
  const reason = window.prompt(`申请下载「${title}」\n请简单说明用途（选填）：`)
  if (reason === null) return
  try {
    await portal('requestDownload', { id, reason })
    message.value = '下载申请已提交，审核通过后会邮件通知你，可在「我的下载申请」中下载。'
  } catch (e) {
    message.value = errorMessage(e)
  }
}

const downloading = ref('')
async function download(r: DownloadRequest) {
  downloading.value = r.id
  // 先同步打开新窗口，等拿到链接再跳转，避免被浏览器当成弹窗拦截
  const win = window.open('', '_blank')
  try {
    const { url } = await portal<{ url: string; fileName: string }>('download', { requestId: r.id })
    if (win) win.location.href = url
    else window.location.href = url
  } catch (e) {
    win?.close()
    message.value = errorMessage(e)
  } finally {
    downloading.value = ''
  }
}

const REQUEST_STATUS: Record<DownloadRequest['status'], { text: string; cls: string }> = {
  pending: { text: '审核中', cls: 'bg-amber-50 text-amber-700' },
  approved: { text: '可下载', cls: 'bg-brand-soft text-brand-deep' },
  rejected: { text: '未通过', cls: 'bg-red-50 text-red-700' },
  expired: { text: '已过期', cls: 'bg-surface-muted text-ink-secondary' },
}
</script>

<template>
  <div class="min-h-screen bg-surface-base">
    <section class="pt-10 md:pt-16 pb-6">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-end gap-4">
        <div>
          <h1 class="page-title">资料中心</h1>
          <p class="mt-3 text-lg text-ink-secondary">企业 AI 落地方案、产品白皮书与行业资料</p>
        </div>

        <!-- 访客状态 -->
        <div v-if="isConfigured && visitorState.ready" class="ml-auto flex flex-wrap items-center gap-3 text-sm">
          <template v-if="visitor">
            <span class="text-ink-secondary">{{ visitor.company }} · {{ visitor.name }}</span>
            <span
              class="px-2 py-0.5 rounded-full text-xs"
              :class="visitor.status === 'approved' ? 'bg-brand-soft text-brand-deep' : visitor.status === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-surface-muted text-ink-secondary'"
            >
              {{ VISITOR_STATUS_LABEL[visitor.status] }}<template v-if="visitor.status === 'approved' && visitor.expiresAt">（至 {{ visitor.expiresAt.slice(0, 10) }}）</template>
            </span>
            <button type="button" class="text-brand-deep hover:underline" @click="openRequests">我的下载申请</button>
            <button type="button" class="text-ink-secondary hover:text-ink-primary" @click="authOpen = true">修改信息</button>
            <button type="button" class="text-ink-secondary hover:text-ink-primary" @click="signOut">退出</button>
          </template>
          <template v-else-if="visitorState.email">
            <span class="text-ink-secondary">{{ visitorState.email }}</span>
            <button type="button" class="rounded-lg bg-brand-deep px-4 py-2 text-white hover:bg-[#23794A]" @click="authOpen = true">登记信息</button>
            <button type="button" class="text-ink-secondary hover:text-ink-primary" @click="signOut">退出</button>
          </template>
          <button v-else type="button" class="rounded-lg bg-brand-deep px-4 py-2 text-white hover:bg-[#23794A]" @click="authOpen = true">登录 / 登记</button>
        </div>
      </div>
    </section>

    <section class="pb-20">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div v-if="message" class="mb-6 flex items-start gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-primary" role="status">
          <Icon icon="lucide:info" class="w-4 h-4 mt-0.5 text-brand-deep shrink-0" />
          <span class="flex-1">{{ message }}</span>
          <button type="button" class="text-ink-tertiary hover:text-ink-primary" aria-label="关闭提示" @click="message = ''"><Icon icon="lucide:x" class="w-4 h-4" /></button>
        </div>

        <div v-if="!isConfigured" class="rounded-2xl bg-white border border-line p-8 text-center text-ink-secondary">资料中心即将开放，敬请期待。</div>
        <div v-else-if="loading" class="py-20 text-center text-ink-tertiary">加载中…</div>
        <div v-else-if="error" class="rounded-2xl bg-white border border-line p-8 text-center">
          <p class="text-ink-secondary">{{ error }}</p>
          <button type="button" class="mt-4 text-brand-deep hover:underline" @click="load">重试</button>
        </div>

        <div v-else-if="catalog" class="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6">
          <!-- 目录 -->
          <nav class="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-1" aria-label="资料目录">
            <button
              v-for="f in catalog.folders"
              :key="f.id"
              type="button"
              class="flex items-center gap-2 rounded-xl px-4 py-3 text-left text-sm whitespace-nowrap border transition-colors"
              :class="active?.id === f.id ? 'bg-white border-brand text-brand-deep font-medium shadow-card' : 'bg-white/60 border-line text-ink-secondary hover:border-brand/50'"
              @click="activeId = f.id"
            >
              <Icon :icon="f.locked ? 'lucide:lock' : 'lucide:folder'" class="w-4 h-4 shrink-0" />
              <span class="flex-1 truncate">{{ f.name }}</span>
              <span v-if="!f.locked" class="text-xs text-ink-tertiary">{{ f.materials.length }}</span>
            </button>

            <div v-if="catalog.moreAfterLogin" class="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-secondary whitespace-nowrap lg:whitespace-normal">
              <Icon icon="lucide:lock" class="inline w-4 h-4 mr-1 -mt-0.5" />登录后可查看更多资料
              <button type="button" class="block mt-2 text-brand-deep hover:underline" @click="authOpen = true">登录 / 登记</button>
            </div>
            <div v-else-if="catalog.moreAfterRegister" class="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-secondary whitespace-nowrap lg:whitespace-normal">
              登记公司名称和联系电话后可查看更多资料
              <button type="button" class="block mt-2 text-brand-deep hover:underline" @click="authOpen = true">登记信息</button>
            </div>
          </nav>

          <!-- 资料列表 -->
          <div v-if="active">
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="text-xl font-semibold text-ink-primary">{{ active.name }}</h2>
              <span class="px-2 py-0.5 rounded-full bg-surface-muted text-xs text-ink-secondary">{{ VISIBILITY_LABEL[active.visibility] }}</span>
            </div>
            <p v-if="active.description" class="mt-2 text-sm text-ink-secondary leading-relaxed">{{ active.description }}</p>

            <div v-if="active.locked" class="mt-6 rounded-2xl bg-white border border-line p-8 text-center">
              <Icon icon="lucide:lock" class="w-8 h-8 mx-auto text-ink-tertiary" />
              <p class="mt-4 text-ink-primary font-medium">该目录的资料需审核通过后查看</p>
              <p class="mt-2 text-sm text-ink-secondary">
                <template v-if="visitor?.status === 'pending'">你的登记信息正在审核中，通过后会邮件通知你。</template>
                <template v-else-if="visitor?.status === 'rejected'">你的申请未通过审核，如有疑问请<RouterLink :to="lp('/contact')" class="text-brand-deep hover:underline">联系我们</RouterLink>。</template>
                <template v-else-if="visitor?.status === 'approved'">你的审核范围不包含该目录，如需查看请<RouterLink :to="lp('/contact')" class="text-brand-deep hover:underline">联系我们</RouterLink>。</template>
              </p>
            </div>

            <div v-else-if="!active.materials.length" class="mt-6 rounded-2xl bg-white border border-line p-8 text-center text-ink-tertiary">该目录暂无资料</div>

            <div v-else class="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              <article v-for="m in active.materials" :key="m.id" class="flex flex-col rounded-2xl bg-white border border-line shadow-sm overflow-hidden">
                <div class="aspect-[16/9] bg-gradient-to-br from-brand-soft to-white flex items-center justify-center overflow-hidden">
                  <img v-if="m.cover" :src="m.cover" :alt="m.title" loading="lazy" class="w-full h-full object-cover" />
                  <Icon v-else icon="lucide:presentation" class="w-12 h-12 text-brand/60" />
                </div>
                <div class="flex flex-col flex-1 p-5">
                  <h3 class="font-semibold text-ink-primary leading-snug">{{ m.title }}</h3>
                  <p v-if="m.description" class="mt-2 text-sm text-ink-secondary leading-relaxed line-clamp-3">{{ m.description }}</p>
                  <p class="mt-3 text-xs text-ink-tertiary">
                    PDF<template v-if="m.pages"> · {{ m.pages }} 页</template><template v-if="m.size"> · {{ formatSize(m.size) }}</template>
                  </p>
                  <div class="mt-auto pt-4 flex gap-2">
                    <RouterLink :to="lp(`/resources/view/${m.id}`)" class="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-deep px-3 py-2 text-sm text-white hover:bg-[#23794A]">
                      <Icon icon="lucide:eye" class="w-4 h-4" />在线查看
                    </RouterLink>
                    <button
                      v-if="m.allowDownload"
                      type="button"
                      class="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-primary hover:bg-surface-muted"
                      @click="requestDownload(m.id, m.title)"
                    >
                      <Icon icon="lucide:download" class="w-4 h-4" />申请下载
                    </button>
                  </div>
                </div>
              </article>
            </div>
          </div>
          <div v-else class="rounded-2xl bg-white border border-line p-8 text-center text-ink-tertiary">暂无资料</div>
        </div>

        <p class="mt-10 text-xs text-ink-tertiary leading-relaxed">
          资料仅供参考，在线查看和下载的文件均带有查看人身份水印，请勿外传。下载需申请，审核通过后在有效期内可下载。
        </p>
      </div>
    </section>

    <VisitorAuthDialog :open="authOpen" @close="authOpen = false" @done="load" />

    <!-- 我的下载申请 -->
    <Teleport to="body">
      <div v-if="requestsOpen" class="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="my-requests-title">
        <div class="absolute inset-0 bg-black/40" @click="requestsOpen = false" />
        <div class="relative w-full max-w-lg rounded-2xl bg-white shadow-card-hover p-6 max-h-[85vh] overflow-y-auto">
          <button type="button" class="absolute top-4 right-4 text-ink-tertiary hover:text-ink-primary" aria-label="关闭" @click="requestsOpen = false">
            <Icon icon="lucide:x" class="w-5 h-5" />
          </button>
          <h2 id="my-requests-title" class="text-lg font-semibold text-ink-primary">我的下载申请</h2>
          <p v-if="!requests.length" class="mt-6 text-sm text-ink-tertiary">还没有申请。在资料卡片上点「申请下载」即可提交。</p>
          <ul v-else class="mt-4 divide-y divide-line">
            <li v-for="r in requests" :key="r.id" class="py-3 flex items-center gap-3">
              <div class="flex-1 min-w-0">
                <p class="text-sm font-medium text-ink-primary truncate">{{ r.materialTitle }}</p>
                <p class="text-xs text-ink-tertiary mt-0.5">
                  申请于 {{ r.createdAt.slice(0, 10) }}
                  <template v-if="r.status === 'approved' && r.expiresAt"> · {{ r.expiresAt.slice(0, 10) }} 前可下载</template>
                  <template v-if="r.note"> · {{ r.note }}</template>
                </p>
              </div>
              <span class="px-2 py-0.5 rounded-full text-xs whitespace-nowrap" :class="REQUEST_STATUS[r.status].cls">{{ REQUEST_STATUS[r.status].text }}</span>
              <button
                v-if="r.status === 'approved'"
                type="button"
                class="rounded-lg bg-brand-deep px-3 py-1.5 text-xs text-white hover:bg-[#23794A] disabled:opacity-50"
                :disabled="downloading === r.id"
                @click="download(r)"
              >
                {{ downloading === r.id ? '生成中…' : '下载' }}
              </button>
            </li>
          </ul>
        </div>
      </div>
    </Teleport>
  </div>
</template>
