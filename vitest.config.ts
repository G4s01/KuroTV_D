import path from 'path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    maxWorkers: 2,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: [
      '_KuroTV_M_ref/**',
      '_KuroTV_S_ref/**',
      '_KuroTV_C_ref/**',
      'KuroTV_C_ref/**',
      'node_modules/**',
      'dist/**',
    ],
  },
});
