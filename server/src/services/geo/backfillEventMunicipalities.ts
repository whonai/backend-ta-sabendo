import EventModel from '../../models/event';
import VenueModel from '../../models/venue';
import { ensureMunicipalityOnRecord, hasMunicipalityFields } from './municipalityResolver';

export type BackfillMunicipalitiesResult = {
  scanned: number;
  updated: number;
};

export type BackfillMunicipalitiesBatchResult = {
  events: BackfillMunicipalitiesResult;
  venues: BackfillMunicipalitiesResult;
};

/** Preenche municipality* em eventos que só tinham coordenadas (migração / boot). */
export async function backfillEventMunicipalities(limit = 5000): Promise<BackfillMunicipalitiesResult> {
  const rows = await EventModel.find({
    $or: [
      { municipalityIbgeId: { $exists: false } },
      { municipalityIbgeId: null },
      { municipalityIbgeId: '' },
    ],
  })
    .limit(limit)
    .lean();

  let updated = 0;
  for (const raw of rows) {
    const doc = { ...(raw as Record<string, unknown>) };
    if (hasMunicipalityFields(doc)) continue;

    const venueId = String(doc.venueId || '');
    const venue = venueId
      ? ((await VenueModel.findOne({ id: venueId }).lean()) as Record<string, unknown> | null)
      : null;

    const fields = ensureMunicipalityOnRecord(doc, venue);
    if (!fields) continue;

    await EventModel.updateOne(
      { id: doc.id },
      {
        $set: {
          municipalityIbgeId: fields.municipalityIbgeId,
          municipalityName: fields.municipalityName,
          municipalityUf: fields.municipalityUf,
          updatedAt: new Date().toISOString(),
        },
      }
    );
    updated += 1;
  }

  return { scanned: rows.length, updated };
}

/** Preenche municipality* em locais (venues) sem IBGE explícito. */
export async function backfillVenueMunicipalities(limit = 5000): Promise<BackfillMunicipalitiesResult> {
  const rows = await VenueModel.find({
    $or: [
      { municipalityIbgeId: { $exists: false } },
      { municipalityIbgeId: null },
      { municipalityIbgeId: '' },
    ],
  })
    .limit(limit)
    .lean();

  let updated = 0;
  for (const raw of rows) {
    const doc = { ...(raw as Record<string, unknown>) };
    if (hasMunicipalityFields(doc)) continue;

    const fields = ensureMunicipalityOnRecord(doc);
    if (!fields) continue;

    await VenueModel.updateOne(
      { id: doc.id },
      {
        $set: {
          municipalityIbgeId: fields.municipalityIbgeId,
          municipalityName: fields.municipalityName,
          municipalityUf: fields.municipalityUf,
        },
      }
    );
    updated += 1;
  }

  return { scanned: rows.length, updated };
}

export async function backfillAllMunicipalities(
  limitPerCollection = 5000
): Promise<BackfillMunicipalitiesBatchResult> {
  const [events, venues] = await Promise.all([
    backfillEventMunicipalities(limitPerCollection),
    backfillVenueMunicipalities(limitPerCollection),
  ]);
  return { events, venues };
}