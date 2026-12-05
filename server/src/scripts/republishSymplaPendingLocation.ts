/**
 * Re-geocodifica eventos Sympla em `pending_location` e publica (cascade + centro da cidade).
 *
 * Uso: npm run migrate:sympla-pending-location
 */
import 'dotenv/config';
import { reprocessSymplaPendingLocation } from '../services/events/reprocessSymplaPendingLocation';

async function main(): Promise<void> {
  try {
    const { pendingFound, published, failed } = await reprocessSymplaPendingLocation();
    console.log(`[migrate:sympla-geo] ${pendingFound} evento(s) pending_location`);
    console.log(`[migrate:sympla-geo] published=${published} failed=${failed}`);
    process.exit(failed > 0 && published === 0 ? 1 : 0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

void main();