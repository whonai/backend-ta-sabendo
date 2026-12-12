import {
  dedupeFlyerPersistBodiesInBatch,
  normalizeFlyerTitleForMatch,
  titlesLikelySame,
} from '../src/services/events/flyerIaIngestDuplicate';

describe('flyerIaIngestDuplicate', () => {
  it('considera títulos semelhantes com overlap de tokens', () => {
    expect(
      titlesLikelySame('Samba ao Vivo — Banda Raízes', 'Samba ao vivo Banda Raízes no Pelourinho')
    ).toBe(true);
  });

  it('dedup em lote remove frames repetidos do carrossel', () => {
    const bodies = [
      {
        title: 'Festival de Verão',
        date: '2026-12-20',
        venueName: 'Parque Getúlio Vargas',
        neighborhood: 'Centro',
      },
      {
        title: 'Festival de Verão 2026',
        date: '2026-12-20',
        venueName: 'Parque Getúlio Vargas',
        neighborhood: 'Centro',
      },
      {
        title: 'Outro Show',
        date: '2026-12-21',
        venueName: 'Teatro',
      },
    ];
    const deduped = dedupeFlyerPersistBodiesInBatch(bodies);
    expect(deduped).toHaveLength(2);
    expect(normalizeFlyerTitleForMatch(deduped[0]!.title)).toContain('festival');
  });
});