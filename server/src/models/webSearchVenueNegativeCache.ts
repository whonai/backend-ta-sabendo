import mongoose from 'mongoose';

const WEB_SEARCH_NEGATIVE_TTL_DAYS = 7;

const WebSearchVenueNegativeCacheSchema = new mongoose.Schema(
  {
    cacheKey: { type: String, required: true, unique: true, index: true },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { collection: 'web_search_venue_negative_cache' }
);

export function webSearchVenueNegativeExpiresAt(from = new Date()): Date {
  const ms = WEB_SEARCH_NEGATIVE_TTL_DAYS * 24 * 60 * 60 * 1000;
  return new Date(from.getTime() + ms);
}

const WebSearchVenueNegativeCacheModel = mongoose.model(
  'WebSearchVenueNegativeCache',
  WebSearchVenueNegativeCacheSchema
);

export default WebSearchVenueNegativeCacheModel;