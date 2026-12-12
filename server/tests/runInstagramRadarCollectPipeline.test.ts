import { runInstagramRadarCollectPipeline } from '../src/services/instagram/runInstagramRadarCollectPipeline';

jest.mock('../src/db', () => ({
  connectDb: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/services/instagram/instagramRadarCollectRunner', () => ({
  runInstagramRadarCollectBatch: jest.fn().mockResolvedValue({
    handles: [],
    fromEnvOverride: false,
    results: [],
    profilesSkippedInactive: 0,
  }),
}));

jest.mock('../src/services/instagram/instagramRadarOverrideUrlsRunner', () => ({
  processInstagramRadarOverrideUrlsFromEnv: jest.fn().mockResolvedValue({
    urlsRequested: 1,
    urlsProcessed: 1,
    pendingCreated: 0,
    skippedDuplicates: 0,
    itemLogs: [],
  }),
}));

jest.mock('../src/services/instagram/instagramUrlQueueService', () => ({
  processInstagramUrlQueueForRadarCron: jest.fn().mockResolvedValue({
    staleReleased: 2,
    processed: [{ id: 'x', canonicalUrl: 'https://instagram.com/p/Q/', status: 'done' }],
    remainingQueued: 5,
  }),
  emptyInstagramUrlQueueCronBatchResult: () => ({
    staleReleased: 0,
    processed: [],
    remainingQueued: 0,
  }),
}));

jest.mock('../src/services/instagram/instagramRadarScraperRunReport', () => ({
  finalizeInstagramRadarScraperRunReport: jest.fn().mockResolvedValue({}),
}));

jest.mock('../src/services/instagram/persistRadarRunLog', () => ({
  persistRadarRunLog: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/services/instagram/instagramRadarCollectRunSummary', () => ({
  logInstagramRadarCollectFinalSummary: jest.fn(),
}));

import { processInstagramUrlQueueForRadarCron } from '../src/services/instagram/instagramUrlQueueService';

const urlQueueMock = processInstagramUrlQueueForRadarCron as jest.Mock;

describe('runInstagramRadarCollectPipeline', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.INSTAGRAM_RADAR_OVERRIDE_URLS;
    urlQueueMock.mockClear();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('fluxo normal processa fila instagram-url-queue', async () => {
    const result = await runInstagramRadarCollectPipeline();

    expect(urlQueueMock).toHaveBeenCalledTimes(1);
    expect(result.urlQueue.processed).toHaveLength(1);
    expect(result.urlQueue.remainingQueued).toBe(5);
  });

  it('com INSTAGRAM_RADAR_OVERRIDE_URLS não chama a fila', async () => {
    process.env.INSTAGRAM_RADAR_OVERRIDE_URLS = 'https://www.instagram.com/p/TEST123/';

    const result = await runInstagramRadarCollectPipeline();

    expect(urlQueueMock).not.toHaveBeenCalled();
    expect(result.urlQueue).toEqual({
      staleReleased: 0,
      processed: [],
      remainingQueued: 0,
    });
    expect(result.overrideUrls).not.toBeNull();
  });
});