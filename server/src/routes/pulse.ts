import { Request, Response, Router } from 'express';
import UrbanReportModel from '../models/urbanReport';
import { buildCityPulse } from '../services/pulseService';
import { toAppEvent, toUrbanReport } from '../mappers';
import { filterEventsForPublicListing } from '../utils/ephemeralEvents';
import { readMemoryCache, writeMemoryCache } from '../utils/simpleMemoryCache';
import {
  findPublicScopedEventsLean,
  publicScopedEventsCacheKey,
  PUBLIC_SCOPED_EVENTS_CACHE_TTL_MS,
} from '../services/events/publicScopedEventsQuery';

const PULSE_EVENTS_CACHE_NS = 'city-pulse-events';

export async function pulseHandler(req: Request, res: Response) {
  const query = req.query as Record<string, string | undefined>;
  const cacheKey = publicScopedEventsCacheKey(query);
  let eventsRaw = readMemoryCache<Record<string, unknown>[]>(PULSE_EVENTS_CACHE_NS, cacheKey);
  if (!eventsRaw) {
    eventsRaw = await findPublicScopedEventsLean(query);
    writeMemoryCache(PULSE_EVENTS_CACHE_NS, cacheKey, eventsRaw, PUBLIC_SCOPED_EVENTS_CACHE_TTL_MS);
  }

  const reportsRaw = await UrbanReportModel.find().lean();
  const events = filterEventsForPublicListing(
    eventsRaw.map(e => toAppEvent(e as Record<string, unknown>)),
    new Date()
  );
  const reports = reportsRaw.map(r => toUrbanReport(r as Record<string, unknown>));
  res.json(buildCityPulse(events, reports, new Date()));
}

const router = Router();
router.get('/', pulseHandler);

export default router;
