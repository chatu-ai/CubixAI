import { reactive } from 'vue'

/** 页面右上角的提示（保存成功、出错原因等） */
export const notice = reactive<{ text: string; kind: 'ok' | 'error'; id: number }>({ text: '', kind: 'ok', id: 0 })

export function toast(text: string, kind: 'ok' | 'error' = 'ok') {
  const id = ++notice.id
  Object.assign(notice, { text, kind })
  setTimeout(() => {
    if (notice.id === id) notice.text = ''
  }, kind === 'error' ? 6000 : 2500)
}

export function toastError(e: unknown) {
  toast(e instanceof Error ? e.message : String(e), 'error')
}
