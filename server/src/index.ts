import express from 'express';
import cors from 'cors';
import { buildCorsOriginDelegate } from './corsOrigins';
import mongoose from 'mongoose';
import eventsRouter from './routes/events';
import eventSubmissionsRouter from './routes/eventSubmissions';
import urbanReportsRouter from './routes/urbanReports';
import streetsRouter from './routes/streets';
import pulseRouter, { pulseHandler } from './routes/pulse';
import { pingHandler } from './routes/ping';
import venuesRouter from './routes/venues';
import authRouter from './routes/auth';
import pushRouter from './routes/push';
import cityBroadcastRouter from './routes/cityBroadcast';
import adminRouter from './routes/admin';
import debugRouter from './routes/debug';
import { connectDb } from './db';
import { startInstagramCollectorScheduler } from './services/instagram/instagramScheduler';
import { startInstagramRadarScheduler } from './services/instagram/instagramRadarScheduler';
import { startEphemeralEventPurgeScheduler } from './services/ephemeralEventScheduler';
import { requireAdmin } from './middleware/requireAdmin';
import { getPipelineStatus } from './services/pipeline/pipelineStatus';
import { discoverInstagramForVenue } from './services/instagram/instagramDiscoverService';
import { writeInstagramError } from './services/instagram/instagramApiErrors';
import {
  getInstagramRuntimeStatus,
  logInstagramRuntimeStatusAtBoot,
} from './instagram/instagramRuntimeStatus';
import { getApifyRuntimeStatus } from './instagram/apifyRuntimeStatus';
import { getGeminiRuntimeStatus } from './services/vision/geminiRuntimeStatus';
import { getApiFootballRuntimeStatus } from './services/motor-football/apiFootballEnv';
import { initializeGeminiVisionModel } from './services/vision/geminiVisionModelResolve';
import { configureWebPush, isWebPushConfigured } from './services/push/webPushService';
import sitemapRouter from './routes/sitemap';


configureWebPush();

const app = express();

const PORT = process.env.PORT || 3001;

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));
app.use(
  cors({
    origin: buildCorsOriginDelegate(),
    credentials: true,
  })
);

/** JSON da API sempre 200 com corpo — evita 304 (ETag) que quebra fetch().json() no PWA. */
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.removeHeader('ETag');
  next();
});
app.set('etag', false);

app.use('/api/events', eventsRouter);
app.use('/api/event-submissions', eventSubmissionsRouter);
app.use('/api/urban-reports', urbanReportsRouter);
app.use('/api/streets', streetsRouter);
app.use('/api/pulse', pulseRouter);
app.get('/api/city/pulse', pulseHandler);
app.use('/api/venues', venuesRouter);
app.use('/api/auth', authRouter);
app.use('/api/push', pushRouter);
app.use('/api/city/broadcast', cityBroadcastRouter);
app.use('/sitemap.xml', sitemapRouter);
app.use('/api/sitemap.xml', sitemapRouter);

/** Pipeline admin (registrado no app root — não depende só do admin router). */
app.get('/api/admin/pipeline/status', requireAdmin, async (_req, res) => {
  res.json(await getPipelineStatus());
});
app.post('/api/admin/venues/:id/discover-instagram', requireAdmin, async (req, res) => {
  try {
    const result = await discoverInstagramForVenue(req.params.id);
    res.json(result);
  } catch (err: unknown) {
    writeInstagramError(res, err);
  }
});

app.use('/api/admin', adminRouter);
if (process.env.NODE_ENV !== 'production') {
  app.use('/api/debug', requireAdmin, debugRouter);
}

/** Keep-alive + validação Mongo — público, leve (monitoramento externo). */
app.get('/ping', pingHandler);

app.get('/api/health', (_req, res) => {
  const mongoReady = mongoose.connection.readyState === 1;
  const ig = getInstagramRuntimeStatus();
  // Render exige 2xx no healthCheckPath; 503 com Mongo em retry derruba o deploy (Timed Out).
  res.status(200).json({
    ok: mongoReady,
    service: 'express',
    mongo: mongoReady ? 'connected' : 'disconnected',
    /** Se false, reinicie o server — build antigo sem pipeline admin. */
    apiBuild: 'pipeline-admin-v2',
    features: {
      adminPipeline: true,
      adminVenuesDiscover: true,
      adminVenuesImportOsm: true,
    },
    instagram: {
      readyForCollect: ig.readyForCollect,
      adapter: ig.adapter,
      auth: ig.auth,
      pythonUsesVenv: ig.pythonUsesVenv,
      instagrapiInstalled: ig.instagrapiInstalled,
      blockers: ig.blockers,
    },
    apify: getApifyRuntimeStatus(),
    gemini: getGeminiRuntimeStatus(),
    apiFootball: getApiFootballRuntimeStatus(),
    push: {
      enabled: isWebPushConfigured(),
    },
  });
});

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const message = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error('[express] unhandled error', err);
    if (!res.headersSent) {
      res.status(500).json({ message: 'Erro interno do servidor', error: message });
    }
  }
);

function startSchedulers(): void {
  startInstagramCollectorScheduler();
  startInstagramRadarScheduler();
  startEphemeralEventPurgeScheduler();
  void import('./services/instagram/orphanInstagramCollectionJobs').then(({ failOrphanedInstagramCollectionJobs }) =>
    failOrphanedInstagramCollectionJobs()
  );
  void initializeGeminiVisionModel();
}

function startMunicipalityBackfillIfEnabled(): void {
  const flag = (process.env.MUNICIPALITY_BACKFILL_ON_BOOT || 'true').trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'no') return;
  void import('./services/geo/backfillEventMunicipalities')
    .then(({ backfillAllMunicipalities }) => backfillAllMunicipalities(2000))
    .then((result) => {
      const totalUpdated = result.events.updated + result.venues.updated;
      if (totalUpdated > 0) {
        // eslint-disable-next-line no-console
        console.log(
          `[municipality] backfill boot: events updated=${result.events.updated} venues updated=${result.venues.updated}`
        );
      }
    })
    .catch((err) => {
      // eslint-disable-next-line no-console
      console.warn('[municipality] backfill boot skipped:', err instanceof Error ? err.message : err);
    });
}

async function connectMongoWithBackgroundRetry(): Promise<void> {
  try {
    await connectDb();
    startSchedulers();
    startMunicipalityBackfillIfEnabled();
    // eslint-disable-next-line no-console
    console.log('[db] MongoDB conectado.');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (process.env.NODE_ENV === 'production') {
      // eslint-disable-next-line no-console
      console.error(`[db] MongoDB indisponível no boot — novas tentativas em background a cada 15s. (${msg})`);
      void (async () => {
        for (;;) {
          await new Promise(r => setTimeout(r, 15_000));
          try {
            await connectDb(3, { quiet: true });
            startSchedulers();
            startMunicipalityBackfillIfEnabled();
            // eslint-disable-next-line no-console
            console.log('[db] MongoDB conectado.');
            return;
          } catch {
            // retry silencioso
          }
        }
      })();
      return;
    }
    // eslint-disable-next-line no-console
    console.error(`[db] Erro ao conectar: ${msg}`);
    if (
      msg.includes('whitelist') ||
      msg.includes('MongoServerSelectionError') ||
      msg.includes('ECONNREFUSED')
    ) {
      // eslint-disable-next-line no-console
      console.error(
        '\n[Dica] Na raiz do repo: npm run db:up  (Docker Mongo) e DEV_USE_LOCAL_MONGODB=true em server/.env\n'
      );
    }
    process.exit(1);
  }
}

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Tá Rolando Feira backend running on port ${PORT}`);
  void logInstagramRuntimeStatusAtBoot();
  void connectMongoWithBackgroundRetry();
});
