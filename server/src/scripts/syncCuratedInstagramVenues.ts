/**
 * Upsert venues (collection estabelecimentos) + perfis monitorados para o catálogo curado de @.
 * Uso: npm run sync:curated-instagram-venues
 */
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

function assertProductionMongo(): void {
  const raw = String(process.env.MONGODB_URI || '').trim();
  const isAtlas = raw.includes('mongodb.net') || raw.startsWith('mongodb+srv://');
  if (!raw || !isAtlas) {
    // eslint-disable-next-line no-console
    console.error(
      '[sync] Abortado: defina MONGODB_URI do Atlas em server/.env (não use 127.0.0.1).'
    );
    process.exit(1);
  }
  if (/127\.0\.0\.1|localhost/i.test(raw)) {
    // eslint-disable-next-line no-console
    console.error('[sync] Abortado: MONGODB_URI aponta para local.');
    process.exit(1);
  }
}

assertProductionMongo();

function normalizeUsername(raw: string): string {
  return raw.replace(/^@/, '').trim().toLowerCase();
}

async function main(): Promise<void> {
  const { v4: uuidv4 } = await import('uuid');
  const { connectDb } = await import('../db');
  const VenueModel = (await import('../models/venue')).default;
  const MonitoredInstagramProfileModel = (await import('../models/monitoredInstagramProfile'))
    .default;
  const { CURATED_INSTAGRAM_VENUES, resolveCuratedVenueId } = await import(
    '../data/curatedInstagramVenues'
  );
  const { venueEligibleForInstagramMonitoring } = await import(
    '../services/geo/venueMapLocationPolicy'
  );

  await connectDb();
  const now = new Date().toISOString();
  let venuesCreated = 0;
  let venuesSkipped = 0;
  let monitoredCreated = 0;
  let monitoredSkipped = 0;

  for (const ref of CURATED_INSTAGRAM_VENUES) {
    const username = normalizeUsername(ref.username);
    const venueId = resolveCuratedVenueId(ref);
    const instagramUrl = `https://instagram.com/${username}`;

    const venueById = await VenueModel.findOne({ id: venueId }).lean();
    const venueByIg = await VenueModel.findOne({ instagramUsername: username }).lean();

    if (venueById || venueByIg) {
      venuesSkipped += 1;
      // eslint-disable-next-line no-console
      console.log(
        `Venue já existe — pulando @${username} (${venueById ? `id=${venueId}` : `ig em ${venueByIg?.id}`})`
      );
    } else {
      venuesSkipped += 1;
      // eslint-disable-next-line no-console
      console.warn(
        `Venue NÃO criado para @${username} (${venueId}): importe/cadastre endereço real no mapa antes (sem coords genéricas).`
      );
    }

    const resolvedVenue = venueById ?? venueByIg;
    const mapReady =
      resolvedVenue &&
      venueEligibleForInstagramMonitoring(resolvedVenue as Record<string, unknown>);

    if (!mapReady) {
      monitoredSkipped += 1;
      // eslint-disable-next-line no-console
      console.warn(`Monitorado NÃO criado @${username}: venue sem localização precisa no mapa.`);
      continue;
    }

    const effectiveVenueId = String(resolvedVenue!.id);
    const monitoredByUser = await MonitoredInstagramProfileModel.findOne({ username }).lean();
    const monitoredByVenue = await MonitoredInstagramProfileModel.findOne({
      venueId: effectiveVenueId,
    }).lean();

    if (monitoredByUser || monitoredByVenue) {
      monitoredSkipped += 1;
      // eslint-disable-next-line no-console
      console.log(`Monitorado já existe — pulando @${username}`);
    } else {
      await MonitoredInstagramProfileModel.create({
        id: uuidv4(),
        username,
        instagramUrl,
        venueId: effectiveVenueId,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      monitoredCreated += 1;
      // eslint-disable-next-line no-console
      console.log(`Monitorado criado @${username} → ${effectiveVenueId}`);
    }
  }

  // eslint-disable-next-line no-console
  console.log(
    `Concluído: ${CURATED_INSTAGRAM_VENUES.length} no catálogo — venues +${venuesCreated}/pulados ${venuesSkipped}, monitorados +${monitoredCreated}/pulados ${monitoredSkipped}.`
  );
  process.exit(0);
}

main().catch(err => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});