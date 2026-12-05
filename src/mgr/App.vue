<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { signOut } from './cloudbase'
import { notice, toastError } from './notice'
import { isAdmin, session } from './session'
import { ROLE_LABEL } from './types'

const route = useRoute()
const router = useRouter()
const showNav = computed(() => session.signedIn && session.role && !route.meta.public)

const nav = computed(() => [
  { to: '/articles', label: 'AI 洞察文章', match: 'article' },
  { to: '/cases', label: '客户案例', match: 'case' },
  { to: '/materials', label: '资料中心', match: 'material' },
  { to: '/visitors', label: '访客审核', match: 'visitors' },
  { to: '/downloads', label: '下载申请', match: 'downloads' },
  { to: '/publish', label: '发布网站', match: 'publish' },
  ...(isAdmin.value ? [{ to: '/people', label: '后台人员', match: 'people' }] : []),
])

async function logout() {
  try {
    await signOut()
  } catch (e) {
    toastError(e)
  }
  Object.assign(session, { signedIn: false, email: '', role: null })
  router.replace('/login')
}
</script>

<template>
  <div class="min-h-screen bg-surface-base text-ink-primary">
    <header v-if="showNav" class="sticky top-0 z-20 bg-white border-b border-line">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center gap-4">
        <span class="font-semibold whitespace-nowrap">软积木网站后台</span>
        <nav class="flex gap-1 overflow-x-auto">
          <RouterLink
            v-for="item in nav"
            :key="item.to"
            :to="item.to"
            class="px-3 py-1.5 rounded-lg text-sm whitespace-nowrap"
            :class="String(route.name).startsWith(item.match) ? 'bg-brand-soft text-brand-deep font-medium' : 'text-ink-secondary hover:bg-surface-muted'"
          >
            {{ item.label }}
          </RouterLink>
        </nav>
        <div class="ml-auto flex items-center gap-3 text-sm">
          <span class="hidden sm:inline text-ink-secondary">{{ session.email }}</span>
          <span v-if="session.role" class="px-2 py-0.5 rounded-full bg-surface-muted text-xs text-ink-secondary">{{ ROLE_LABEL[session.role] }}</span>
          <button type="button" class="text-ink-secondary hover:text-ink-primary" @click="logout">退出</button>
        </div>
      </div>
    </header>

    <main class="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <RouterView />
    </main>

    <div
      v-if="notice.text"
      role="status"
      class="fixed top-4 right-4 z-50 max-w-sm px-4 py-3 rounded-xl shadow-card-hover text-sm"
      :class="notice.kind === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-white text-ink-primary border border-line'"
    >
      {{ notice.text }}
    </div>
  </div>
</template>

<style>
.admin-input {
  @apply w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-surface-muted disabled:text-ink-secondary;
}
.admin-label {
  @apply block text-sm font-medium text-ink-primary mb-1;
}
.admin-hint {
  @apply mt-1 text-xs text-ink-tertiary;
}
.admin-btn-primary {
  @apply inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed bg-brand-deep text-white hover:bg-[#23794A];
}
.admin-btn-ghost {
  @apply inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-line bg-white text-ink-primary hover:bg-surface-muted;
}
.admin-btn-danger {
  @apply inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-red-200 bg-white text-red-600 hover:bg-red-50;
}
.admin-card {
  @apply rounded-2xl bg-white border border-line shadow-card;
}
.admin-table {
  @apply w-full text-sm;
}
.admin-table th {
  @apply px-4 py-3 text-left font-medium text-ink-secondary bg-surface-muted whitespace-nowrap;
}
.admin-table td {
  @apply px-4 py-3 border-t border-line align-top;
}
</style>
