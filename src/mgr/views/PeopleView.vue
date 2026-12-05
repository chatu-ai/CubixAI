<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from '../cloudbase'
import { toast, toastError } from '../notice'
import { session } from '../session'
import { ROLE_HINT, ROLE_LABEL, formatTime, type AdminUser, type Role } from '../types'

const rows = ref<AdminUser[]>([])
const loading = ref(true)
const editing = ref<AdminUser | null>(null)
const busy = ref(false)
const roles = Object.keys(ROLE_LABEL) as Role[]

async function load() {
  try {
    rows.value = await api<AdminUser[]>('listAdmins')
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

const startNew = () => (editing.value = { email: '', role: 'viewer', name: '' })
const startEdit = (u: AdminUser) => (editing.value = { ...u })

async function save() {
  if (!editing.value) return
  busy.value = true
  try {
    const { _id, email, role, name } = editing.value
    await api('saveAdmin', { id: _id, admin: { email, role, name } })
    toast('已保存')
    editing.value = null
    await load()
  } catch (e) {
    toastError(e)
  } finally {
    busy.value = false
  }
}

async function remove(u: AdminUser) {
  if (!window.confirm(`确定移除 ${u.email} 的后台权限吗？`)) return
  try {
    await api('deleteAdmin', { id: u._id })
    toast('已移除')
    await load()
  } catch (e) {
    toastError(e)
  }
}
</script>

<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <h1 class="text-xl font-semibold">后台人员</h1>
      <button type="button" class="admin-btn-primary ml-auto" @click="startNew">添加人员</button>
    </div>

    <div class="grid sm:grid-cols-3 gap-3 mb-6">
      <div v-for="r in roles" :key="r" class="admin-card p-4">
        <div class="font-medium text-sm">{{ ROLE_LABEL[r] }}</div>
        <div class="mt-1 text-xs text-ink-secondary leading-relaxed">{{ ROLE_HINT[r] }}</div>
      </div>
    </div>

    <form v-if="editing" class="admin-card p-5 mb-6 grid sm:grid-cols-4 gap-4 items-end" @submit.prevent="save">
      <div class="sm:col-span-2">
        <label class="admin-label" for="email">邮箱</label>
        <input id="email" v-model="editing.email" type="email" class="admin-input" required />
      </div>
      <div>
        <label class="admin-label" for="name">姓名</label>
        <input id="name" v-model="editing.name" class="admin-input" placeholder="可不填" />
      </div>
      <div>
        <label class="admin-label" for="role">权限</label>
        <select id="role" v-model="editing.role" class="admin-input">
          <option v-for="r in roles" :key="r" :value="r">{{ ROLE_LABEL[r] }}</option>
        </select>
      </div>
      <div class="sm:col-span-4 flex gap-2 justify-end">
        <button type="button" class="admin-btn-ghost" @click="editing = null">取消</button>
        <button type="submit" class="admin-btn-primary" :disabled="busy">保存</button>
      </div>
      <p class="sm:col-span-4 admin-hint -mt-2">对方用这个邮箱收验证码登录后台，不需要另外注册。</p>
    </form>

    <div class="admin-card overflow-x-auto">
      <table class="admin-table">
        <thead>
          <tr><th>邮箱</th><th>姓名</th><th>权限</th><th>最近登录</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-if="loading"><td colspan="5" class="text-center text-ink-tertiary">加载中…</td></tr>
          <tr v-for="u in rows" :key="u._id">
            <td>{{ u.email }}<span v-if="u.email === session.email" class="ml-2 text-xs text-ink-tertiary">（你）</span></td>
            <td>{{ u.name }}</td>
            <td>{{ ROLE_LABEL[u.role] }}</td>
            <td class="text-xs text-ink-secondary whitespace-nowrap">{{ formatTime(u.lastLoginAt) || '未登录过' }}</td>
            <td class="text-right whitespace-nowrap">
              <button type="button" class="text-brand-deep text-sm hover:underline" @click="startEdit(u)">修改</button>
              <button v-if="u.email !== session.email" type="button" class="ml-3 text-red-600 text-sm hover:underline" @click="remove(u)">移除</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
