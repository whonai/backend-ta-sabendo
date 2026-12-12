import mongoose from 'mongoose';

const CoordinatesSchema = new mongoose.Schema({ lat: Number, lng: Number }, { _id: false });

/**
 * Locais validados na curadoria/publicação (memória de geo sem serviços pagos).
 * strict: false permite evoluir aliases sem migration.
 */
const ValidatedVenueLocationSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, index: true, unique: true },
    canonicalName: { type: String, index: true },
    normalizedName: { type: String, index: true },
    aliases: [String],
    address: String,
    neighborhood: String,
    municipalityName: String,
    municipalityUf: String,
    municipalityIbgeId: String,
    coordinates: CoordinatesSchema,
    venueId: String,
    lastSourceEventId: String,
    validatedAt: String,
    usageCount: Number,
  },
  { strict: false, timestamps: false }
);

const ValidatedVenueLocationModel = mongoose.model(
  'ValidatedVenueLocation',
  ValidatedVenueLocationSchema
);
export default ValidatedVenueLocationModel;