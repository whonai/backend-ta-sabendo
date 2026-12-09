import mongoose from 'mongoose';
import type { CollectionCycleSummary } from '../services/instagram/collectionCycleTypes';

export type InstagramCollectionJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export type InstagramCollectionJobKind =
  | 'instagrapi_batch'
  | 'apify_gemini_posts'
  | 'apify_gemini_reels'
  | 'instagram_radar_url';

export type InstagramCollectionJobDoc = {
  id: string;
  status: InstagramCollectionJobStatus;
  jobKind?: InstagramCollectionJobKind;
  maxPosts?: number;
  targetUsername?: string;
  summary: CollectionCycleSummary;
  result?: Record<string, unknown>;
  error?: string;
  runs: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
};

const InstagramCollectionJobSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed'],
      default: 'queued',
      index: true,
    },
    jobKind: {
      type: String,
      enum: ['instagrapi_batch', 'apify_gemini_posts', 'apify_gemini_reels', 'instagram_radar_url'],
      default: 'instagrapi_batch',
    },
    maxPosts: Number,
    targetUsername: String,
    summary: { type: mongoose.Schema.Types.Mixed, default: {} },
    result: mongoose.Schema.Types.Mixed,
    error: String,
    runs: { type: Number, default: 0 },
    createdAt: String,
    updatedAt: String,
    completedAt: String,
  },
  { collection: 'instagram_collection_jobs' }
);

const InstagramCollectionJobModel = mongoose.model('InstagramCollectionJob', InstagramCollectionJobSchema);
export default InstagramCollectionJobModel;