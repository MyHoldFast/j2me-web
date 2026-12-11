import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// 创作台前端独立于游戏服务端：开发时把 /studio/api 代理到创作台后端（8920），
// 生产构建产物由创作台后端在 /studio/ 托管。
export default defineConfig({
  base: '/studio/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@empire/studio-shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          antd: ['antd', '@ant-design/icons'],
          data: ['@tanstack/react-query', 'zustand', 'immer'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/studio/api': { target: 'http://127.0.0.1:8920', changeOrigin: true },
      '/studio/assets': { target: 'http://127.0.0.1:8920', changeOrigin: true },
      '/studio/branding': { target: 'http://127.0.0.1:8920', changeOrigin: true },
    },
  },
});
