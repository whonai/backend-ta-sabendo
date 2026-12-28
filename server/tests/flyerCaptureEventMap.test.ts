import {
  coerceCaptureEventsPayload,
  mapCaptureEventToFlyerFields,
} from '../src/services/eventExtractor/flyerCaptureEventMap';
import { buildFlyerTitleFromEventAndAttraction } from '../src/services/eventExtractor/flyerResolveDisplayTitle';

describe('mapCaptureEventToFlyerFields', () => {
  it('mapeia exemplo de agenda com palco e geografia', () => {
    const mapped = mapCaptureEventToFlyerFields(
      {
        titulo_evento: 'Feira Baiana da Agricultura Familiar',
        atracao: 'Adelmario Coelho',
        palco: 'Palco Arena',
        data_dia_mes: '06/12',
        horario_inicio: '20:00',
        gratuito: true,
        local_nome: 'Parque Costa Azul',
        logradouro: null,
        bairro: null,
        cidade_inferida: 'Salvador',
        estado_inferido: 'BA',
        confianca_extracao: 'ALTA',
      },
      '2026-12-05'
    );

    expect(mapped).not.toBeNull();
    expect(mapped!.title).toBe('Feira Baiana da Agricultura Familiar');
    expect(mapped!.artists).toEqual(['Adelmario Coelho (Palco Arena)']);
    expect(mapped!.date).toBe('2026-12-06');
    expect(mapped!.startTime).toBe('20:00');
    expect(mapped!.venueName).toBe('Parque Costa Azul');
    expect(mapped!.city).toBe('Salvador');
    expect(mapped!.state).toBe('BA');
    expect(mapped!.isFree).toBe(true);
    expect(mapped!.isOnline).toBe(false);
  });

  it('usa atração como título quando titulo_evento for null', () => {
    const mapped = mapCaptureEventToFlyerFields(
      {
        titulo_evento: null,
        atracao: 'Show de Forró',
        palco: null,
        data_dia_mes: '05/12',
        horario_inicio: null,
        gratuito: false,
        local_nome: 'Online',
        logradouro: null,
        bairro: null,
        cidade_inferida: null,
        estado_inferido: null,
        confianca_extracao: 'MEDIA',
      },
      '2026-12-01'
    );

    expect(mapped).not.toBeNull();
    expect(mapped!.title).toBe('Show de Forró');
    expect(mapped!.startTime).toBe('');
    expect(mapped!.startTimeMissing).toBe(true);
    expect(mapped!.isOnline).toBe(true);
  });

  it('consolida várias atrações no mesmo dia, horário e local', () => {
    const mapped = mapCaptureEventToFlyerFields(
      {
        titulo_evento: 'Natal Encantado',
        atracao: 'Orquestra Sinfônica da UEFS',
        atracoes: ['Orquestra Sinfônica da UEFS', 'Família Lima'],
        descricao: 'Orquestra Sinfônica da UEFS e Família Lima no mesmo show.',
        palco: null,
        data_dia_mes: '10/12',
        dia_semana: 'Quinta',
        proxima_semana: false,
        horario_inicio: '19:00',
        gratuito: true,
        local_nome: 'Teatro Municipal',
        logradouro: null,
        bairro: 'Centro',
        cidade_inferida: 'Feira de Santana',
        estado_inferido: 'BA',
        confianca_extracao: 'ALTA',
      },
      '2026-12-05'
    );

    expect(mapped).not.toBeNull();
    expect(mapped!.title).toBe('Natal Encantado — Orquestra Sinfônica da UEFS + Família Lima');
    expect(mapped!.artists).toEqual(['Orquestra Sinfônica da UEFS', 'Família Lima']);
    expect(mapped!.description).toContain('Orquestra Sinfônica da UEFS');
  });
});

describe('buildFlyerTitleFromEventAndAttraction', () => {
  it('mantém só o nome do evento quando não há atrações extras', () => {
    expect(buildFlyerTitleFromEventAndAttraction('Natal Encantado', '')).toBe('Natal Encantado');
  });
});

describe('coerceCaptureEventsPayload consolidação', () => {
  it('mescla objetos separados pela IA com mesmo slot', () => {
    const rows = coerceCaptureEventsPayload(
      {
        events: [
          {
            titulo_evento: 'Natal Encantado',
            atracao: 'Orquestra Sinfônica da UEFS',
            palco: null,
            data_dia_mes: '10/12',
            dia_semana: null,
            proxima_semana: false,
            horario_inicio: '19:00',
            gratuito: true,
            local_nome: 'Teatro Municipal',
            logradouro: null,
            bairro: 'Centro',
            cidade_inferida: 'Feira de Santana',
            estado_inferido: 'BA',
            confianca_extracao: 'ALTA',
          },
          {
            titulo_evento: 'Natal Encantado',
            atracao: 'Família Lima',
            palco: null,
            data_dia_mes: '10/12',
            dia_semana: null,
            proxima_semana: false,
            horario_inicio: '19:00',
            gratuito: true,
            local_nome: 'Teatro Municipal',
            logradouro: null,
            bairro: 'Centro',
            cidade_inferida: 'Feira de Santana',
            estado_inferido: 'BA',
            confianca_extracao: 'ALTA',
          },
        ],
      },
      '2026-12-05'
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.artists).toEqual([
      'Orquestra Sinfônica da UEFS',
      'Família Lima',
    ]);
    expect(rows[0]!.title).toContain('Natal Encantado');
    expect(rows[0]!.title).toContain('Família Lima');
  });
});