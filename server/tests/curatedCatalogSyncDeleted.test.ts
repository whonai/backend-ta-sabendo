import { describe, expect, it, jest } from '@jest/globals';
import DeletedEventModel from '../src/models/deletedEvent';
import EventModel from '../src/models/event';
import ModerationFlagModel from '../src/models/moderationFlag';
import UrbanReportModel from '../src/models/urbanReport';
import { buildSeedEvents, CURATED_EVENT_IDS } from '../src/seedData';
import { syncCuratedCatalog } from '../src/services/curatedCatalogSync';
import { buildDeletedEventRecord } from '../src/services/events/deletedEvents';

/** Consulta Mongo vazia: `find(...).limit().lean()`. */
function emptyQuery(rows: unknown[] = []) {
  const chain = { select: () => chain, limit: () => chain, lean: async () => rows };
  return chain as never;
}

describe('sincronização do catálogo curado no boot', () => {
  it('não recria o evento excluído, mesmo dias depois, e grava os demais', async () => {
    const deletedAt = new Date('2026-12-01T12:00:00.000Z');
    const deleted = buildSeedEvents(deletedAt)[0]!;
    const record = buildDeletedEventRecord(deleted as unknown as Record<string, unknown>);
    const written: string[] = [];

    jest.spyOn(console, 'info').mockImplementation(() => undefined);
    jest.spyOn(EventModel, 'find').mockImplementation((() => emptyQuery()) as never);
    jest.spyOn(EventModel, 'updateOne').mockImplementation((async (filter: { id: string }) => {
      written.push(filter.id);
      return {};
    }) as never);
    jest.spyOn(DeletedEventModel, 'find').mockImplementation((() => emptyQuery([record])) as never);
    jest.spyOn(UrbanReportModel, 'findOneAndUpdate').mockResolvedValue(null as never);
    jest.spyOn(ModerationFlagModel, 'findOneAndUpdate').mockResolvedValue(null as never);

    await syncCuratedCatalog(new Date('2026-12-20T12:00:00.000Z'));

    expect(written).not.toContain(deleted.id);
    expect(written.sort()).toEqual(CURATED_EVENT_IDS.filter((id) => id !== deleted.id).sort());
  });
});
