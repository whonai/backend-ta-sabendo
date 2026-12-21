import { mapCaptureEventToFlyerFields } from '../src/services/eventExtractor/flyerCaptureEventMap';
import { coerceFlyerEventItem } from '../src/services/eventExtractor/geminiFlyerFieldExtraction';
import { resolveFlyerDisplayTitle } from '../src/services/eventExtractor/flyerResolveDisplayTitle';
import { enrichPrintExtractedEvent } from '../src/services/events/printImportEnrichment';

jest.mock('../src/services/geo/resolveVenueByName', () => ({
  lookupVenueByName: jest.fn().mockResolvedValue(null),
}));

jest.mock('../src/services/geo/flyerValidatedLocationService', () => ({
  lookupValidatedVenueLocation: jest.fn().mockResolvedValue(null),
}));

jest.mock('../src/services/geo/flyerIaGeocode', () => ({
  resolveFlyerIaGeo: jest.fn().mockResolvedValue({
    lat: -12.2664,
    lng: -38.9663,
    geoPrecision: 'city_center',
    citySlug: 'feira-de-santana-ba',
    location: { type: 'Point', coordinates: [-38.9663, -12.2664] },
    resolvedAddress: 'Praça da Bandeira, Feira de Santana, BA, Brazil',
  }),
  buildFlyerIaResolvedGeoFromVenue: jest.fn(),
  flyerExtractIndicatesExplicitDistinctLocation: jest.fn(() => false),
}));

describe('resolveFlyerDisplayTitle', () => {
  it('monta título provisório a partir de local e data', () => {
    const { title, titleInferred } = resolveFlyerDisplayTitle({
      tituloEvento: null,
      atracao: '',
      localNome: 'Teatro Municipal',
      dataDiaMes: '15/12',
    });
    expect(title).toBe('Teatro Municipal (15/12)');
    expect(titleInferred).toBe(true);
  });

  it('usa legenda como último recurso', () => {
    const { title, titleInferred } = resolveFlyerDisplayTitle({
      tituloEvento: null,
      atracao: '',
      captionHint: '@culturafeira\nAgenda de dezembro',
    });
    expect(title).toBe('Programação — @culturafeira');
    expect(titleInferred).toBe(true);
  });
});

describe('mapCaptureEventToFlyerFields grade densa', () => {
  it('não aborta quando falta titulo e atracao mas há local', () => {
    const mapped = mapCaptureEventToFlyerFields(
      {
        titulo_evento: null,
        atracao: '',
        palco: null,
        data_dia_mes: '10/12',
        dia_semana: null,
        proxima_semana: false,
        horario_inicio: '19:00',
        gratuito: true,
        local_nome: 'SESC Feira',
        logradouro: null,
        bairro: 'Centro',
        cidade_inferida: 'Feira de Santana',
        estado_inferido: 'BA',
        confianca_extracao: 'BAIXA',
      },
      '2026-12-05'
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.titleInferred).toBe(true);
    expect(mapped!.title).toContain('SESC Feira');
  });

  it('marca title em incompleteFields no enriquecimento', async () => {
    const mapped = mapCaptureEventToFlyerFields(
      {
        titulo_evento: null,
        atracao: 'x',
        palco: 'Palco 1',
        data_dia_mes: '12/12',
        dia_semana: null,
        proxima_semana: false,
        horario_inicio: null,
        gratuito: false,
        local_nome: 'Praça da Bandeira',
        logradouro: null,
        bairro: null,
        cidade_inferida: 'Feira de Santana',
        estado_inferido: 'BA',
        confianca_extracao: 'BAIXA',
      },
      '2026-12-05'
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.titleInferred).toBe(true);
    const enriched = await enrichPrintExtractedEvent(mapped!);
    expect(enriched.incompleteFields).toContain('title');
    expect(enriched.inferredFields).toContain('title');
  });
});

describe('coerceFlyerEventItem', () => {
  it('retorna null quando não há indícios para título', () => {
    expect(
      coerceFlyerEventItem({
        title: '',
        artists: [],
        date: '',
        venueName: '',
      })
    ).toBeNull();
  });
});