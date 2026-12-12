import {
  dedupeFlyerPersistBodiesInBatch,
  mergeFlyerIngestIntoExistingDoc,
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

  it('merge não substitui cidade ou venue forte por vazio/genérico', () => {
    const merged = mergeFlyerIngestIntoExistingDoc(
      {
        id: 'e1',
        title: 'Show',
        venueName: 'Pelourinho',
        municipalityName: 'Salvador',
        date: '2026-12-20',
        geoPrecision: 'exact',
        coordinates: { lat: 1, lng: 2 },
      },
      {
        id: 'e2',
        title: 'Show',
        venueName: 'Local a confirmar',
        municipalityName: '',
        date: '',
        geoPrecision: 'city_center',
      }
    );
    expect(merged.venueName).toBe('Pelourinho');
    expect(merged.municipalityName).toBe('Salvador');
    expect(merged.date).toBe('2026-12-20');
    expect(merged.geoPrecision).toBe('exact');
  });
});