import type { CreateIndexesOptions, IndexSpecification } from 'mongodb';
import { PUBLIC_EVENTS_PARTIAL_FILTER } from '../utils/publicEvents';

export type MongoIndexSpec = {
  key: IndexSpecification;
  options: CreateIndexesOptions;
};

/** Espelha `attachEventGeoGuard` — sem importar `@ta-rolando/motor-sympla` (ESM). */
export const EVENT_COLLECTION_INDEX_SPECS: MongoIndexSpec[] = [
  {
    key: { location: '2dsphere' },
    options: { name: 'events_location_2dsphere', sparse: true },
  },
  {
    key: { source: 1, externalId: 1 },
    options: {
      name: 'events_source_external_id_unique',
      unique: true,
      partialFilterExpression: { externalId: { $type: 'string' } },
    },
  },
  {
    key: { source: 1, externalId: 1, updatedAt: -1 },
    options: {
      name: 'events_source_externalId_updatedAt',
      partialFilterExpression: {
        source: { $type: 'string' },
        externalId: { $type: 'string' },
      },
    },
  },
  {
    key: { citySlug: 1, updatedAt: -1 },
    options: { name: 'events_citySlug_updatedAt' },
  },
  {
    key: { status: 1, citySlug: 1, date: 1 },
    options: { name: 'events_status_citySlug_date' },
  },
  {
    key: { citySlug: 1, status: 1, category: 1, date: 1 },
    options: { name: 'events_citySlug_status_category_date' },
  },
  {
    key: { status: 1, municipalityIbgeId: 1, date: 1 },
    options: { name: 'events_status_municipality_date' },
  },
  {
    key: { status: 1, date: 1 },
    options: { name: 'events_status_date' },
  },
  {
    key: { status: 1, date: 1, title: 1 },
    options: { name: 'events_dedup_status_date_title' },
  },
  {
    key: { date: 1, title: 1 },
    options: {
      name: 'events_date_title_public',
      partialFilterExpression: PUBLIC_EVENTS_PARTIAL_FILTER,
    },
  },
  {
    key: { status: 1, startDate: 1 },
    options: { name: 'events_status_startDate' },
  },
  {
    key: { status: 1, category: 1, date: 1 },
    options: { name: 'events_status_category_date' },
  },
  {
    key: { municipalityIbgeId: 1, date: 1, startTime: 1 },
    options: {
      name: 'events_public_municipality_date_startTime',
      partialFilterExpression: PUBLIC_EVENTS_PARTIAL_FILTER,
    },
  },
  {
    key: { citySlug: 1, date: 1, startTime: 1 },
    options: {
      name: 'events_public_citySlug_date_startTime',
      partialFilterExpression: PUBLIC_EVENTS_PARTIAL_FILTER,
    },
  },
  {
    key: { goingCount: -1, date: -1 },
    options: {
      name: 'events_goingCount_desc_date',
      partialFilterExpression: { goingCount: { $gt: 0 } },
    },
  },
  {
    key: { startDate: -1, status: 1 },
    options: {
      name: 'events_live_confirmation_startDate_status',
      partialFilterExpression: {
        ...PUBLIC_EVENTS_PARTIAL_FILTER,
        startDate: { $exists: true },
      },
    },
  },
];