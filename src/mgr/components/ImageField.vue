<script setup lang="ts">
import { ref } from 'vue'
import { uploadImage } from '../cloudbase'
import { toastError } from '../notice'

const model = defineModel<string>({ required: true })
defineProps<{ disabled?: boolean; previewSrc?: string }>()

const busy = ref(false)
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = true
  try {
    model.value = await uploadImage(file)
  } catch (err) {
    toastError(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex items-start gap-3">
    <div class="w-32 h-20 shrink-0 rounded-lg border border-line bg-surface-muted overflow-hidden flex items-center justify-center text-xs text-ink-tertiary">
      <img v-if="previewSrc || model" :src="previewSrc || model" alt="" class="w-full h-full object-cover" />
      <span v-else>无图片</span>
    </div>
    <div class="flex-1 min-w-0 space-y-2">
      <input v-model="model" class="admin-input" :disabled="disabled" placeholder="上传后自动填入地址" />
      <div v-if="!disabled" class="flex gap-2">
        <label class="admin-btn-ghost cursor-pointer" :class="{ 'opacity-50 pointer-events-none': busy }">
          {{ busy ? '上传中…' : '上传图片' }}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" @change="onFile" />
        </label>
        <button v-if="model" type="button" class="admin-btn-ghost" @click="model = ''">移除</button>
      </div>
    </div>
  </div>
</template>
