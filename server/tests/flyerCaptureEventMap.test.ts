import {
  mapCaptureEventToFlyerFields,
  resolveDayMonthToYmd,
} from '../src/services/eventExtractor/flyerCaptureEventMap';

describe('resolveDayMonthToYmd', () => {
  it('escolhe a próxima data no ano corrente', () => {
    expect(resolveDayMonthToYmd('20/12', '2026-12-05')).toBe('2026-12-20');
  });

  it('avança para o ano seguinte quando o dia/mês já passou', () => {
    expect(resolveDayMonthToYmd('05/12', '2026-12-06')).toBe('2027-12-05');
  });
});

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

    expect(mapped.title).toBe('Feira Baiana da Agricultura Familiar');
    expect(mapped.artists).toEqual(['Adelmario Coelho (Palco Arena)']);
    expect(mapped.date).toBe('2026-12-06');
    expect(mapped.startTime).toBe('20:00');
    expect(mapped.venueName).toBe('Parque Costa Azul');
    expect(mapped.city).toBe('Salvador');
    expect(mapped.state).toBe('BA');
    expect(mapped.isFree).toBe(true);
    expect(mapped.isOnline).toBe(false);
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

    expect(mapped.title).toBe('Show de Forró');
    expect(mapped.startTime).toBe('20:00');
    expect(mapped.isOnline).toBe(true);
  });
});