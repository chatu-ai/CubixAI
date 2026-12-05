<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import { getImageUrl } from '@/utils/image'
import ImageField from '../components/ImageField.vue'
import { api } from '../cloudbase'
import { toast, toastError } from '../notice'
import { canEdit } from '../session'
import { CASE_CATEGORY_LABEL, formatTime, type CaseRecord } from '../types'
import iconSubset from '@/icons/iconify-subset.json'

// 官网只打包了源码里用到的图标（npm run icons:generate），后台只能从这些图标里选，否则官网显示不出来
const BUNDLED_ICONS = (iconSubset as { prefix: string; icons: Record<string, unknown> }[])
  .filter((c) => c.prefix === 'lucide')
  .flatMap((c) => Object.keys(c.icons).map((n) => `lucide:${n}`))
  .sort()

const route = useRoute()
const router = useRouter()

const blank = (): CaseRecord => ({
  caseId: '',
  title: '',
  client: '',
  subtitle: '',
  location: '',
  tag: '',
  category: 'enterprise',
  icon: 'lucide:building',
  image: '',
  background: '',
  pain: [],
  solution: [],
  solved: [],
  effect: '',
  result: '',
  metrics: [],
  status: 'published',
  order: 0,
})

const id = computed(() => (route.params.id === 'new' ? '' : String(route.params.id)))
const form = ref<CaseRecord>(blank())
const saved = ref('')
const loading = ref(true)
const busy = ref(false)
const readonly = computed(() => !canEdit.value)
const dirty = computed(() => !readonly.value && JSON.stringify(form.value) !== saved.value)
const imagePreview = computed(() => (form.value.image && !/^https:\/\//.test(form.value.image) ? getImageUrl(form.value.image) : ''))

// 痛点、方案、成效：一行一条
const lines = (field: 'pain' | 'solution' | 'solved') =>
  computed({
    get: () => form.value[field].join('\n'),
    set: (v: string) => (form.value[field] = v.split('\n')),
  })
const pain = lines('pain')
const solution = lines('solution')
const solved = lines('solved')

onMounted(async () => {
  try {
    if (id.value) {
      form.value = { ...blank(), ...(await api<CaseRecord>('getCase', { id: id.value })) }
    } else {
      // 新案例默认排在最后、编号顺延
      const all = await api<CaseRecord[]>('listCases')
      form.value.order = all.reduce((m, c) => Math.max(m, c.order || 0), 0) + 10
      const nums = all.map((c) => Number(/^c(\d+)$/.exec(c.caseId)?.[1] ?? 0))
      form.value.caseId = `c${Math.max(11, ...nums) + 1}`
    }
  } catch (e) {
    toastError(e)
  } finally {
    saved.value = JSON.stringify(form.value)
    loading.value = false
  }
})

onBeforeRouteLeave(() => (dirty.value ? window.confirm('有未保存的修改，确定离开吗？') : true))

async function save() {
  busy.value = true
  try {
    const res = await api<{ id: string }>('saveCase', { id: id.value || undefined, item: form.value })
    form.value = { ...blank(), ...(await api<CaseRecord>('getCase', { id: res.id })) }
    saved.value = JSON.stringify(form.value)
    toast('已保存，点「发布网站」后上线')
    if (!id.value) router.replace(`/cases/${res.id}`)
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (!window.confirm(`确定删除「${form.value.title || form.value.client}」吗？删除后无法恢复。只想暂时不显示可以把状态改为「隐藏」。`)) return
  busy.value = true
  try {
    await api('deleteCase', { id: id.value })
    saved.value = JSON.stringify(form.value)
    toast('已删除，点「发布网站」后从官网下线')
    router.replace('/cases')
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

const addMetric = () => form.value.metrics.push({ label: '', value: '' })
const removeMetric = (i: number) => form.value.metrics.splice(i, 1)
</script>

<template>
  <div v-if="loading" class="text-ink-tertiary">加载中…</div>
  <div v-else>
    <div class="flex flex-wrap items-center gap-3 mb-6">
      <RouterLink to="/cases" class="text-sm text-ink-secondary hover:text-ink-primary">← 案例列表</RouterLink>
      <h1 class="text-xl font-semibold">{{ id ? (readonly ? '查看案例' : '编辑案例') : '新建案例' }}</h1>
      <div v-if="!readonly" class="ml-auto flex gap-2">
        <button v-if="id" type="button" class="admin-btn-danger" :disabled="busy" @click="remove">删除</button>
        <button type="button" class="admin-btn-primary" :disabled="busy" @click="save">保存</button>
      </div>
    </div>

    <p v-if="readonly" class="mb-4 text-sm text-ink-secondary">你的权限是「只读」，可以查看但不能修改。</p>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 space-y-5">
        <div class="grid sm:grid-cols-2 gap-4">
          <div class="sm:col-span-2">
            <label class="admin-label" for="title">标题</label>
            <input id="title" v-model="form.title" class="admin-input" :disabled="readonly" />
          </div>
          <div>
            <label class="admin-label" for="client">客户名称</label>
            <input id="client" v-model="form.client" class="admin-input" :disabled="readonly" />
          </div>
          <div>
            <label class="admin-label" for="tag">标签</label>
            <input id="tag" v-model="form.tag" class="admin-input" :disabled="readonly" placeholder="如：央企办公" />
          </div>
          <div>
            <label class="admin-label" for="subtitle">副标题</label>
            <input id="subtitle" v-model="form.subtitle" class="admin-input" :disabled="readonly" placeholder="可不填" />
          </div>
          <div>
            <label class="admin-label" for="location">地点</label>
            <input id="location" v-model="form.location" class="admin-input" :disabled="readonly" placeholder="可不填" />
          </div>
        </div>

        <div>
          <label class="admin-label" for="result">一句话成果</label>
          <input id="result" v-model="form.result" class="admin-input" :disabled="readonly" />
          <p class="admin-hint">显示在案例卡片上。</p>
        </div>
        <div>
          <label class="admin-label" for="background">项目背景</label>
          <textarea id="background" v-model="form.background" rows="3" class="admin-input" :disabled="readonly" />
        </div>
        <div>
          <label class="admin-label" for="pain">客户痛点</label>
          <textarea id="pain" v-model="pain" rows="4" class="admin-input" :disabled="readonly" />
          <p class="admin-hint">一行一条。</p>
        </div>
        <div>
          <label class="admin-label" for="solution">解决方案</label>
          <textarea id="solution" v-model="solution" rows="5" class="admin-input" :disabled="readonly" />
          <p class="admin-hint">一行一条。</p>
        </div>
        <div>
          <label class="admin-label" for="solved">解决了什么</label>
          <textarea id="solved" v-model="solved" rows="3" class="admin-input" :disabled="readonly" />
          <p class="admin-hint">一行一条，可不填。</p>
        </div>
        <div>
          <label class="admin-label" for="effect">项目成效</label>
          <textarea id="effect" v-model="form.effect" rows="3" class="admin-input" :disabled="readonly" />
        </div>
        <div>
          <span class="admin-label">关键指标</span>
          <div class="space-y-2">
            <div v-for="(m, i) in form.metrics" :key="i" class="flex gap-2">
              <input v-model="m.label" class="admin-input" :disabled="readonly" placeholder="名称，如：标书撰写" />
              <input v-model="m.value" class="admin-input" :disabled="readonly" placeholder="数值，如：缩短周期" />
              <button v-if="!readonly" type="button" class="admin-btn-ghost px-3" aria-label="删除指标" @click="removeMetric(i)">✕</button>
            </div>
          </div>
          <button v-if="!readonly" type="button" class="mt-2 text-sm text-brand-deep hover:underline" @click="addMetric">+ 添加指标</button>
        </div>
      </div>

      <div class="space-y-5">
        <div class="admin-card p-5 space-y-5">
          <div>
            <label class="admin-label" for="status">状态</label>
            <select id="status" v-model="form.status" class="admin-input" :disabled="readonly">
              <option value="published">展示</option>
              <option value="hidden">隐藏</option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="category">分类</label>
            <select id="category" v-model="form.category" class="admin-input" :disabled="readonly">
              <option v-for="(label, value) in CASE_CATEGORY_LABEL" :key="value" :value="value">{{ label }}</option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="order">排序</label>
            <input id="order" v-model.number="form.order" type="number" class="admin-input" :disabled="readonly" />
            <p class="admin-hint">数字小的排在前面。</p>
          </div>
          <div>
            <label class="admin-label" for="caseId">案例编号</label>
            <input id="caseId" v-model="form.caseId" class="admin-input" :disabled="readonly || Boolean(id)" />
            <p class="admin-hint">用于对应外语译文和首页精选，创建后不能改。</p>
          </div>
          <div>
            <label class="admin-label" for="icon">图标</label>
            <div class="flex items-center gap-2">
              <Icon :icon="form.icon" class="w-6 h-6 text-brand-deep shrink-0" />
              <select id="icon" v-model="form.icon" class="admin-input" :disabled="readonly">
                <option v-if="form.icon && !BUNDLED_ICONS.includes(form.icon)" :value="form.icon">{{ form.icon }}（官网未打包）</option>
                <option v-for="name in BUNDLED_ICONS" :key="name" :value="name">{{ name.slice(7) }}</option>
              </select>
            </div>
            <p class="admin-hint">只能选官网已打包的图标；需要新图标请联系开发加入。</p>
          </div>
          <div>
            <span class="admin-label">案例图片</span>
            <ImageField v-model="form.image" :preview-src="imagePreview" :disabled="readonly" />
          </div>
        </div>
        <p v-if="form.updatedAt" class="text-xs text-ink-tertiary">最后修改：{{ formatTime(form.updatedAt) }} {{ form.updatedBy }}</p>
      </div>
    </div>
  </div>
</template>
