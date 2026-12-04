import { collectionResponseFromSummary } from './collectionCycleTypes';
import { registerSingleMonitoredInstagramProfile } from './registerSingleMonitoredInstagramProfile';
import { InstagramCollectorService } from './InstagramCollectorService';
import type { InstagramCollectProvider } from './adminInstagramCollectRoute';
import type { CollectionCycleSummary } from './collectionCycleTypes';
import type { MonitoredInstagramProfile } from '../../types';

export type RegisterAndCollectInput = {
  username: string;
  venueId?: string;
  provider?: InstagramCollectProvider;
  maxStoriesPerRun?: number;
};

export type RegisterAndCollectResult = {
  register: {
    status: 'created' | 'already_monitored';
    profile: MonitoredInstagramProfile;
    venueId?: string;
    message: string;
  };
  collection: ReturnType<typeof collectionResponseFromSummary>;
  summary: CollectionCycleSummary;
  provider: InstagramCollectProvider;
};

export async function registerAndCollectInstagram(
  input: RegisterAndCollectInput
): Promise<RegisterAndCollectResult> {
  const username = input.username.trim().replace(/^@+/, '').toLowerCase();
  if (!username) {
    throw new Error('username é obrigatório');
  }
  const provider: InstagramCollectProvider = input.provider === 'apify' ? 'apify' : 'instagrapi';

  const reg = await registerSingleMonitoredInstagramProfile({
    username,
    venueId: input.venueId,
    active: true,
  });
  const registerPart =
    reg.status === 'created'
      ? {
          status: 'created' as const,
          profile: reg.profile,
          venueId: reg.venueId,
          message: `@${username} cadastrado → ${reg.venueId}`,
        }
      : {
          status: 'already_monitored' as const,
          profile: reg.profile,
          venueId: reg.profile.venueId,
          message: `@${username} já estava monitorado`,
        };

  const collector = InstagramCollectorService.createForProvider(provider);
  const summary = await collector.runCollectionCycle({
    username,
    maxStoriesPerRun: input.maxStoriesPerRun,
  });
  const collection = collectionResponseFromSummary(summary);

  return {
    register: registerPart,
    collection,
    summary,
    provider,
  };
}