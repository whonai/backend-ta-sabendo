import mongoose from 'mongoose';
import { CITY_BROADCAST_STATUS } from '../constants/cityBroadcast';

const CityBroadcastAlertSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    message: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: [CITY_BROADCAST_STATUS.ACTIVE, CITY_BROADCAST_STATUS.CLEARED],
      required: true,
      index: true,
    },
    publishedAt: { type: String, required: true },
    clearedAt: { type: String },
    publishedByUserId: { type: String, index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'city_broadcast_alerts' }
);

CityBroadcastAlertSchema.index({ status: 1, publishedAt: -1 });

const CityBroadcastAlertModel = mongoose.model('CityBroadcastAlert', CityBroadcastAlertSchema);
export default CityBroadcastAlertModel;