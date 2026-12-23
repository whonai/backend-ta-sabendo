import mongoose from 'mongoose';

export const EVENT_SUBMISSION_STATUSES = ['pending', 'published', 'rejected'] as const;
export type EventSubmissionStatus = (typeof EVENT_SUBMISSION_STATUSES)[number];

const EventSubmissionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    postUrl: { type: String, required: true, trim: true },
    contact: { type: String, trim: true },
    citySlug: { type: String, trim: true, index: true },
    userId: { type: String, trim: true, index: true },
    status: {
      type: String,
      enum: EVENT_SUBMISSION_STATUSES,
      required: true,
      default: 'pending',
      index: true,
    },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'event_submissions' }
);

EventSubmissionSchema.index({ status: 1, createdAt: -1 });

const EventSubmissionModel = mongoose.model('EventSubmission', EventSubmissionSchema);
export default EventSubmissionModel;