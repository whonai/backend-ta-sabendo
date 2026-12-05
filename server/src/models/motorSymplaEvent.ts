import mongoose from 'mongoose';

/** Documentos do motor Sympla na collection `motor`. */
const MotorSymplaEventSchema = new mongoose.Schema(
  {
    external_id: { type: String, required: true, index: true },
    source: { type: String, required: true, default: 'sympla', index: true },
    city_slug: { type: String, required: true, index: true },
    title: { type: String, required: true },
    start_date: { type: String, required: true },
    end_date: { type: String, default: null },
    venue_name: { type: String, default: null },
    address: { type: String, default: null },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    image_url: { type: String, default: null },
    is_free: { type: Boolean, required: true },
    ticket_url: { type: String, required: true },
    scraped_at: { type: String, required: true },
  },
  {
    collection: 'motor',
    timestamps: true,
  }
);

MotorSymplaEventSchema.index({ source: 1, external_id: 1 }, { unique: true });

const MotorSymplaEventModel = mongoose.model('MotorSymplaEvent', MotorSymplaEventSchema);

export default MotorSymplaEventModel;