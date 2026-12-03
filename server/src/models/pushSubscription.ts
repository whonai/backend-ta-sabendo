import mongoose from 'mongoose';

export type PushSubscriptionDoc = {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userId?: string;
  createdAt: string;
  updatedAt: string;
};

const PushSubscriptionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    endpoint: { type: String, required: true, unique: true, index: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userId: { type: String, index: true, sparse: true },
    createdAt: String,
    updatedAt: String,
  },
  { collection: 'push_subscriptions' }
);

const PushSubscriptionModel = mongoose.model('PushSubscription', PushSubscriptionSchema);
export default PushSubscriptionModel;