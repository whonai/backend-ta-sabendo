/**
 * Diagnóstico rápido de qualidade na coleção events (sem imprimir URI).
 * Uso: npx ts-node --transpile-only src/scripts/auditEventsDbJunk.ts
 */
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import {
  buildMongooseConnectOptions,
  mongoUriForLog,
  resolveMongodbUriForScripts,
} from '../db/mongoConnectionConfig';
import { PUBLIC_EVENT_STATUS_FILTER } from '../utils/publicEvents';
import { applyPublicEventsDateHorizon } from '../services/events/publicEventsListPagination';

function motorByCityMatch(): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  applyPublicEventsDateHorizon(filter, {});
  return { ...filter, ...PUBLIC_EVENT_STATUS_FILTER };
}

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

async function main(): Promise<void> {
  const uri = resolveMongodbUriForScripts();
  await mongoose.connect(uri, buildMongooseConnectOptions(uri));
  console.log(`Mongo: ${mongoUriForLog(uri)}`);

  const col = mongoose.connection.collection('events');
  const total = await col.countDocuments();

  const publicCount = await col.countDocuments(PUBLIC_EVENT_STATUS_FILTER);
  const motorMatch = motorByCityMatch();
  const inHorizonPublic = await col.countDocuments(motorMatch);

  const semGeoPublic = await col.countDocuments({
    ...PUBLIC_EVENT_STATUS_FILTER,
    $and: [
      {
        $or: [{ citySlug: { $exists: false } }, { citySlug: null }, { citySlug: '' }],
      },
      {
        $or: [
          { municipalityIbgeId: { $exists: false } },
          { municipalityIbgeId: null },
          { municipalityIbgeId: '' },
        ],
      },
    ],
  });

  const semDataPublic = await col.countDocuments({
    ...PUBLIC_EVENT_STATUS_FILTER,
    $and: [
      {
        $or: [{ date: { $exists: false } }, { date: null }, { date: '' }],
      },
      {
        $or: [{ startDate: { $exists: false } }, { startDate: null }],
      },
    ],
  });

  const horizonFilter: Record<string, unknown> = {};
  applyPublicEventsDateHorizon(horizonFilter, {});
  const horizonAnd = horizonFilter.$and;
  const horizonClause =
    Array.isArray(horizonAnd) && horizonAnd.length > 0
      ? (horizonAnd[0] as Record<string, unknown>)
      : null;
  const foraHorizontePublic = horizonClause
    ? await col.countDocuments({
        ...PUBLIC_EVENT_STATUS_FILTER,
        $nor: [horizonClause],
      })
    : 0;

  const slugSemIbgePublic = await col.countDocuments({
    ...PUBLIC_EVENT_STATUS_FILTER,
    citySlug: { $exists: true, $nin: [null, ''] },
    $or: [
      { municipalityIbgeId: { $exists: false } },
      { municipalityIbgeId: null },
      { municipalityIbgeId: '' },
    ],
  });

  const ibgeSemSlugPublic = await col.countDocuments({
    ...PUBLIC_EVENT_STATUS_FILTER,
    municipalityIbgeId: { $exists: true, $nin: [null, ''] },
    $or: [{ citySlug: { $exists: false } }, { citySlug: null }, { citySlug: '' }],
  });

  const byStatus = await col
    .aggregate<{ _id: string; n: number }>([
      { $group: { _id: '$status', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
    ])
    .toArray();

  const samplesSemData = await col
    .find(
      {
        ...PUBLIC_EVENT_STATUS_FILTER,
        $and: [
          { $or: [{ date: { $exists: false } }, { date: null }, { date: '' }] },
          { $or: [{ startDate: { $exists: false } }, { startDate: null }] },
        ],
      },
      { projection: { id: 1, title: 1, status: 1, citySlug: 1, municipalityIbgeId: 1 } }
    )
    .limit(8)
    .toArray();

  const samplesSemGeo = await col
    .find(
      {
        ...PUBLIC_EVENT_STATUS_FILTER,
        $and: [
          { $or: [{ citySlug: { $exists: false } }, { citySlug: null }, { citySlug: '' }] },
          {
            $or: [
              { municipalityIbgeId: { $exists: false } },
              { municipalityIbgeId: null },
              { municipalityIbgeId: '' },
            ],
          },
        ],
      },
      { projection: { id: 1, title: 1, status: 1, citySlug: 1, municipalityIbgeId: 1 } }
    )
    .limit(8)
    .toArray();

  console.log('\n=== Totais ===');
  console.log({ total, publicCount, inHorizonPublic });
  console.log('\n=== Lixo / inconsistência (status público) ===');
  console.log({
    semCidadeNemIbge: semGeoPublic,
    semDateNemStartDate: semDataPublic,
    foraHorizonte45d: foraHorizontePublic,
    comSlugSemIbge: slugSemIbgePublic,
    comIbgeSemSlug: ibgeSemSlugPublic,
  });
  console.log('\n=== Por status ===');
  for (const row of byStatus) {
    console.log(`  ${row._id ?? '(null)'}: ${row.n}`);
  }
  console.log('\n(excluídos do público: pending, rejected, pending_location, filtered_out)');

  if (samplesSemData.length) {
    console.log('\n--- Amostra sem date/startDate ---');
    for (const d of samplesSemData) {
      console.log(`  ${d.id} | ${String(d.title).slice(0, 50)} | ${d.status}`);
    }
  }
  if (samplesSemGeo.length) {
    console.log('\n--- Amostra sem cidade/IBGE ---');
    for (const d of samplesSemGeo) {
      console.log(`  ${d.id} | ${String(d.title).slice(0, 50)} | ${d.status}`);
    }
  }

  const slugSemIbgeSamples = await col
    .find(
      {
        ...PUBLIC_EVENT_STATUS_FILTER,
        citySlug: { $exists: true, $nin: [null, ''] },
        $or: [
          { municipalityIbgeId: { $exists: false } },
          { municipalityIbgeId: null },
          { municipalityIbgeId: '' },
        ],
      },
      {
        projection: {
          id: 1,
          title: 1,
          citySlug: 1,
          municipalityName: 1,
          municipalityUf: 1,
          date: 1,
          startDate: 1,
        },
      }
    )
    .limit(12)
    .toArray();

  const slugGroups = await col
    .aggregate<{ _id: string; n: number }>([
      { $match: motorMatch },
      { $group: { _id: { $ifNull: ['$citySlug', '(vazio)'] }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 15 },
    ])
    .toArray();

  const dupTitles = await col
    .aggregate<{ _id: string; n: number; ids: string[] }>([
      { $match: motorMatch },
      {
        $group: {
          _id: { $trim: { input: { $toLower: '$title' } } },
          n: { $sum: 1 },
          ids: { $push: '$id' },
        },
      },
      { $match: { n: { $gt: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 10 },
    ])
    .toArray();

  const pendingHidden = await col.countDocuments({
    status: {
      $in: ['pending', 'rejected', 'pending_location', 'filtered_out'],
    },
  });

  console.log('\n=== Outros ===');
  console.log({ filaOuLixoStatus: pendingHidden });
  console.log('\n--- Top citySlug (horizonte público) ---');
  for (const g of slugGroups) {
    console.log(`  ${g._id}: ${g.n}`);
  }
  if (slugSemIbgeSamples.length) {
    console.log('\n--- Slug sem IBGE (17?) — amostra ---');
    for (const d of slugSemIbgeSamples) {
      const when = d.date ?? (d.startDate ? String(d.startDate).slice(0, 10) : '?');
      console.log(
        `  ${d.citySlug} | ${when} | ${String(d.municipalityName || '')}/${d.municipalityUf || ''} | ${String(d.title).slice(0, 40)}`
      );
    }
  }
  if (dupTitles.length) {
    console.log('\n--- Títulos duplicados ---');
    for (const d of dupTitles) {
      console.log(`  x${d.n} "${String(d._id).slice(0, 60)}" → ${d.ids.slice(0, 4).join(', ')}`);
    }
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});