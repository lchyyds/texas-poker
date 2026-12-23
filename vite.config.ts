import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// 部署在 http://8.133.177.242/poker/ 子路径下
export default defineConfig({
  base: '/poker/',
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
})
