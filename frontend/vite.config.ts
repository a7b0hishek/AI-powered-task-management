import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/static/react/' : '/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(fileURLToPath(new URL('.', import.meta.url)), 'src') } },
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
  build: {
    outDir: '../GenAI_app/static/react',
    emptyOutDir: true,
  },
}))
