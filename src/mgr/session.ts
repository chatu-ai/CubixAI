import { computed, reactive } from 'vue'
import { api, isSignedIn } from './cloudbase'
import type { Role } from './types'

export const session = reactive<{ loaded: boolean; signedIn: boolean; email: string; role: Role | null }>({
  loaded: false,
  signedIn: false,
  email: '',
  role: null,
})

const LEVEL: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 }
export const canEdit = computed(() => (session.role ? LEVEL[session.role] >= 2 : false))
export const isAdmin = computed(() => session.role === 'admin')

/** 刷新登录状态和角色 */
export async function loadSession(): Promise<void> {
  session.signedIn = await isSignedIn()
  if (session.signedIn) {
    const me = await api<{ email: string; role: Role | null }>('me')
    session.email = me.email
    session.role = me.role
  } else {
    session.email = ''
    session.role = null
  }
  session.loaded = true
}
