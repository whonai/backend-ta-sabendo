/** Parse e recuperação parcial de JSON retornado pelo Gemini na extração de flyers. */

const FLYER_JSON_ARRAY_KEYS = ['events', 'eventos'] as const;

export function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    return fenced[1]!.trim();
  }
  return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

export function removeTrailingCommasFromJson(json: string): string {
  return json.replace(/,(\s*[}\]])/g, '$1');
}

function tryParseJsonObject(json: string): Record<string, unknown> | null {
  try {
    const data = JSON.parse(json) as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return null;
    }
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

function hasFlyerEventsArray(data: Record<string, unknown>): boolean {
  for (const key of FLYER_JSON_ARRAY_KEYS) {
    const arr = data[key];
    if (Array.isArray(arr) && arr.length > 0) {
      return true;
    }
  }
  return Boolean(data.title);
}

function extractCompleteObjectsFromArrayBody(arrayBody: string): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectStart = -1;

  for (let i = 0; i < arrayBody.length; i += 1) {
    const ch = arrayBody[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        objectStart = i;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objectStart >= 0) {
        const slice = arrayBody.slice(objectStart, i + 1);
        const obj = tryParseJsonObject(slice);
        if (obj) {
          items.push(obj);
        }
        objectStart = -1;
      }
    }
  }
  return items;
}

function recoverFromEventsArraySlice(cleaned: string): Record<string, unknown> | null {
  for (const key of FLYER_JSON_ARRAY_KEYS) {
    const marker = new RegExp(`"${key}"\\s*:\\s*\\[`, 'i');
    const match = marker.exec(cleaned);
    if (!match || match.index == null) {
      continue;
    }
    const bracketIndex = cleaned.indexOf('[', match.index);
    if (bracketIndex < 0) {
      continue;
    }
    const body = cleaned.slice(bracketIndex + 1);
    const objects = extractCompleteObjectsFromArrayBody(body);
    if (objects.length > 0) {
      return { [key]: objects };
    }
  }
  return null;
}

function tryCloseTruncatedFlyerJson(cleaned: string): Record<string, unknown> | null {
  const suffixes = ['"}]}', '"}]', ']}', '}]', ']}', '"]}', '"]', '}'];
  for (const suffix of suffixes) {
    const parsed = tryParseJsonObject(cleaned + suffix);
    if (parsed && hasFlyerEventsArray(parsed)) {
      return parsed;
    }
  }
  return null;
}

/**
 * Tenta parse estrito e, se falhar, recupera itens completos do array `events` / `eventos`.
 */
export function parseFlyerGeminiJsonPayload(raw: string): Record<string, unknown> {
  const cleaned = removeTrailingCommasFromJson(stripMarkdownJsonFence(raw));
  if (!cleaned) {
    throw new Error('Flyer IA: resposta vazia da IA');
  }

  const direct = tryParseJsonObject(cleaned);
  if (direct) {
    return direct;
  }

  const closed = tryCloseTruncatedFlyerJson(cleaned);
  if (closed) {
    return closed;
  }

  const partial = recoverFromEventsArraySlice(cleaned);
  if (partial) {
    return partial;
  }

  throw new Error(
    'Flyer IA: não foi possível ler a resposta da IA. Tente recortar o print ou dividir a programação em imagens menores.'
  );
}

export function isFlyerGeminiJsonParseFailure(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  return (
    msg.startsWith('flyer ia: não foi possível ler') ||
    msg.includes('json inválido') ||
    msg.includes('unexpected token') ||
    msg.includes('expected double-quoted property name')
  );
}