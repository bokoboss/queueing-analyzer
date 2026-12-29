import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: '/queueing-analyzer/',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    fs: {
      deny: ['**/.git/**', '**/QA2/**', '**/legacy/**', '**/output/**', '.env', '.env.*', '*.{crt,pem}'],
    },
  },
  build: { chunkSizeWarningLimit: 2500 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
