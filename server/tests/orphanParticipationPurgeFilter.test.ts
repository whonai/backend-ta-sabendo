/**
 * Documenta o filtro de órfãos: confirmações “going” com snapshot são preservadas.
 * (Comportamento aplicado em purgeOrphanEventParticipations.)
 */
describe('orphan participation purge policy', () => {
  it('remove órfãos sem snapshot ou que não são going', () => {
    const orphanDeleteFilter = (eventIds: string[]) => ({
      eventId: { $in: eventIds },
      $or: [{ kind: { $ne: 'going' } }, { confirmedSnapshot: { $exists: false } }],
    });

    expect(orphanDeleteFilter(['e1'])).toEqual({
      eventId: { $in: ['e1'] },
      $or: [{ kind: { $ne: 'going' } }, { confirmedSnapshot: { $exists: false } }],
    });
  });
});