import mongoose from 'mongoose';

export type InstagramUrlQueueStatus = 'queued' | 'processing' | 'done' | 'failed';

export type InstagramUrlQueueResultSummary = {
  mediaKind?: 'reel' | 'post';
  shortcode?: string;
  username?: string;
  imagesProcessed: number;
  framesSampled?: number;
  framesAfterDedupe?: number;
  pendingCreated: number;
  /** IDs novos gravados como `status: pending` nesta ingestão (subset de createdEventIds). */
  pendingEventIds?: string[];
  skippedAlreadyRegistered: number;
  updatedPendingDuplicates: number;
  createdEventIds: string[];
  imageErrorCount: number;
  ingestCode?: string;
  ingestMessage?: string;
};

export type InstagramUrlQueueDoc = {
  id: string;
  url: string;
  canonicalUrl: string;
  shortcode: string;
  status: InstagramUrlQueueStatus;
  createdAt: Date;
  updatedAt: Date;
  processedAt?: Date | null;
  resultSummary?: InstagramUrlQueueResultSummary | null;
  error?: string | null;
};

const InstagramUrlQueueSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    url: { type: String, required: true },
    canonicalUrl: { type: String, required: true, index: true },
    shortcode: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ['queued', 'processing', 'done', 'failed'],
      default: 'queued',
      index: true,
    },
    createdAt: { type: Date, required: true, index: true },
    updatedAt: { type: Date, required: true },
    processedAt: { type: Date, default: null },
    resultSummary: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: null },
  },
  { collection: 'instagram_url_queue' }
);

InstagramUrlQueueSchema.index({ status: 1, createdAt: 1 });
InstagramUrlQueueSchema.index({ canonicalUrl: 1, status: 1, createdAt: -1 });

const InstagramUrlQueueModel = mongoose.model('InstagramUrlQueue', InstagramUrlQueueSchema);
export default InstagramUrlQueueModel;