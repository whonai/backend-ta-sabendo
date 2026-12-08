import mongoose from 'mongoose';

const NominatimGeocodeCacheSchema = new mongoose.Schema(
  {
    cacheKey: { type: String, required: true, unique: true, index: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    address: { type: mongoose.Schema.Types.Mixed },
    hitCount: { type: Number, default: 1 },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  { collection: 'nominatim_geocode_cache' }
);

const NominatimGeocodeCacheModel = mongoose.model(
  'NominatimGeocodeCache',
  NominatimGeocodeCacheSchema
);

export default NominatimGeocodeCacheModel;