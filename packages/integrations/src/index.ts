import type { SocialProvider } from '@social-ai/types';
import type { SocialPlatformAdapter } from './adapters/types';
import { FacebookPageAdapter } from './facebook/adapter';
import { InstagramProfessionalAdapter } from './instagram/adapter';

const facebookAdapter = new FacebookPageAdapter();
const instagramAdapter = new InstagramProfessionalAdapter();

export function getPlatformAdapter(provider: SocialProvider): SocialPlatformAdapter {
  switch (provider) {
    case 'facebook':
      return facebookAdapter;
    case 'instagram':
      return instagramAdapter;
    default: {
      const exhaustive: never = provider;
      throw new Error(`Unsupported social provider: ${String(exhaustive)}`);
    }
  }
}

export * from './adapters/types';
export * from './meta-oauth';
export { FacebookPageAdapter } from './facebook/adapter';
export { InstagramProfessionalAdapter } from './instagram/adapter';
