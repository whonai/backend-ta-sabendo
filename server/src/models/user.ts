import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, index: true, unique: true },
    email: { type: String, required: true, unique: true },
    /** Ausente para contas criadas somente via Google. */
    passwordHash: { type: String },
    googleId: { type: String, index: true, unique: true, sparse: true },
    name: String,
    avatarUrl: String,
    isAdmin: Boolean,
    /** Conta ativa (admin); legado sem campo = ativo. */
    isActive: { type: Boolean, default: true },
    role: String,
    reputationLevel: String,
    trustworthinessScore: Number,
  },
  { strict: false, timestamps: true }
);

UserSchema.index({ createdAt: -1 }, { name: 'users_created_at_desc' });
UserSchema.index({ isActive: 1, createdAt: -1 }, { name: 'users_active_createdAt_desc' });

const UserModel = mongoose.model('User', UserSchema);
export default UserModel;
