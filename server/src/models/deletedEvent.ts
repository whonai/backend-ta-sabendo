import mongoose from 'mongoose';

export const DELETED_EVENTS_COLLECTION = 'deleted_events';

/**
 * Registro mínimo de evento apagado por um admin, para a coleta automática não recriá-lo.
 * Sem descrição, imagem, contato ou dados de usuário.
 */
const DeletedEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, index: true },
    sources: [{ _id: false, source: String, externalId: String }],
    title: String,
    date: { type: String, index: true },
    startTime: String,
    venueName: String,
    venueId: String,
    city: String,
    deletedAt: String,
  },
  { versionKey: false, collection: DELETED_EVENTS_COLLECTION }
);

DeletedEventSchema.index({ 'sources.source': 1, 'sources.externalId': 1 });

const DeletedEventModel = mongoose.model('DeletedEvent', DeletedEventSchema);
export default DeletedEventModel;
