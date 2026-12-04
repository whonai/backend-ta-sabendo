import type { Request, Response } from 'express';
import { collectionResponseFromSummary } from './collectionCycleTypes';
import { writeInstagramError } from './instagramApiErrors';

export type InstagramCollectProvider = 'instagrapi' | 'apify';

function normalizeCollectUsername(raw: unknown): string | undefined {
  if (raw == null || raw === '') return undefined;
  return String(raw).trim().replace(/^@/, '').toLowerCase() || undefined;
}

function parseSyncFlag(req: Request): boolean {
  return (
    String(req.query.sync ?? req.body?.sync ?? '')
      .trim()
      .toLowerCase() === 'true'
  );
}

function parseMaxStories(req: Request): number {
  const maxStories = Number(req.query.maxStories ?? req.body?.maxStories ?? 1);
  return Number.isFinite(maxStories) ? Math.max(1, maxStories) : 1;
}

/** Mesmo contrato de POST /instagram/collect-once, com provedor de fetch configurável. */
export async function handleAdminInstagramCollectOnce(
  req: Request,
  res: Response,
  provider: InstagramCollectProvider
): Promise<void> {
  const username = normalizeCollectUsername(req.query.username ?? req.body?.username);
  const sync = parseSyncFlag(req);
  const routeLabel =
    provider === 'apify' ? '/api/admin/instagram/collect-once-apify' : '/api/admin/instagram/collect-once';

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram] Coleta manual via POST ${routeLabel}${
      username ? ` @${username}` : ''
    }${sync ? ' (sync)' : ' (async job)'} provider=${provider}`
  );

  if (sync) {
    const { InstagramCollectorService } = await import('./InstagramCollectorService');
    const collector = InstagramCollectorService.createForProvider(provider);
    try {
      const summary = await collector.runCollectionCycle({
        username,
        maxStoriesPerRun: parseMaxStories(req),
      });
      const payload = collectionResponseFromSummary(summary);
      if (payload.code === 'collection_profile_not_found') {
        res.status(404).json({ ...payload, provider });
        return;
      }
      res.json({ ...payload, provider });
    } catch (err: unknown) {
      // eslint-disable-next-line no-console
      console.error(`[Instagram] Coleta manual (${provider}) falhou:`, err);
      writeInstagramError(res, err);
    }
    return;
  }

  if (provider === 'apify') {
    res.status(400).json({
      message:
        'Coleta Apify no momento só com sync=true (evita timeout longo em job em background). Use ?sync=true ou body { "sync": true }.',
      provider,
    });
    return;
  }

  try {
    const {
      createInstagramCollectionJob,
      runInstagramCollectionJobInBackground,
    } = await import('./instagramCollectionJobRunner');
    const jobId = await createInstagramCollectionJob(username);
    runInstagramCollectionJobInBackground(jobId, username);
    res.status(202).json({
      accepted: true,
      jobId,
      status: 'queued',
      provider,
      message:
        'Coleta em segundo plano (1 story por vez no banco). Consulte GET /api/admin/instagram/collect-jobs/:jobId',
      pollPath: `/api/admin/instagram/collect-jobs/${jobId}`,
    });
  } catch (err: unknown) {
    // eslint-disable-next-line no-console
    console.error('[Instagram] Falha ao enfileirar coleta:', err);
    writeInstagramError(res, err);
  }
}