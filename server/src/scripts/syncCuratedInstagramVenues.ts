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

const DEFAULT_COORDS = { lat: -12.2664, lng: -38.9663 };
const PLACEHOLDER_PHOTO =
  'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=600&q=80';

function categoryForSegment(
  segment: import('../data/curatedInstagramVenues').CuratedInstagramVenueSegment
): string {
  switch (segment) {
    case 'bares_botecos_gastropub':
      return 'Bares & Gastropubs (curado IG)';
    case 'restaurantes_noturnos':
      return 'Restaurantes noturnos (curado IG)';
    case 'casas_de_shows':
      return 'Casas de shows (curado IG)';
    default:
      return 'Estabelecimento (curado IG)';
  }
}

function normalizeUsername(raw: string): string {
  return raw.replace(/^@/, '').trim().toLowerCase();
}

async function main(): Promise<void> {
  const { v4: uuidv4 } = await import('uuid');
  const { connectDb } = await import('../db');
  const VenueModel = (await import('../models/venue')).default;
  const MonitoredInstagramProfileModel = (await import('../models/monitoredInstagramProfile'))
    .default;
  const {
    CURATED_INSTAGRAM_VENUES,
    curatedVenueDisplayName,
    resolveCuratedVenueId,
  } = await import('../data/curatedInstagramVenues');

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
      const name = curatedVenueDisplayName(ref);
      await VenueModel.create({
        id: venueId,
        source: 'curated',
        name,
        category: categoryForSegment(ref.segment),
        isVerified: false,
        address: 'Feira de Santana, BA',
        neighborhood: 'Feira de Santana',
        coordinates: DEFAULT_COORDS,
        photoUrl: PLACEHOLDER_PHOTO,
        description: `Catálogo curado Instagram @${username}`,
        openingHours: '',
        activeEventsCount: 0,
        claimedByOwner: false,
        instagramUsername: username,
        instagramSource: 'curated',
        createdAt: now,
        updatedAt: now,
      });
      venuesCreated += 1;
      // eslint-disable-next-line no-console
      console.log(`Venue criado ${venueId} (@${username})`);
    }

    const monitoredByUser = await MonitoredInstagramProfileModel.findOne({ username }).lean();
    const monitoredByVenue = await MonitoredInstagramProfileModel.findOne({ venueId }).lean();

    if (monitoredByUser || monitoredByVenue) {
      monitoredSkipped += 1;
      // eslint-disable-next-line no-console
      console.log(
        `Monitorado já existe — pulando @${username}${
          monitoredByUser && monitoredByVenue && monitoredByUser.username !== username
            ? ` (venueId ${venueId} em uso)`
            : ''
        }`
      );
    } else {
      await MonitoredInstagramProfileModel.create({
        id: uuidv4(),
        username,
        instagramUrl,
        venueId,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      monitoredCreated += 1;
      // eslint-disable-next-line no-console
      console.log(`Monitorado criado @${username} → ${venueId}`);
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