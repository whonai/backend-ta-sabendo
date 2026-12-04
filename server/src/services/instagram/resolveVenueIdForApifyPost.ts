import type { InstagramPostItem } from '../../instagram/types';
import {
  extractVenueDraftForPostRow,
} from '../../instagram/apifyProfileVenueExtract';
import { findApifyRowForPostItem } from '../../instagram/apifyPostRowLookup';
import { upsertVenueFromApifyDraft } from './upsertVenueFromApifyDraft';

/** Local do evento = tag no post (pista 1). O @ só divulga. */
export async function resolveVenueIdForApifyPostItem(
  item: InstagramPostItem,
  rawRows: Record<string, unknown>[]
): Promise<string | null> {
  const row = findApifyRowForPostItem(item, rawRows);
  if (!row) return null;

  const draft = extractVenueDraftForPostRow(row, item.sourceUsername || item.username);
  if (!draft) return null;

  try {
    return await upsertVenueFromApifyDraft(draft);
  } catch {
    return null;
  }
}