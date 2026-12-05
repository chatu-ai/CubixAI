<script setup lang="ts">
import { useRouter } from 'vue-router'
import { signOut } from '../cloudbase'
import { session } from '../session'

const router = useRouter()
async function switchAccount() {
  await signOut().catch(() => {})
  Object.assign(session, { signedIn: false, email: '', role: null })
  router.replace('/login')
}
</script>

<template>
  <div class="max-w-md mx-auto pt-16 text-center">
    <h1 class="text-xl font-semibold">还没有后台权限</h1>
    <p class="mt-3 text-sm text-ink-secondary leading-relaxed">
      <template v-if="session.signedIn">你已用 {{ session.email || '该邮箱' }} 登录，但这个邮箱不在后台人员名单里。</template>
      <template v-else>登录状态已失效或后台服务暂时不可用。</template>
      请联系管理员把你的邮箱加入「后台人员」。
    </p>
    <button type="button" class="admin-btn-ghost mt-6" @click="switchAccount">换个邮箱登录</button>
  </div>
</template>
