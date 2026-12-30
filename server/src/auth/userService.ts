import { v4 as uuidv4 } from 'uuid';
import UserModel from '../models/user';
import { hashPassword, toAuthUser, verifyPassword } from './token';
import { AuthUser, ReputationLevel } from '../types';
import type { GoogleProfile } from './googleOAuth';

function newUserId(): string {
  return `usr_${uuidv4().slice(0, 8)}`;
}

const defaultAvatar =
  'https://unsplash.com';

type UserLean = AuthUser & {
  passwordHash?: string;
  googleId?: string;
};

export async function findUserById(userId: string): Promise<UserLean | null> {
  const doc = await UserModel.findOne({ id: userId }).lean();
  return doc as UserLean | null;
}

export async function registerLocalUser(input: {
  email: string;
  password: string;
  name: string;
}): Promise<{ user: AuthUser; userId: string }> {
  const existing = await UserModel.findOne({ email: input.email }).lean();
  if (existing) {
    const googleOnly = Boolean(existing.googleId) && !existing.passwordHash;
    const message = googleOnly
      ? 'Este e-mail já está vinculado ao Google. Use Continuar com Google ou outro e-mail.'
      : 'E-mail já cadastrado';
    const err = new Error(message) as Error & { status: number };
    err.status = 409;
    throw err;
  }

  const id = newUserId();
  const userDoc = {
    id,
    email: input.email,
    passwordHash: hashPassword(input.password),
    name: input.name,
    avatarUrl: defaultAvatar,
    isAdmin: false,
    role: 'user' as const,
    reputationLevel: 'Novo' as ReputationLevel,
    trustworthinessScore: 50,
  };

  await UserModel.create(userDoc);
  return { user: toAuthUser(userDoc), userId: id };
}

export async function loginLocalUser(
  email: string,
  password: string
): Promise<{ user: AuthUser; userId: string } | null> {
  const doc = await UserModel.findOne({ email }).lean();
  if (!doc?.passwordHash) return null;
  if (!verifyPassword(password, String(doc.passwordHash))) return null;
  return {
    user: toAuthUser(doc as UserLean),
    userId: String(doc.id),
  };
}

/** Encontra ou cria usuário a partir do Google; bloqueia tomada de conta (account takeover) por e-mail. */
export async function findOrCreateGoogleUser(profile: GoogleProfile): Promise<{
  user: AuthUser;
  userId: string;
  isNew: boolean;
}> {
  const emailVerified = (profile as { emailVerified?: boolean }).emailVerified;
  if (emailVerified === false) {
    const err = new Error('Conta Google sem e-mail verificado.') as Error & { status: number };
    err.status = 403;
    throw err;
  }

  let doc = await UserModel.findOne({ googleId: profile.googleId }).lean();
  if (doc) {
    const updates: Record<string, string> = {};
    if (profile.avatarUrl && profile.avatarUrl !== doc.avatarUrl) {
      updates.avatarUrl = profile.avatarUrl;
    }
    if (profile.name && profile.name !== doc.name) {
      updates.name = profile.name;
    }
    if (Object.keys(updates).length > 0) {
      await UserModel.updateOne({ id: doc.id }, { $set: updates });
      doc = { ...doc, ...updates };
    }
    return {
      user: toAuthUser(doc as UserLean),
      userId: String(doc.id),
      isNew: false,
    };
  }

  const normalizedEmail = String(profile.email || '').trim().toLowerCase();
  doc = await UserModel.findOne({ email: normalizedEmail }).lean();
  if (doc) {
    const hasDifferentGoogleId = Boolean(doc.googleId) && doc.googleId !== profile.googleId;
    const hasLocalPassword = Boolean(doc.passwordHash);
    const isPrivileged = Boolean(doc.isAdmin) || doc.role === 'admin';

    if (hasDifferentGoogleId || hasLocalPassword || isPrivileged) {
      const err = new Error(
        'Este e-mail já está associado a uma conta protegida. Entre com sua senha para continuar.'
      ) as Error & { status: number };
      err.status = 409;
      throw err;
    }

    await UserModel.updateOne(
      { id: doc.id },
      {
        $set: {
          googleId: profile.googleId,
          ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
          ...(profile.name ? { name: profile.name } : {}),
        },
      }
    );
    const merged = {
      ...doc,
      googleId: profile.googleId,
      avatarUrl: profile.avatarUrl || doc.avatarUrl,
      name: profile.name || doc.name,
    };
    return {
      user: toAuthUser(merged as UserLean),
      userId: String(doc.id),
      isNew: false,
    };
  }

  const id = newUserId();
  const userDoc = {
    id,
    email: normalizedEmail,
    googleId: profile.googleId,
    name: profile.name,
    avatarUrl: profile.avatarUrl || defaultAvatar,
    isAdmin: false,
    role: 'user' as const,
    reputationLevel: 'Novo' as ReputationLevel,
    trustworthinessScore: 50,
  };

  await UserModel.create(userDoc);
  return {
    user: toAuthUser(userDoc),
    userId: id,
    isNew: true,
  };
}
