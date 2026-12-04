import { InstagramAdapter } from '../types';
import { ApifyInstagramAdapter } from './ApifyInstagramAdapter';
import { InstagrapiInstagramAdapter } from './InstagrapiInstagramAdapter';
import { MockInstagramAdapter } from './MockInstagramAdapter';

export type InstagramAdapterProvider = 'instagrapi' | 'apify' | 'mock';

export function createInstagramAdapter(provider?: InstagramAdapterProvider): InstagramAdapter {
  const mode = (
    provider ||
    (process.env.INSTAGRAM_ADAPTER || 'instagrapi').trim().toLowerCase()
  ) as InstagramAdapterProvider;
  if (mode === 'mock') {
    return new MockInstagramAdapter();
  }
  if (mode === 'apify') {
    return new ApifyInstagramAdapter();
  }
  return new InstagrapiInstagramAdapter();
}
