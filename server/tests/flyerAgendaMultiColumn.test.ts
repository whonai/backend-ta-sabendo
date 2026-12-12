import { buildFlyerCaptureVisionPrompt } from '../src/services/eventExtractor/flyerCaptureGeminiSchema';
import { coerceCaptureEventsPayload } from '../src/services/eventExtractor/flyerCaptureEventMap';
import {
  resolveDayMonthToYmd,
} from '../src/services/eventExtractor/flyerCaptureEventMap';
import { formatYmdInBahia, isValidYmd } from '../src/utils/eventSchedule';
import { resolveFlyerEventDate } from '../src/services/eventExtractor/flyerResolveEventDate';

function captureEventRow(partial: Record<string, unknown>): Record<string, unknown> {
  return {
    titulo_evento: null,
    atracao: 'Banda Teste',
    palco: null,
    data_dia_mes: null,
    dia_semana: null,
    proxima_semana: false,
    horario_inicio: '18:00',
    gratuito: true,
    local_nome: 'Largo do Santo Antônio Além do Carmo',
    logradouro: null,
    bairro: null,
    cidade_inferida: 'Salvador',
    estado_inferido: 'BA',
    categoria_evento: 'samba',
    confianca_extracao: 'ALTA',
    motivo_revisao: 'Dados completos e claros',
    fonte_data: 'LITERAL',
    fonte_horario: 'LITERAL',
    fonte_local: 'LITERAL',
    fonte_endereco: 'AUSENTE',
    fonte_cidade_uf: 'LITERAL',
    fonte_preco: 'LITERAL',
    texto_data_literal: null,
    ...partial,
  };
}

describe('flyer agenda duas colunas', () => {
  const referenceYmd = formatYmdInBahia();

  it('prompt instrui leitura esquerda→direita e cabeçalhos de seção', () => {
    const prompt = buildFlyerCaptureVisionPrompt({ referenceYmd });
    expect(prompt).toContain('coluna da ESQUERDA');
    expect(prompt).toContain('SÁBADO (12/12)');
    expect(prompt).toContain('fonte_data=LITERAL');
  });

  it('aceita data_dia_mes já em YYYY-MM-DD (resposta do Gemini)', () => {
    const ymd = '2026-12-12';
    expect(isValidYmd(ymd)).toBe(true);
    const resolved = resolveFlyerEventDate({ dataDiaMes: ymd }, referenceYmd);
    expect(resolved.ymd).toBe(ymd);
    expect(resolved.inferred).toBe(false);
  });

  it('propaga DOMINGO (13/12) da coluna esquerda para eventos sem data na coluna direita', () => {
    const satYmd = resolveDayMonthToYmd('12/12', referenceYmd);
    const sunYmd = resolveDayMonthToYmd('13/12', referenceYmd);

    const events = coerceCaptureEventsPayload(
      {
        events: [
          captureEventRow({
            atracao: 'Show Sáb 1',
            data_dia_mes: '12/12',
            texto_data_literal: 'SÁBADO (12/12)',
          }),
          captureEventRow({
            atracao: 'Show Sáb 2',
            data_dia_mes: '12/12',
            horario_inicio: '20:00',
            texto_data_literal: 'SÁBADO (12/12)',
          }),
          captureEventRow({
            atracao: 'Show Dom 1',
            data_dia_mes: '13/12',
            texto_data_literal: 'DOMINGO (13/12)',
          }),
          captureEventRow({
            atracao: 'Show Dom coluna direita',
            data_dia_mes: null,
            dia_semana: null,
            fonte_data: 'INFERIDO',
            texto_data_literal: 'DOMINGO (13/12)',
          }),
        ],
      },
      referenceYmd
    );

    expect(events).toHaveLength(4);
    expect(events[0]!.date).toBe(satYmd);
    expect(events[1]!.date).toBe(satYmd);
    expect(events[1]!.startTime).toBe('20:00');
    expect(events[2]!.date).toBe(sunYmd);
    expect(events[3]!.date).toBe(sunYmd);
    expect(events[3]!.dateInferred).toBe(true);
    expect(events[3]!.confidence).toBe('high');
  });
});