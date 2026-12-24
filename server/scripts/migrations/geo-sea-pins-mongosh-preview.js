/**
 * Prévia de eventos com pin na água / fora da terra firme (Salvador).
 * Somente leitura — aplica correção com UPDATE via:
 *   npm run migrate:invalid-event-geo -- --city-slug=salvador-ba --dry-run
 *   npm run migrate:invalid-event-geo -- --city-slug=salvador-ba --limit=200
 *
 * Uso: mongosh "$MONGODB_URI" --file scripts/migrations/geo-sea-pins-mongosh-preview.js
 */

const SALVADOR_TERRESTRIAL = {
  minLat: -13.25,
  maxLat: -12.55,
  minLng: -38.75,
  maxLng: -38.22,
};

const SALVADOR_WATER_ZONES = [
  { minLat: -13.05, maxLat: -12.68, minLng: -38.42, maxLng: -38.12 },
  { minLat: -12.7, maxLat: -12.56, minLng: -38.58, maxLng: -38.38 },
];

function inBbox(lat, lng, box) {
  return (
    lat >= box.minLat &&
    lat <= box.maxLat &&
    lng >= box.minLng &&
    lng <= box.maxLng
  );
}

function isSalvadorSeaPin(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (!inBbox(lat, lng, SALVADOR_TERRESTRIAL)) return true;
  return SALVADOR_WATER_ZONES.some((z) => inBbox(lat, lng, z));
}

const dbName = db.getName();
const totalBefore = db.events.countDocuments({});

print(`Database: ${dbName}`);
print(`Contagem total events (antes): ${totalBefore}`);

const salvadorScope = {
  $or: [
    { citySlug: 'salvador-ba' },
    { municipalityName: /salvador/i },
  ],
  status: { $nin: ['rejected', 'filtered_out', 'closed'] },
};

const withCoords = db.events
  .find({
    ...salvadorScope,
    'coordinates.lat': { $type: 'number' },
    'coordinates.lng': { $type: 'number' },
  })
  .toArray();

const seaPins = withCoords.filter((doc) => {
  const lat = doc.coordinates.lat;
  const lng = doc.coordinates.lng;
  return isSalvadorSeaPin(lat, lng);
});

print(`Salvador com coordinates: ${withCoords.length}`);
print(`Candidatos pin mar/baía (heurística): ${seaPins.length}`);
print('--- Amostra (até 15) ---');

seaPins.slice(0, 15).forEach((doc) => {
  const { lat, lng } = doc.coordinates;
  print(
    JSON.stringify({
      id: doc.id,
      title: doc.title,
      venueName: doc.venueName,
      neighborhood: doc.neighborhood,
      municipalityName: doc.municipalityName,
      lat,
      lng,
      geoStatus: doc.geoStatus,
      geoPrecision: doc.geoPrecision,
    })
  );
});

print('---');
print(
  'Correção: apenas updateOne por evento (npm run migrate:invalid-event-geo). Nunca deleteMany/deleteOne.'
);
print(`Contagem total events (inalterada neste script): ${db.events.countDocuments({})}`);