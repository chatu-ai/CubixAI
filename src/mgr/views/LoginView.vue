<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isConfigured, sendLoginCode, verifyLoginCode } from '../cloudbase'
import { toastError } from '../notice'
import { loadSession, session } from '../session'

const route = useRoute()
const router = useRouter()

const email = ref('')
const code = ref('')
const step = ref<'email' | 'code'>('email')
const busy = ref(false)
const countdown = ref(0)
let timer: ReturnType<typeof setInterval> | undefined

function startCountdown() {
  countdown.value = 60
  clearInterval(timer)
  timer = setInterval(() => {
    if (--countdown.value <= 0) clearInterval(timer)
  }, 1000)
}
onBeforeUnmount(() => clearInterval(timer))

async function send() {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) return toastError('请输入正确的邮箱')
  busy.value = true
  try {
    await sendLoginCode(email.value)
    step.value = 'code'
    startCountdown()
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function verify() {
  if (!/^\d{4,8}$/.test(code.value.trim())) return toastError('请输入邮件里的数字验证码')
  busy.value = true
  try {
    await verifyLoginCode(code.value)
    await loadSession()
    if (!session.role) return router.replace('/no-access')
    const next = typeof route.query.next === 'string' ? route.query.next : '/articles'
    router.replace(next)
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="max-w-sm mx-auto pt-16">
    <h1 class="text-2xl font-semibold text-center">软积木网站后台</h1>
    <p class="mt-2 text-sm text-ink-secondary text-center">用邮箱验证码登录</p>

    <div v-if="!isConfigured" class="admin-card mt-8 p-6 text-sm text-ink-secondary leading-relaxed">
      后台尚未连接 CloudBase：构建时需要配置 <code>VITE_CLOUDBASE_ENV</code> 等环境变量，详见仓库里的
      <code>cloudbase/README.md</code>。
    </div>

    <form v-else-if="step === 'email'" class="admin-card mt-8 p-6 space-y-4" @submit.prevent="send">
      <div>
        <label class="admin-label" for="email">邮箱</label>
        <input id="email" v-model="email" type="email" autocomplete="email" class="admin-input" placeholder="name@company.com" required />
      </div>
      <button type="submit" class="admin-btn-primary w-full" :disabled="busy">{{ busy ? '发送中…' : '获取验证码' }}</button>
    </form>

    <form v-else class="admin-card mt-8 p-6 space-y-4" @submit.prevent="verify">
      <p class="text-sm text-ink-secondary">验证码已发送到 <span class="text-ink-primary">{{ email }}</span>，几分钟内有效。</p>
      <div>
        <label class="admin-label" for="code">验证码</label>
        <input id="code" v-model="code" inputmode="numeric" autocomplete="one-time-code" class="admin-input tracking-widest" maxlength="8" required />
      </div>
      <button type="submit" class="admin-btn-primary w-full" :disabled="busy">{{ busy ? '登录中…' : '登录' }}</button>
      <div class="flex justify-between text-sm">
        <button type="button" class="text-ink-secondary hover:text-ink-primary" @click="step = 'email'">换个邮箱</button>
        <button type="button" class="text-brand-deep disabled:text-ink-tertiary" :disabled="countdown > 0 || busy" @click="send">
          {{ countdown > 0 ? `${countdown} 秒后可重发` : '重新发送' }}
        </button>
      </div>
    </form>
  </div>
</template>
