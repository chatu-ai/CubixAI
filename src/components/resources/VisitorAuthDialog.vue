<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { useLocalePath } from '@/composables/useLocalePath'
import { errorMessage, portal, refreshVisitor, sendCode, verifyCode, visitorState } from '@/resources/portal'

/**
 * 资料中心登录与登记：邮箱验证码登录 → 没登记过就填写公司名称、姓名、联系电话。
 * 已登录未登记的访客打开时直接进入登记；已登记的访客可以修改登记信息。
 */
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; done: [] }>()
const lp = useLocalePath()

const step = ref<'email' | 'code' | 'register'>('email')
const email = ref('')
const code = ref('')
const busy = ref(false)
const error = ref('')
const countdown = ref(0)
const form = ref({ company: '', name: '', title: '', phone: '', agree: false })
let timer: ReturnType<typeof setInterval> | undefined

const editing = computed(() => Boolean(visitorState.visitor))

watch(
  () => props.open,
  (open) => {
    if (!open) return
    error.value = ''
    code.value = ''
    if (visitorState.email) {
      step.value = 'register'
      const v = visitorState.visitor
      // 已登记：电话只返回打码后的，修改时需重新填写
      form.value = { company: v?.company ?? '', name: v?.name ?? '', title: v?.title ?? '', phone: '', agree: Boolean(v) }
    } else {
      step.value = 'email'
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(timer))

function startCountdown() {
  countdown.value = 60
  clearInterval(timer)
  timer = setInterval(() => {
    if (--countdown.value <= 0) clearInterval(timer)
  }, 1000)
}

async function run(task: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await task()
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}

const send = () =>
  run(async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) throw new Error('请输入正确的邮箱')
    await sendCode(email.value)
    step.value = 'code'
    startCountdown()
  })

const verify = () =>
  run(async () => {
    if (!/^\d{4,8}$/.test(code.value.trim())) throw new Error('请输入邮件里的数字验证码')
    await verifyCode(code.value)
    if (visitorState.visitor) {
      emit('done')
      emit('close')
    } else {
      step.value = 'register'
    }
  })

const register = () =>
  run(async () => {
    if (!form.value.agree) throw new Error('请阅读并同意隐私政策')
    await portal('register', { profile: { ...form.value } })
    await refreshVisitor()
    emit('done')
    emit('close')
  })
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="visitor-auth-title">
      <div class="absolute inset-0 bg-black/40" @click="emit('close')" />
      <div class="relative w-full max-w-md rounded-2xl bg-white shadow-card-hover p-6 md:p-8 max-h-[90vh] overflow-y-auto">
        <button type="button" class="absolute top-4 right-4 text-ink-tertiary hover:text-ink-primary" aria-label="关闭" @click="emit('close')">
          <Icon icon="lucide:x" class="w-5 h-5" />
        </button>

        <template v-if="step !== 'register'">
          <h2 id="visitor-auth-title" class="text-xl font-semibold text-ink-primary">登录资料中心</h2>
          <p class="mt-2 text-sm text-ink-secondary">用邮箱验证码登录，无需设置密码。</p>
        </template>
        <template v-else>
          <h2 id="visitor-auth-title" class="text-xl font-semibold text-ink-primary">{{ editing ? '修改登记信息' : '登记信息' }}</h2>
          <p class="mt-2 text-sm text-ink-secondary leading-relaxed">
            {{ editing ? '修改后审核状态不变。' : '登记后即可查看「登录可看」的资料；「审核后可看」的资料需我们审核通过后开放，通常 1 个工作日内处理。' }}
          </p>
        </template>

        <form v-if="step === 'email'" class="mt-6 space-y-4" @submit.prevent="send">
          <div>
            <label for="va-email" class="block text-sm font-medium text-ink-primary mb-1">工作邮箱</label>
            <input id="va-email" v-model="email" type="email" autocomplete="email" class="va-input" placeholder="name@company.com" required />
          </div>
          <button type="submit" class="va-btn" :disabled="busy">{{ busy ? '发送中…' : '获取验证码' }}</button>
        </form>

        <form v-else-if="step === 'code'" class="mt-6 space-y-4" @submit.prevent="verify">
          <p class="text-sm text-ink-secondary">验证码已发送到 <span class="text-ink-primary">{{ email }}</span>，几分钟内有效。</p>
          <div>
            <label for="va-code" class="block text-sm font-medium text-ink-primary mb-1">验证码</label>
            <input id="va-code" v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" class="va-input tracking-widest" required />
          </div>
          <button type="submit" class="va-btn" :disabled="busy">{{ busy ? '登录中…' : '登录' }}</button>
          <div class="flex justify-between text-sm">
            <button type="button" class="text-ink-secondary hover:text-ink-primary" @click="step = 'email'">换个邮箱</button>
            <button type="button" class="text-brand-deep disabled:text-ink-tertiary" :disabled="countdown > 0 || busy" @click="send">
              {{ countdown > 0 ? `${countdown} 秒后可重发` : '重新发送' }}
            </button>
          </div>
        </form>

        <form v-else class="mt-6 space-y-4" @submit.prevent="register">
          <p class="text-sm text-ink-secondary">登录邮箱：<span class="text-ink-primary">{{ visitorState.email }}</span></p>
          <div>
            <label for="va-company" class="block text-sm font-medium text-ink-primary mb-1">公司名称 <span class="text-red-500">*</span></label>
            <input id="va-company" v-model="form.company" autocomplete="organization" maxlength="100" class="va-input" required />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="va-name" class="block text-sm font-medium text-ink-primary mb-1">姓名 <span class="text-red-500">*</span></label>
              <input id="va-name" v-model="form.name" autocomplete="name" maxlength="50" class="va-input" required />
            </div>
            <div>
              <label for="va-title" class="block text-sm font-medium text-ink-primary mb-1">职务</label>
              <input id="va-title" v-model="form.title" autocomplete="organization-title" maxlength="50" class="va-input" placeholder="选填" />
            </div>
          </div>
          <div>
            <label for="va-phone" class="block text-sm font-medium text-ink-primary mb-1">联系电话 <span class="text-red-500">*</span></label>
            <input id="va-phone" v-model="form.phone" type="tel" autocomplete="tel" class="va-input" :placeholder="editing ? `当前 ${visitorState.visitor?.phone}，修改请重新填写` : '手机号，或带区号的座机号'" required />
          </div>
          <label class="flex items-start gap-2 text-sm text-ink-secondary">
            <input v-model="form.agree" type="checkbox" class="mt-1 accent-brand-deep" />
            <span>
              我已阅读并同意
              <RouterLink :to="lp('/privacy')" target="_blank" class="text-brand-deep hover:underline">隐私政策</RouterLink>，
              同意软积木为提供资料和联系我而保存以上信息。
            </span>
          </label>
          <button type="submit" class="va-btn" :disabled="busy">{{ busy ? '提交中…' : editing ? '保存' : '提交登记' }}</button>
        </form>

        <p v-if="error" class="mt-4 text-sm text-red-600" role="alert">{{ error }}</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.va-input {
  @apply w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20;
}
.va-btn {
  @apply w-full rounded-lg bg-brand-deep px-4 py-2.5 text-sm font-medium text-white hover:bg-[#23794A] disabled:opacity-50;
}
</style>
