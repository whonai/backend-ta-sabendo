import { v4 as uuidv4 } from 'uuid';
import {
  CITY_BROADCAST_MESSAGE_MAX_LENGTH,
  CITY_BROADCAST_STATUS,
} from '../constants/cityBroadcast';
import CityBroadcastAlertModel from '../models/cityBroadcastAlert';

export type CityBroadcastBannerDto = {
  id: string;
  message: string;
  publishedAt: string;
};

function normalizeMessage(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function validateCityBroadcastMessage(message: unknown): string {
  if (typeof message !== 'string') {
    throw new Error('message é obrigatório');
  }
  const normalized = normalizeMessage(message);
  if (!normalized) {
    throw new Error('message não pode ser vazio');
  }
  if (normalized.length > CITY_BROADCAST_MESSAGE_MAX_LENGTH) {
    throw new Error(
      `message deve ter no máximo ${CITY_BROADCAST_MESSAGE_MAX_LENGTH} caracteres`
    );
  }
  return normalized;
}

export async function getActiveCityBroadcastBanner(): Promise<CityBroadcastBannerDto | null> {
  const row = await CityBroadcastAlertModel.findOne({ status: CITY_BROADCAST_STATUS.ACTIVE })
    .sort({ publishedAt: -1 })
    .lean();
  if (!row) return null;
  const doc = row as Record<string, unknown>;
  const message = String(doc.message || '').trim();
  if (!message) return null;
  return {
    id: String(doc.id),
    message,
    publishedAt: String(doc.publishedAt || doc.createdAt || new Date().toISOString()),
  };
}

export async function publishCityBroadcastBanner(
  message: string,
  publishedByUserId?: string
): Promise<CityBroadcastBannerDto> {
  const normalized = validateCityBroadcastMessage(message);
  const now = new Date().toISOString();

  await CityBroadcastAlertModel.updateMany(
    { status: CITY_BROADCAST_STATUS.ACTIVE },
    {
      $set: {
        status: CITY_BROADCAST_STATUS.CLEARED,
        clearedAt: now,
        updatedAt: now,
      },
    }
  );

  const id = uuidv4();
  await CityBroadcastAlertModel.create({
    id,
    message: normalized,
    status: CITY_BROADCAST_STATUS.ACTIVE,
    publishedAt: now,
    publishedByUserId: publishedByUserId || undefined,
    createdAt: now,
    updatedAt: now,
  });

  return { id, message: normalized, publishedAt: now };
}

export async function clearActiveCityBroadcastBanner(): Promise<boolean> {
  const now = new Date().toISOString();
  const result = await CityBroadcastAlertModel.updateMany(
    { status: CITY_BROADCAST_STATUS.ACTIVE },
    {
      $set: {
        status: CITY_BROADCAST_STATUS.CLEARED,
        clearedAt: now,
        updatedAt: now,
      },
    }
  );
  return result.modifiedCount > 0;
}