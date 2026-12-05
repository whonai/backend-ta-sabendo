import type mongoose from 'mongoose';
import { syncEventLocationGeoJson } from '@ta-rolando/motor-sympla';

function guardPlainObject(doc: Record<string, unknown> | null | undefined): void {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return;
  syncEventLocationGeoJson(doc);
}

function guardMongoUpdate(update: Record<string, unknown> | null | undefined): void {
  if (!update || typeof update !== 'object') return;

  const set = update.$set;
  if (set && typeof set === 'object' && !Array.isArray(set)) {
    guardPlainObject(set as Record<string, unknown>);
    return;
  }

  const hasOperator = Object.keys(update).some((k) => k.startsWith('$'));
  if (!hasOperator) {
    guardPlainObject(update);
  }
}

/** Última linha de defesa antes do Mongo: nunca persistir só `coordinates`. */
export function attachEventGeoGuard(schema: mongoose.Schema): void {
  schema.pre('save', function (next) {
    guardPlainObject(this as unknown as Record<string, unknown>);
    next();
  });

  schema.pre(['updateOne', 'findOneAndUpdate', 'replaceOne'], function (next) {
    guardMongoUpdate(this.getUpdate() as Record<string, unknown> | undefined);
    next();
  });

  schema.index({ location: '2dsphere' }, { name: 'events_location_2dsphere' });
}