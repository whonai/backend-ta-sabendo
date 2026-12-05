/**
 * Categorias públicas fixas do app (mapa + aba Eventos).
 */
export type AppEventCategory =
  | 'shows'
  | 'barzinho'
  | 'infantil'
  | 'teatro_arte'
  | 'ar_livre';

export const APP_EVENT_CATEGORY_VALUES: readonly AppEventCategory[] = [
  'shows',
  'barzinho',
  'infantil',
  'teatro_arte',
  'ar_livre',
] as const;

export const APP_EVENT_CATEGORY_LABELS: Record<AppEventCategory, string> = {
  shows: 'Shows & Festas',
  barzinho: 'Barzinho',
  infantil: 'Infantil',
  teatro_arte: 'Teatro & Arte',
  ar_livre: 'Esporte & Ar Livre',
};

const LEGACY_CATEGORY_MAP: Record<string, AppEventCategory> = {
  shows: 'shows',
  festas: 'shows',
  festas_shows: 'shows',
  dj: 'shows',
  universitario: 'shows',
  gratuito: 'shows',
  espontaneo: 'shows',
  barzinho: 'barzinho',
  bares: 'barzinho',
  gastronomico: 'barzinho',
  gastronomia: 'barzinho',
  infantil: 'infantil',
  teatro_arte: 'teatro_arte',
  teatro: 'teatro_arte',
  teatro_standup: 'teatro_arte',
  cultural: 'teatro_arte',
  cultura: 'teatro_arte',
  cultura_leitura: 'teatro_arte',
  ar_livre: 'ar_livre',
  futebol: 'ar_livre',
  feiras: 'ar_livre',
  lazer_esporte: 'ar_livre',
  esportes: 'ar_livre',
  esporte: 'ar_livre',
};

type ClassifyInput = {
  title?: string;
  description?: string;
  venueName?: string;
  rawCategory?: string | null;
  symplaCategory?: string | null;
  sourceCategory?: string | null;
};

function normalizeText(parts: (string | undefined | null)[]): string {
  return parts
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const KEYWORD_RULES: { category: AppEventCategory; pattern: RegExp }[] = [
  {
    category: 'infantil',
    pattern:
      /\b(infantil|infanto|crianca|criancas|kids|baby|bebe|circo|palhaco|contacao de hist|familia|pequenos|teen)\b/i,
  },
  {
    category: 'barzinho',
    pattern:
      /\b(barzinho|bar\b|pub\b|boteco|acustico|voz e violao|happy hour|chopp|drinks?|cervejaria|gastronomia|gastronomic|comida e bebida|jantar)\b/i,
  },
  {
    category: 'teatro_arte',
    pattern:
      /\b(teatro|espetaculo|stand[\s-]?up|comedia|cinema|cine|mostra|exposicao|museu|galeria|arte\b|pcd|cultural|leitura|musical\b|danca\b|ballet)\b/i,
  },
  {
    category: 'ar_livre',
    pattern:
      /\b(corrida|trilha|feira livre|parque|yoga|esporte|futebol|campeonato|maratona|outdoor|ar livre|ciclismo|bike)\b/i,
  },
  {
    category: 'shows',
    pattern: /\b(show\b|festa|festival|dj\b|eletronica|sertanejo|pagode|forro|rock\b|mpb|baile)\b/i,
  },
];

export function normalizeAppEventCategory(raw: string | null | undefined): AppEventCategory {
  const key = (raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!key) return 'shows';
  if (APP_EVENT_CATEGORY_VALUES.includes(key as AppEventCategory)) {
    return key as AppEventCategory;
  }
  return LEGACY_CATEGORY_MAP[key] ?? 'shows';
}

/** Classificação automática por categoria de origem + palavras-chave no texto. */
export function classifyEventCategory(input: ClassifyInput): AppEventCategory {
  const fromSource = normalizeAppEventCategory(
    input.rawCategory || input.sourceCategory || input.symplaCategory || ''
  );

  const text = normalizeText([
    input.title,
    input.description,
    input.venueName,
    input.symplaCategory,
    input.rawCategory,
    input.sourceCategory,
  ]);

  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(text)) {
      return rule.category;
    }
  }

  return fromSource;
}

export function classifyAndNormalizeEventCategory(
  doc: Record<string, unknown>
): AppEventCategory {
  return classifyEventCategory({
    title: String(doc.title || ''),
    description: String(doc.description || ''),
    venueName: String(doc.venueName || ''),
    rawCategory: String(doc.category || ''),
    symplaCategory: String(doc.sympla_category || doc.symplaCategory || ''),
    sourceCategory: String(doc.app_category || ''),
  });
}