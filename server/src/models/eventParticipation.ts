import mongoose from 'mongoose';

export type ParticipationKind = 'confirm' | 'going' | 'interested' | 'check_in' | 'dispute';

const ConfirmedEventSnapshotSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    date: { type: String, required: true },
    startTime: { type: String },
    endTime: { type: String },
    timeTbd: { type: Boolean },
    venueName: { type: String },
    municipalityName: { type: String },
    municipalityUf: { type: String },
    category: { type: String },
  },
  { _id: false }
);

const EventParticipationSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    eventId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    kind: { type: String, required: true, enum: ['confirm', 'going', 'interested', 'check_in', 'dispute'] },
    createdAt: { type: String, required: true },
    /** Snapshot textual ao confirmar “Tô dentro”; preservado após purge do evento. */
    confirmedSnapshot: { type: ConfirmedEventSnapshotSchema, required: false },
  },
  { versionKey: false }
);

EventParticipationSchema.index(
  { eventId: 1, userId: 1, kind: 1 },
  { unique: true, name: 'participation_event_user_kind_unique' }
);
/** Um “Tô dentro” (going) por usuário/evento — evita race em clique duplo. */
EventParticipationSchema.index(
  { eventId: 1, userId: 1 },
  {
    unique: true,
    name: 'participation_event_user_going_unique',
    partialFilterExpression: { kind: 'going' },
  }
);
EventParticipationSchema.index(
  { eventId: 1, kind: 1, createdAt: -1 },
  { name: 'participation_event_kind_createdAt_desc' }
);
EventParticipationSchema.index(
  { userId: 1, eventId: 1 },
  { name: 'participation_user_event' }
);

const EventParticipationModel = mongoose.model('EventParticipation', EventParticipationSchema);
export default EventParticipationModel;
