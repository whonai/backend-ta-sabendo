import type { FlyerExtractConfidence } from './flyerIaGeminiConfidence';

export type FlyerFieldSourceKind = 'literal' | 'inferred' | 'absent';

export type FlyerFieldProvenance = {
  source: FlyerFieldSourceKind;
  confidence?: FlyerExtractConfidence;
  /** Texto lido no cartaz/legenda (quando literal) ou expressão original (ex. "amanhã"). */
  literalHint?: string;
  /** Motivo curto quando ausente ou inferido. */
  note?: string;
};

export type FlyerExtractFieldProvenance = {
  date?: FlyerFieldProvenance;
  startTime?: FlyerFieldProvenance;
  venue?: FlyerFieldProvenance;
  address?: FlyerFieldProvenance;
  cityState?: FlyerFieldProvenance;
  price?: FlyerFieldProvenance;
};

const GEMINI_FONTE_MAP: Record<string, FlyerFieldSourceKind> = {
  literal: 'literal',
  lido: 'literal',
  texto: 'literal',
  inferido: 'inferred',
  inferida: 'inferred',
  calculado: 'inferred',
  ausente: 'absent',
  vazio: 'absent',
  null: 'absent',
};

export function mapGeminiFonteCampo(raw: unknown): FlyerFieldSourceKind | undefined {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  if (!key) return undefined;
  return GEMINI_FONTE_MAP[key];
}

export function readFlyerFieldProvenanceFromCaptureRow(
  data: Record<string, unknown>
): FlyerExtractFieldProvenance {
  const out: FlyerExtractFieldProvenance = {};

  const dateSource = mapGeminiFonteCampo(data.fonte_data);
  if (dateSource) {
    out.date = {
      source: dateSource,
      literalHint: String(data.texto_data_literal ?? '').trim() || undefined,
      note: String(data.motivo_data_ausente ?? '').trim() || undefined,
    };
  }

  const timeSource = mapGeminiFonteCampo(data.fonte_horario);
  if (timeSource) {
    out.startTime = {
      source: timeSource,
      literalHint: String(data.texto_horario_literal ?? '').trim() || undefined,
      note: String(data.motivo_horario_ausente ?? '').trim() || undefined,
    };
  }

  const venueSource = mapGeminiFonteCampo(data.fonte_local);
  if (venueSource) {
    out.venue = {
      source: venueSource,
      note: String(data.motivo_local_ausente ?? '').trim() || undefined,
    };
  }

  const addressSource = mapGeminiFonteCampo(data.fonte_endereco);
  if (addressSource) {
    out.address = {
      source: addressSource,
      note: String(data.motivo_endereco_ausente ?? '').trim() || undefined,
    };
  }

  const citySource = mapGeminiFonteCampo(data.fonte_cidade_uf);
  if (citySource) {
    out.cityState = {
      source: citySource,
      note: String(data.motivo_cidade_ausente ?? '').trim() || undefined,
    };
  }

  const priceSource = mapGeminiFonteCampo(data.fonte_preco);
  if (priceSource) {
    out.price = {
      source: priceSource,
      note: String(data.motivo_preco_ausente ?? '').trim() || undefined,
    };
  }

  return out;
}

const FIELD_KEYS = ['date', 'startTime', 'venue', 'address', 'cityState', 'price'] as const;
type FieldKey = (typeof FIELD_KEYS)[number];

function isFieldKey(value: string): value is FieldKey {
  return (FIELD_KEYS as readonly string[]).includes(value);
}

function sanitizeFieldEntry(raw: unknown): FlyerFieldProvenance | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const row = raw as Record<string, unknown>;
  const source =
    mapGeminiFonteCampo(row.source) ??
    mapGeminiFonteCampo(row.fonte) ??
    (['literal', 'inferred', 'absent'].includes(String(row.source || '').toLowerCase())
      ? (String(row.source).toLowerCase() as FlyerFieldSourceKind)
      : undefined);
  if (!source) return undefined;
  const literalHint = String(row.literalHint ?? row.texto_literal ?? '').trim();
  const note = String(row.note ?? row.motivo ?? '').trim();
  return {
    source,
    ...(literalHint ? { literalHint: literalHint.slice(0, 120) } : {}),
    ...(note ? { note: note.slice(0, 200) } : {}),
  };
}

/** Normaliza proveniência vinda do Mongo ou do publish — omite objeto vazio. */
export function sanitizeFlyerFieldProvenance(
  raw: unknown
): FlyerExtractFieldProvenance | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const input = raw as Record<string, unknown>;
  const out: FlyerExtractFieldProvenance = {};
  for (const key of FIELD_KEYS) {
    const entry = sanitizeFieldEntry(input[key]);
    if (entry) {
      out[key] = entry;
    }
  }
  for (const [key, value] of Object.entries(input)) {
    if (isFieldKey(key) || out[key as FieldKey]) continue;
    const entry = sanitizeFieldEntry(value);
    if (entry) {
      out[key as FieldKey] = entry;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const ADMIN_FIELD_LABELS: Record<FieldKey, string> = {
  date: 'Data',
  startTime: 'Horário',
  venue: 'Local',
  address: 'Endereço',
  cityState: 'Cidade/UF',
  price: 'Preço',
};

const ADMIN_SOURCE_LABELS: Record<FlyerFieldSourceKind, string> = {
  literal: 'Literal',
  inferred: 'Inferido',
  absent: 'Ausente',
};

export type AdminFlyerFieldProvenanceRow = {
  field: FieldKey;
  fieldLabel: string;
  source: FlyerFieldSourceKind;
  sourceLabel: string;
  literalHint?: string;
  note?: string;
};

/** Lista plana para payload admin / revisão (documentos antigos → array vazio). */
export function flyerFieldProvenanceForAdmin(
  raw: unknown
): AdminFlyerFieldProvenanceRow[] {
  const parsed = sanitizeFlyerFieldProvenance(raw);
  if (!parsed) return [];
  const rows: AdminFlyerFieldProvenanceRow[] = [];
  for (const key of FIELD_KEYS) {
    const entry = parsed[key];
    if (!entry) continue;
    rows.push({
      field: key,
      fieldLabel: ADMIN_FIELD_LABELS[key],
      source: entry.source,
      sourceLabel: ADMIN_SOURCE_LABELS[entry.source],
      ...(entry.literalHint ? { literalHint: entry.literalHint } : {}),
      ...(entry.note ? { note: entry.note } : {}),
    });
  }
  return rows;
}