import { createRouter, createWebHistory } from 'vue-router'

// 资料中心是独立网站：/ 资料列表，/view/<资料编号> 在线查看（服务器对其他地址都返回 index.html）
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'resources', component: () => import('./views/ResourcesView.vue') },
    { path: '/view/:materialId', name: 'viewer', component: () => import('./views/ViewerView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

export default router
