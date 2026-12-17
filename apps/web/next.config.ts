import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

function loadRootEnvFile() {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const isRoot =
      fs.existsSync(path.join(dir, 'apps')) && fs.existsSync(path.join(dir, 'packages'));
    if (isRoot) {
      const envPath = path.join(dir, '.env');
      if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
        process.loadEnvFile(envPath);
      }
      return;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

loadRootEnvFile();

const nextConfig: NextConfig = {
  transpilePackages: [
    '@social-ai/config',
    '@social-ai/types',
    '@social-ai/validation',
    '@social-ai/database',
    '@social-ai/auth',
    '@social-ai/storage',
    '@social-ai/integrations',
    '@social-ai/ai',
  ],
  serverExternalPackages: ['mongoose'],
  images: {
    unoptimized: true,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },
};

export default nextConfig;
