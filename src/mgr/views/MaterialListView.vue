<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit } from '../session'
import { VISIBILITY_HINT, VISIBILITY_LABEL, formatSize, formatTime, type Folder, type Material, type Visibility } from '../types'

const route = useRoute()
const router = useRouter()

const folders = ref<Folder[]>([])
const materials = ref<Material[]>([])
const loading = ref(true)
const editing = ref<Folder | null>(null)
const busy = ref(false)
const visibilities = Object.keys(VISIBILITY_LABEL) as Visibility[]

const activeId = computed(() => (typeof route.query.folder === 'string' ? route.query.folder : folders.value[0]?._id ?? ''))
const active = computed(() => folders.value.find((f) => f._id === activeId.value))

async function loadFolders() {
  folders.value = await api<Folder[]>('listFolders')
}
async function loadMaterials() {
  materials.value = activeId.value ? await api<Material[]>('listMaterials', { folderId: activeId.value }) : []
}

onMounted(async () => {
  try {
    await loadFolders()
    await loadMaterials()
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
})

async function select(id: string) {
  await router.replace({ query: { folder: id } })
  try {
    await loadMaterials()
  } catch (e) {
    toastError(e)
  }
}

const startNew = () => (editing.value = { name: '', description: '', visibility: 'login', order: (folders.value.at(-1)?.order ?? 0) + 10 })
const startEdit = (f: Folder) => (editing.value = { ...f })

async function saveFolder() {
  if (!editing.value) return
  busy.value = true
  try {
    const { _id, name, description, visibility, order } = editing.value
    const { id } = await api<{ id: string }>('saveFolder', { id: _id, folder: { name, description, visibility, order } })
    editing.value = null
    await loadFolders()
    await select(id)
    toast('目录已保存，访客端立即生效')
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function deleteFolder(f: Folder) {
  if (!window.confirm(`确定删除目录「${f.name}」吗？`)) return
  try {
    await api('deleteFolder', { id: f._id })
    await router.replace({ query: {} })
    await loadFolders()
    await loadMaterials()
    toast('已删除')
  } catch (e) {
    toastError(e)
  }
}

const VIS_CLASS: Record<Visibility, string> = {
  public: 'bg-brand-soft text-brand-deep',
  login: 'bg-blue-50 text-blue-700',
  approved: 'bg-amber-50 text-amber-700',
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-3 mb-2">
      <h1 class="text-xl font-semibold">资料中心</h1>
      <a href="/resources" target="_blank" rel="noopener" class="text-sm text-brand-deep hover:underline">查看官网资料中心 ↗</a>
    </div>
    <p class="mb-6 text-sm text-ink-secondary">资料按目录设置可见范围，保存后官网立即生效（不需要「发布网站」）。上传 PPT 导出的 PDF，访客看到的都是带其身份水印的副本。</p>

    <div v-if="loading" class="text-ink-tertiary">加载中…</div>
    <div v-else class="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
      <aside class="space-y-2">
        <button
          v-for="f in folders"
          :key="f._id"
          type="button"
          class="w-full text-left rounded-xl border px-4 py-3 transition-colors"
          :class="f._id === activeId ? 'bg-white border-brand shadow-card' : 'bg-white/70 border-line hover:border-brand/50'"
          @click="select(f._id!)"
        >
          <div class="flex items-center gap-2">
            <span class="flex-1 font-medium text-sm truncate">{{ f.name }}</span>
            <span class="text-xs text-ink-tertiary">{{ f.count }}</span>
          </div>
          <span class="mt-1 inline-block px-2 py-0.5 rounded-full text-xs" :class="VIS_CLASS[f.visibility]">{{ VISIBILITY_LABEL[f.visibility] }}</span>
        </button>
        <p v-if="!folders.length" class="text-sm text-ink-tertiary">还没有目录</p>
        <button v-if="canEdit" type="button" class="admin-btn-ghost w-full" @click="startNew">+ 新建目录</button>

        <form v-if="editing" class="admin-card p-4 space-y-3" @submit.prevent="saveFolder">
          <div>
            <label class="admin-label" for="f-name">目录名称</label>
            <input id="f-name" v-model="editing.name" class="admin-input" maxlength="50" required />
          </div>
          <div>
            <label class="admin-label" for="f-desc">说明</label>
            <textarea id="f-desc" v-model="editing.description" rows="2" class="admin-input" maxlength="300" />
          </div>
          <fieldset>
            <legend class="admin-label">可见范围</legend>
            <label v-for="v in visibilities" :key="v" class="flex items-start gap-2 py-1 text-sm cursor-pointer">
              <input v-model="editing.visibility" type="radio" :value="v" class="mt-1 accent-brand-deep" />
              <span>{{ VISIBILITY_LABEL[v] }}<span class="block text-xs text-ink-tertiary">{{ VISIBILITY_HINT[v] }}</span></span>
            </label>
          </fieldset>
          <div>
            <label class="admin-label" for="f-order">排序</label>
            <input id="f-order" v-model.number="editing.order" type="number" class="admin-input" />
          </div>
          <div class="flex gap-2 justify-end">
            <button type="button" class="admin-btn-ghost" @click="editing = null">取消</button>
            <button type="submit" class="admin-btn-primary" :disabled="busy">保存</button>
          </div>
        </form>
      </aside>

      <section v-if="active">
        <div class="flex flex-wrap items-center gap-3 mb-4">
          <h2 class="text-lg font-semibold">{{ active.name }}</h2>
          <span class="px-2 py-0.5 rounded-full text-xs" :class="VIS_CLASS[active.visibility]">{{ VISIBILITY_LABEL[active.visibility] }}</span>
          <template v-if="canEdit">
            <button type="button" class="text-sm text-brand-deep hover:underline" @click="startEdit(active)">修改目录</button>
            <button type="button" class="text-sm text-red-600 hover:underline" @click="deleteFolder(active)">删除目录</button>
            <RouterLink :to="`/materials/new?folder=${active._id}`" class="admin-btn-primary ml-auto">上传资料</RouterLink>
          </template>
        </div>
        <p v-if="active.description" class="mb-4 text-sm text-ink-secondary">{{ active.description }}</p>

        <div class="admin-card overflow-x-auto">
          <table class="admin-table">
            <thead>
              <tr><th>资料</th><th>文件</th><th>下载</th><th>状态</th><th>最后修改</th></tr>
            </thead>
            <tbody>
              <tr v-if="!materials.length"><td colspan="5" class="text-center text-ink-tertiary">该目录还没有资料</td></tr>
              <tr v-for="m in materials" :key="m._id" class="hover:bg-surface-base">
                <td>
                  <RouterLink :to="`/materials/${m._id}`" class="font-medium hover:text-brand-deep">{{ m.title }}</RouterLink>
                  <div v-if="m.description" class="text-xs text-ink-tertiary mt-0.5 line-clamp-1">{{ m.description }}</div>
                </td>
                <td class="text-xs text-ink-secondary whitespace-nowrap">{{ m.pages ? `${m.pages} 页 · ` : '' }}{{ formatSize(m.size) }}</td>
                <td class="text-xs whitespace-nowrap">{{ m.allowDownload ? '可申请' : '仅在线看' }}</td>
                <td>
                  <span class="px-2 py-0.5 rounded-full text-xs whitespace-nowrap" :class="m.status === 'published' ? 'bg-brand-soft text-brand-deep' : 'bg-surface-muted text-ink-secondary'">
                    {{ m.status === 'published' ? '上架' : '下架' }}
                  </span>
                </td>
                <td class="text-xs text-ink-secondary whitespace-nowrap">{{ formatTime(m.updatedAt) }}<br />{{ m.updatedBy }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section v-else class="admin-card p-8 text-center text-sm text-ink-secondary">先新建一个目录，再往里面上传资料。</section>
    </div>
  </div>
</template>
