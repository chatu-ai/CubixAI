<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import ImageField from '../components/ImageField.vue'
import { api, uploadMaterialFile } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit } from '../session'
import { VISIBILITY_LABEL, formatSize, formatTime, type AccessRecord, type Folder, type Material } from '../types'

const route = useRoute()
const router = useRouter()

const blank = (): Material => ({
  folderId: typeof route.query.folder === 'string' ? route.query.folder : '',
  title: '',
  description: '',
  cover: '',
  allowDownload: false,
  status: 'published',
  order: 0,
})

const id = computed(() => (route.params.id === 'new' ? '' : String(route.params.id)))
const form = ref<Material>(blank())
const folders = ref<Folder[]>([])
const logs = ref<AccessRecord[]>([])
const saved = ref('')
const loading = ref(true)
const busy = ref(false)
const readonly = computed(() => !canEdit.value)

// 选好的新文件：上传完成后得到 uploadId，保存时一起提交
const picked = ref<{ name: string; size: number; pages: number } | null>(null)
const uploadId = ref('')
const progress = ref(0)
const uploading = ref(false)

const dirty = computed(() => !readonly.value && (JSON.stringify(form.value) !== saved.value || Boolean(uploadId.value)))

onMounted(async () => {
  try {
    folders.value = await api<Folder[]>('listFolders')
    if (id.value) {
      form.value = { ...blank(), ...(await api<Material>('getMaterial', { id: id.value })) }
      logs.value = (await api<AccessRecord[]>('listAccessLog', { materialId: id.value })).slice(0, 50)
    } else if (!form.value.folderId && folders.value[0]) {
      form.value.folderId = folders.value[0]._id!
    }
  } catch (e) {
    toastError(e)
  } finally {
    saved.value = JSON.stringify(form.value)
    loading.value = false
  }
})

onBeforeRouteLeave(() => (dirty.value && !busy.value ? window.confirm('有未保存的修改，确定离开吗？') : true))

/** 读取 PDF 页数（顺便确认是有效的 PDF） */
async function countPages(file: File): Promise<number> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    return (await task.promise).numPages
  } finally {
    task.destroy()
  }
}

async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploading.value = true
  progress.value = 0
  try {
    const pages = await countPages(file).catch(() => {
      throw new Error('无法读取这个 PDF，请确认文件没有损坏或加密')
    })
    uploadId.value = await uploadMaterialFile(file, (r) => (progress.value = r))
    picked.value = { name: file.name, size: file.size, pages }
    if (!form.value.title) form.value.title = file.name.replace(/\.pdf$/i, '')
  } catch (err) {
    uploadId.value = ''
    picked.value = null
    toastError(err)
  } finally {
    uploading.value = false
  }
}

async function save() {
  busy.value = true
  try {
    const material = { ...form.value, uploadId: uploadId.value || undefined, pages: picked.value?.pages }
    const res = await api<{ id: string }>('saveMaterial', { id: id.value || undefined, material })
    form.value = { ...blank(), ...(await api<Material>('getMaterial', { id: res.id })) }
    saved.value = JSON.stringify(form.value)
    uploadId.value = ''
    picked.value = null
    toast('已保存，官网资料中心立即生效')
    if (!id.value) router.replace(`/materials/${res.id}`)
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (!window.confirm(`确定删除「${form.value.title}」吗？文件会一起删除，无法恢复。只想暂时不显示可以设为「下架」。`)) return
  busy.value = true
  try {
    const folderId = form.value.folderId
    await api('deleteMaterial', { id: id.value })
    saved.value = JSON.stringify(form.value)
    toast('已删除')
    router.replace({ path: '/materials', query: { folder: folderId } })
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function preview() {
  // 先同步打开新窗口，等拿到链接再跳转，避免被浏览器当成弹窗拦截
  const win = window.open('', '_blank')
  try {
    const { url } = await api<{ url: string }>('previewMaterial', { id: id.value })
    if (win) win.location.href = url
    else window.location.href = url
  } catch (e) {
    win?.close()
    toastError(e)
  }
}
</script>

<template>
  <div v-if="loading" class="text-ink-tertiary">加载中…</div>
  <div v-else>
    <div class="flex flex-wrap items-center gap-3 mb-6">
      <RouterLink :to="{ path: '/materials', query: { folder: form.folderId } }" class="text-sm text-ink-secondary hover:text-ink-primary">← 资料列表</RouterLink>
      <h1 class="text-xl font-semibold">{{ id ? (readonly ? '查看资料' : '编辑资料') : '上传资料' }}</h1>
      <div v-if="!readonly" class="ml-auto flex gap-2">
        <button v-if="id" type="button" class="admin-btn-danger" :disabled="busy" @click="remove">删除</button>
        <button type="button" class="admin-btn-primary" :disabled="busy || uploading" @click="save">保存</button>
      </div>
    </div>

    <p v-if="readonly" class="mb-4 text-sm text-ink-secondary">你的权限是「只读」，可以查看但不能修改。</p>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 space-y-5">
        <div class="admin-card p-5">
          <span class="admin-label">资料文件（PDF）</span>
          <div v-if="picked" class="text-sm">
            新文件：{{ picked.name }} · {{ picked.pages }} 页 · {{ formatSize(picked.size) }}
            <span class="text-brand-deep">（已上传，点「保存」生效）</span>
          </div>
          <div v-else-if="form.fileName" class="text-sm flex flex-wrap items-center gap-3">
            <span>{{ form.fileName }} · {{ form.pages ? `${form.pages} 页 · ` : '' }}{{ formatSize(form.size) }}</span>
            <button type="button" class="text-brand-deep hover:underline" @click="preview">预览原文件</button>
          </div>
          <p v-else class="text-sm text-ink-tertiary">还没有文件</p>

          <div v-if="uploading" class="mt-3">
            <div class="h-2 rounded-full bg-surface-muted overflow-hidden">
              <div class="h-full bg-brand transition-all" :style="{ width: `${Math.round(progress * 100)}%` }" />
            </div>
            <p class="admin-hint">上传中 {{ Math.round(progress * 100) }}%</p>
          </div>
          <label v-else-if="!readonly" class="admin-btn-ghost mt-3 cursor-pointer">
            {{ form.fileName || picked ? '更换文件' : '选择 PDF 文件' }}
            <input type="file" accept="application/pdf,.pdf" class="hidden" @change="onFile" />
          </label>
          <p class="admin-hint">PPT 请先在 PowerPoint / WPS 里「另存为 PDF」再上传，最大 100MB。访客在线查看和下载的都是带其身份水印的副本，原文件不对外。</p>
        </div>

        <div>
          <label class="admin-label" for="m-title">标题</label>
          <input id="m-title" v-model="form.title" class="admin-input" maxlength="100" :disabled="readonly" />
        </div>
        <div>
          <label class="admin-label" for="m-desc">说明</label>
          <textarea id="m-desc" v-model="form.description" rows="3" class="admin-input" maxlength="500" :disabled="readonly" />
        </div>

        <div v-if="id" class="admin-card overflow-x-auto">
          <div class="px-4 py-3 font-medium text-sm">最近的查看和下载</div>
          <table class="admin-table">
            <thead><tr><th>时间</th><th>访客</th><th>公司</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-if="!logs.length"><td colspan="4" class="text-center text-ink-tertiary">暂无记录</td></tr>
              <tr v-for="l in logs" :key="l._id">
                <td class="whitespace-nowrap">{{ formatTime(l.at) }}</td>
                <td>{{ l.email || '未登录访客' }}</td>
                <td>{{ l.company }}</td>
                <td>{{ l.action === 'download' ? '下载' : '查看' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="space-y-5">
        <div class="admin-card p-5 space-y-5">
          <div>
            <label class="admin-label" for="m-folder">目录</label>
            <select id="m-folder" v-model="form.folderId" class="admin-input" :disabled="readonly">
              <option v-for="f in folders" :key="f._id" :value="f._id">{{ f.name }}（{{ VISIBILITY_LABEL[f.visibility] }}）</option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="m-status">状态</label>
            <select id="m-status" v-model="form.status" class="admin-input" :disabled="readonly">
              <option value="published">上架</option>
              <option value="hidden">下架</option>
            </select>
          </div>
          <label class="flex items-start gap-2 text-sm">
            <input v-model="form.allowDownload" type="checkbox" class="mt-1 accent-brand-deep" :disabled="readonly" />
            <span>允许申请下载<span class="block text-xs text-ink-tertiary">访客申请、审核通过后可下载带水印的 PDF</span></span>
          </label>
          <div>
            <label class="admin-label" for="m-order">排序</label>
            <input id="m-order" v-model.number="form.order" type="number" class="admin-input" :disabled="readonly" />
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
