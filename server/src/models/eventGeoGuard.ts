import type mongoose from 'mongoose';
import { syncEventLocationGeoJson } from '../utils/eventGeoIntegrity';
import { PUBLIC_EVENTS_PARTIAL_FILTER } from '../utils/publicEvents';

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

  schema.index(
    { location: '2dsphere' },
    { name: 'events_location_2dsphere', sparse: true }
  );
  schema.index({ status: 1, citySlug: 1, date: 1 }, { name: 'events_status_citySlug_date' });
  schema.index(
    { status: 1, municipalityIbgeId: 1, date: 1 },
    { name: 'events_status_municipality_date' }
  );
  schema.index({ status: 1, date: 1 }, { name: 'events_status_date' });
  schema.index({ status: 1, startDate: 1 }, { name: 'events_status_startDate' });
  schema.index({ status: 1, category: 1, date: 1 }, { name: 'events_status_category_date' });

  /** `find(municipalityIbgeId + date + status público).sort({ date: 1, startTime: 1 })` */
  schema.index(
    { municipalityIbgeId: 1, date: 1, startTime: 1 },
    {
      name: 'events_public_municipality_date_startTime',
      partialFilterExpression: PUBLIC_EVENTS_PARTIAL_FILTER,
    }
  );

  /** `find(citySlug + date + status público).sort({ date: 1, startTime: 1 })` */
  schema.index(
    { citySlug: 1, date: 1, startTime: 1 },
    {
      name: 'events_public_citySlug_date_startTime',
      partialFilterExpression: PUBLIC_EVENTS_PARTIAL_FILTER,
    }
  );

  /** Upserts/idempotência por fonte — consultas com sort em `updatedAt`. */
  schema.index(
    { source: 1, externalId: 1, updatedAt: -1 },
    {
      name: 'events_source_externalId_updatedAt',
      partialFilterExpression: {
        source: { $type: 'string' },
        externalId: { $type: 'string' },
      },
    }
  );

  /** Dedup/heurísticas por dia + título (status público). */
  schema.index(
    { date: 1, title: 1 },
    {
      name: 'events_date_title_public',
      partialFilterExpression: PUBLIC_EVENTS_PARTIAL_FILTER,
    }
  );
}