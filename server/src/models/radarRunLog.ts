import mongoose from 'mongoose';

const RadarRunLogSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    executedAt: { type: Date, required: true, index: true },
    durationMs: { type: Number, required: true },
    totalCollected: { type: Number, required: true },
    alreadyInDb: { type: Number, required: true },
    pendingCreated: { type: Number, required: true },
    createdPendingEventIds: { type: [String], default: [] },
    trigger: { type: String, default: 'cron' },
    handleCount: { type: Number, default: 0 },
    createdAt: { type: Date, required: true },
  },
  { collection: 'radar_run_logs' }
);

RadarRunLogSchema.index({ executedAt: -1 });

const RadarRunLogModel = mongoose.model('RadarRunLog', RadarRunLogSchema);

export default RadarRunLogModel;