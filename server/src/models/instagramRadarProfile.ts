import mongoose from 'mongoose';

const InstagramRadarProfileSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    handle: { type: String, required: true, unique: true, index: true },
    active: { type: Boolean, default: true, index: true },
    venueId: { type: String, default: null, index: true },
    consecutiveEmptyRuns: { type: Number, default: 0 },
    lastScrapedAt: { type: Date, default: null },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  { collection: 'instagram_radar_profiles' }
);

InstagramRadarProfileSchema.index({ handle: 1 }, { unique: true });
InstagramRadarProfileSchema.index({ active: 1, createdAt: -1 });

const InstagramRadarProfileModel = mongoose.model(
  'InstagramRadarProfile',
  InstagramRadarProfileSchema
);

export default InstagramRadarProfileModel;