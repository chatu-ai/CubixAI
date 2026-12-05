/**
 * 资料中心与后台网站（部署在自建服务器上，和官网分开）：
 *   cms-site/index.html      → /        资料中心（src/portal/）
 *   cms-site/mgr/index.html  → /mgr/    网站后台（src/mgr/）
 * 构建：npm run build:cms，输出到 dist-cms/，由 server/ 的服务提供。
 * 本地开发：先在 server/ 里 npm start（默认 8787 端口），再 npm run dev:cms，接口请求会转发过去。
 */
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const backend = process.env.CMS_DEV_BACKEND || 'http://localhost:8787'

export default defineConfig({
  root: r('./cms-site'),
  publicDir: r('./cms-site/public'),
  envDir: r('.'),
  plugins: [vue()],
  build: {
    outDir: r('./dist-cms'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        portal: r('./cms-site/index.html'),
        mgr: r('./cms-site/mgr/index.html'),
      },
    },
  },
  resolve: {
    alias: {
      '@': r('./src'),
    },
  },
  server: {
    port: 5174,
    proxy: Object.fromEntries(['/api', '/files', '/upload', '/uploads'].map((p) => [p, { target: backend, changeOrigin: false }])),
  },
})
