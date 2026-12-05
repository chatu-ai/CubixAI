<script setup lang="ts">
import { MAIN_SITE_URL } from '@/cms/client'
</script>

<template>
  <div class="min-h-screen flex flex-col">
    <header class="bg-white/90 backdrop-blur border-b border-line sticky top-0 z-30">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center gap-4">
        <a :href="MAIN_SITE_URL" class="flex items-center gap-2 shrink-0" aria-label="软积木 CubixAI 官网">
          <img src="/favicon.svg" alt="" class="w-8 h-8" />
          <span class="font-semibold text-ink-primary">软积木 CubixAI</span>
        </a>
        <RouterLink to="/" class="text-sm text-ink-secondary hover:text-brand-deep">资料中心</RouterLink>
        <a :href="MAIN_SITE_URL" class="ml-auto text-sm text-ink-secondary hover:text-brand-deep">返回官网</a>
      </div>
    </header>
    <main class="flex-1">
      <RouterView />
    </main>
    <footer class="border-t border-line bg-white py-6 text-center text-xs text-ink-tertiary">
      © 软积木（北京）科技有限公司 ·
      <a :href="`${MAIN_SITE_URL}/privacy`" target="_blank" rel="noopener" class="hover:text-brand-deep">隐私政策</a> ·
      <a :href="`${MAIN_SITE_URL}/contact`" target="_blank" rel="noopener" class="hover:text-brand-deep">联系我们</a>
    </footer>
  </div>
</template>
