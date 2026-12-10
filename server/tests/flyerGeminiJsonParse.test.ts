import {
  parseFlyerGeminiJsonPayload,
  removeTrailingCommasFromJson,
  stripMarkdownJsonFence,
} from '../src/services/eventExtractor/flyerGeminiJsonParse';
import {
  coerceFlyerEventItem,
} from '../src/services/eventExtractor/geminiFlyerFieldExtraction';

const captureEvent = (atracao: string, data: string) => ({
  titulo_evento: 'Agenda Cultural',
  atracao,
  palco: null,
  data_dia_mes: data,
  dia_semana: null,
  proxima_semana: false,
  horario_inicio: '20:00',
  gratuito: true,
  local_nome: 'Centro Cultural',
  logradouro: null,
  bairro: 'Centro',
  cidade_inferida: 'Feira de Santana',
  estado_inferido: 'BA',
  confianca_extracao: 'ALTA',
});

describe('stripMarkdownJsonFence', () => {
  it('remove bloco ```json', () => {
    const raw = '```json\n{"events":[]}\n```';
    expect(stripMarkdownJsonFence(raw)).toBe('{"events":[]}');
  });
});

describe('removeTrailingCommasFromJson', () => {
  it('remove vírgula antes de ] ou }', () => {
    const raw = '{"events":[{"title":"A",},]}';
    expect(removeTrailingCommasFromJson(raw)).toBe('{"events":[{"title":"A"}]}');
  });
});

describe('parseFlyerGeminiJsonPayload', () => {
  it('parse JSON válido com vários eventos (schema capture)', () => {
    const payload = {
      events: [captureEvent('Banda Um', '10/12'), captureEvent('Banda Dois', '11/12')],
    };
    const parsed = parseFlyerGeminiJsonPayload(JSON.stringify(payload));
    expect(Array.isArray(parsed.events)).toBe(true);
    expect((parsed.events as unknown[]).length).toBe(2);
  });

  it('recupera objetos completos quando o JSON está truncado no meio do array', () => {
    const full = JSON.stringify({
      events: [captureEvent('Completo A', '01/12'), captureEvent('Completo B', '02/12')],
    });
    const truncated = full.slice(0, full.length - 40);
    const parsed = parseFlyerGeminiJsonPayload(truncated);
    const events = parsed.events as Record<string, unknown>[];
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(String(events[0]!.atracao)).toBe('Completo A');
  });

  it('aceita trailing comma após limpeza', () => {
    const raw = `{"events":[${JSON.stringify(captureEvent('Show', '05/12'))},]}`;
    const parsed = parseFlyerGeminiJsonPayload(raw);
    expect((parsed.events as unknown[]).length).toBe(1);
  });

  it('lança erro amigável quando não há recuperação possível', () => {
    expect(() => parseFlyerGeminiJsonPayload('not json at all')).toThrow(
      /não foi possível ler a resposta da ia/i
    );
  });

  it('recupera só o primeiro evento quando o segundo está malformado (aspas não escapadas)', () => {
    const first = JSON.stringify(captureEvent('Ok', '03/12'));
    const broken = `{"events":[${first}, {"atracao": "Show com "aspas" quebradas", "titulo_evento": null`;
    const parsed = parseFlyerGeminiJsonPayload(broken);
    const events = parsed.events as Record<string, unknown>[];
    expect(events).toHaveLength(1);
    expect(String(events[0]!.atracao)).toBe('Ok');
  });
});

describe('coerceFlyerEventItem com payload legado em inglês', () => {
  it('coerce múltiplos itens events[] após parse', () => {
    const payload = parseFlyerGeminiJsonPayload(
      JSON.stringify({
        events: [
          {
            title: 'Show Alpha',
            artists: ['DJ X'],
            date: '2026-12-10',
            startTime: '21:00',
            venueName: 'Bar',
            neighborhood: 'Centro',
            city: 'Feira de Santana',
            state: 'BA',
            category: 'shows',
            isFree: true,
          },
          {
            title: 'Show Beta',
            artists: [],
            date: '2026-12-11',
            startTime: '22:00',
            venueName: 'Praça',
            neighborhood: '',
            city: 'Feira de Santana',
            state: 'BA',
            category: 'shows',
            isFree: false,
            price: 'R$ 20',
          },
        ],
      })
    );
    const rows = (payload.events as Record<string, unknown>[])
      .map((item) => coerceFlyerEventItem(item))
      .filter((row): row is NonNullable<typeof row> => row != null);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.title).toBe('Show Alpha');
    expect(rows[1]!.title).toBe('Show Beta');
    expect(rows[1]!.price).toBe('R$ 20');
  });
});