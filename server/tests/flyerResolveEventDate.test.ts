import {
  resolveDayMonthToYmd,
  resolveFlyerEventDate,
  resolveRelativeDatePhrase,
  resolveWeekdayToYmd,
} from '../src/services/eventExtractor/flyerResolveEventDate';
import { mapCaptureEventToFlyerFields } from '../src/services/eventExtractor/flyerCaptureEventMap';

describe('resolveWeekdayToYmd (America/Bahia)', () => {
  const ref = '2026-12-10'; // quinta

  it('sexta -> 2026-12-11', () => {
    expect(resolveWeekdayToYmd(5, ref, false)).toBe('2026-12-11');
  });

  it('sábado -> 2026-12-12', () => {
    expect(resolveWeekdayToYmd(6, ref, false)).toBe('2026-12-12');
  });

  it('domingo -> 2026-12-13', () => {
    expect(resolveWeekdayToYmd(0, ref, false)).toBe('2026-12-13');
  });

  it('próxima semana adiciona 7 dias', () => {
    expect(resolveWeekdayToYmd(5, ref, true)).toBe('2026-12-18');
  });
});

describe('resolveFlyerEventDate', () => {
  it('prioriza DD/MM explícito', () => {
    const r = resolveFlyerEventDate(
      { dataDiaMes: '20/12', diaSemana: 'Sexta' },
      '2026-12-10'
    );
    expect(r.ymd).toBe('2026-12-20');
    expect(r.inferred).toBe(false);
  });

  it('resolve só dia da semana em data_dia_mes', () => {
    const r = resolveFlyerEventDate({ dataDiaMes: 'Sábado' }, '2026-12-10');
    expect(r.ymd).toBe('2026-12-12');
    expect(r.inferred).toBe(true);
    expect(r.inPast).toBe(false);
  });

  it('detecta próximo sábado (+7 na semana seguinte)', () => {
    const r = resolveFlyerEventDate(
      { dataDiaMes: 'próximo sábado', proximaSemana: false },
      '2026-12-10'
    );
    expect(r.ymd).toBe('2026-12-19');
    expect(r.inferred).toBe(true);
  });

  it('parseia "12 de dezembro"', () => {
    const r = resolveFlyerEventDate({ dataDiaMes: '12 de dezembro' }, '2026-12-10');
    expect(r.ymd).toBe('2026-12-12');
    expect(r.inferred).toBe(false);
  });

  it('não joga "10 de dezembro" para o ano seguinte no fim do mês', () => {
    const r = resolveFlyerEventDate({ dataDiaMes: '10 de dezembro' }, '2026-12-11');
    expect(r.ymd).toBe('2026-12-10');
    expect(r.inPast).toBe(true);
  });

  it('resolve hoje e amanhã', () => {
    const ref = '2026-12-10';
    expect(resolveRelativeDatePhrase('hoje', ref)).toBe('2026-12-10');
    expect(resolveRelativeDatePhrase('amanhã', ref)).toBe('2026-12-11');
    const r = resolveFlyerEventDate({ dataDiaMes: 'essa sexta' }, ref);
    expect(r.ymd).toBe('2026-12-11');
    expect(r.inferred).toBe(true);
  });
});

describe('resolveDayMonthToYmd', () => {
  it('escolhe a próxima data no ano corrente', () => {
    expect(resolveDayMonthToYmd('20/12', '2026-12-05')).toBe('2026-12-20');
  });

  it('mantém dezembro no ano corrente quando o dia já passou no mesmo mês', () => {
    expect(resolveDayMonthToYmd('05/12', '2026-12-06')).toBe('2026-12-05');
    expect(resolveDayMonthToYmd('10/12', '2026-12-11')).toBe('2026-12-10');
  });

  it('avança para o ano seguinte quando o mês já passou no calendário', () => {
    expect(resolveDayMonthToYmd('05/03', '2026-12-06')).toBe('2027-03-05');
  });
});

describe('mapCaptureEventToFlyerFields weekday', () => {
  it('preenche dateInferred para agenda só com dia da semana', () => {
    const mapped = mapCaptureEventToFlyerFields(
      {
        titulo_evento: null,
        atracao: 'DJ Set',
        palco: null,
        data_dia_mes: null,
        dia_semana: 'Sexta',
        proxima_semana: false,
        horario_inicio: '22:00',
        gratuito: true,
        local_nome: 'Bar X',
        logradouro: null,
        bairro: 'Centro',
        cidade_inferida: 'Feira de Santana',
        estado_inferido: 'BA',
        confianca_extracao: 'MEDIA',
      },
      '2026-12-10'
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.date).toBe('2026-12-11');
    expect(mapped!.dateInferred).toBe(true);
  });
});