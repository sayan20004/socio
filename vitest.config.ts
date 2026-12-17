import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
  resolve: {
    alias: {
      '@social-ai/config': path.resolve(__dirname, 'packages/config/src/index.ts'),
      '@social-ai/types': path.resolve(__dirname, 'packages/types/src/index.ts'),
      '@social-ai/validation': path.resolve(__dirname, 'packages/validation/src/index.ts'),
      '@social-ai/database': path.resolve(__dirname, 'packages/database/src/index.ts'),
      '@social-ai/auth': path.resolve(__dirname, 'packages/auth/src/index.ts'),
      '@social-ai/storage': path.resolve(__dirname, 'packages/storage/src/index.ts'),
      '@social-ai/integrations': path.resolve(__dirname, 'packages/integrations/src/index.ts'),
      '@social-ai/ai': path.resolve(__dirname, 'packages/ai/src/index.ts'),
    },
  },
});
