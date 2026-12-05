import { createRouter, createWebHashHistory } from 'vue-router'
import { isConfigured } from './cloudbase'
import { isAdmin, loadSession, session } from './session'

// 用 # 地址（/mgr/#/articles），COS 静态网站上刷新页面不会找不到文件
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/articles' },
    { path: '/login', name: 'login', component: () => import('./views/LoginView.vue'), meta: { public: true } },
    { path: '/no-access', name: 'no-access', component: () => import('./views/NoAccessView.vue'), meta: { public: true } },
    { path: '/articles', name: 'articles', component: () => import('./views/ArticleListView.vue') },
    { path: '/articles/:id', name: 'article', component: () => import('./views/ArticleEditView.vue') },
    { path: '/cases', name: 'cases', component: () => import('./views/CaseListView.vue') },
    { path: '/cases/:id', name: 'case', component: () => import('./views/CaseEditView.vue') },
    { path: '/materials', name: 'materials', component: () => import('./views/MaterialListView.vue') },
    { path: '/materials/:id', name: 'material', component: () => import('./views/MaterialEditView.vue') },
    { path: '/visitors', name: 'visitors', component: () => import('./views/VisitorListView.vue') },
    { path: '/downloads', name: 'downloads', component: () => import('./views/DownloadListView.vue') },
    { path: '/publish', name: 'publish', component: () => import('./views/PublishView.vue') },
    { path: '/people', name: 'people', component: () => import('./views/PeopleView.vue'), meta: { adminOnly: true } },
    { path: '/:pathMatch(.*)*', redirect: '/articles' },
  ],
})

router.beforeEach(async (to) => {
  if (!isConfigured) return to.name === 'login' ? true : { name: 'login' }
  if (!session.loaded) {
    try {
      await loadSession()
    } catch {
      // 云函数暂时不可用时也能看到登录页和错误提示
      session.loaded = true
    }
  }
  if (to.meta.public) return true
  if (!session.signedIn) return { name: 'login', query: { next: to.fullPath } }
  if (!session.role) return { name: 'no-access' }
  if (to.meta.adminOnly && !isAdmin.value) return { name: 'articles' }
  return true
})

export default router
