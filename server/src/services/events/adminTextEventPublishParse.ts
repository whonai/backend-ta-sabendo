import { FLYER_PUBLISH_BATCH_MAX } from '../../utils/flyerAlreadyRegistered';

export class TextPublishParseError extends Error {
  readonly code = 'text_publish_parse_failed';
  constructor(message: string) {
    super(message);
    this.name = 'TextPublishParseError';
  }
}

export function stripMarkdownJsonFence(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('```')) {
    return t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return t;
}

export function parseTextPublishJsonItems(jsonText: string): Record<string, unknown>[] {
  const cleaned = stripMarkdownJsonFence(jsonText);
  if (!cleaned) {
    throw new TextPublishParseError('Cole o JSON retornado pelo Gemini.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new TextPublishParseError('JSON inválido — confira vírgulas, aspas e colchetes.');
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      throw new TextPublishParseError('O array está vazio — inclua ao menos um evento.');
    }
    if (parsed.length > FLYER_PUBLISH_BATCH_MAX) {
      throw new TextPublishParseError(`Máximo de ${FLYER_PUBLISH_BATCH_MAX} eventos por vez.`);
    }
    return parsed.map((row, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new TextPublishParseError(`Evento #${i + 1}: cada item deve ser um objeto { ... }.`);
      }
      return row as Record<string, unknown>;
    });
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.events)) {
      const nested = obj.events;
      if (nested.length === 0) {
        throw new TextPublishParseError('A lista "events" está vazia.');
      }
      if (nested.length > FLYER_PUBLISH_BATCH_MAX) {
        throw new TextPublishParseError(`Máximo de ${FLYER_PUBLISH_BATCH_MAX} eventos por vez.`);
      }
      return nested.map((row, i) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          throw new TextPublishParseError(
            `Evento #${i + 1}: cada item em events[] deve ser um objeto.`
          );
        }
        return row as Record<string, unknown>;
      });
    }
    return [obj];
  }

  throw new TextPublishParseError('Envie um objeto { ... } ou um array [ { ... }, ... ].');
}