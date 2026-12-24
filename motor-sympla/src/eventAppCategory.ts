import { mapSymplaCategoryToApp } from './symplaAppCategory.js';

/**
 * Categorias públicas fixas do app (mapa + aba Eventos).
 */
export type AppEventCategory =
  | 'shows'
  | 'bailes'
  | 'cultura_rua'
  | 'barzinho'
  | 'cultura'
  | 'esporte'
  | 'infantil'
  | 'espiritualidade'
  | 'palestras'
  | 'gastronomia';

export const APP_EVENT_CATEGORY_VALUES: readonly AppEventCategory[] = [
  'shows',
  'bailes',
  'cultura_rua',
  'barzinho',
  'cultura',
  'esporte',
  'infantil',
  'espiritualidade',
  'palestras',
  'gastronomia',
] as const;

export const APP_EVENT_CATEGORY_LABELS: Record<AppEventCategory, string> = {
  shows: 'Shows e Festas',
  bailes: 'Bailes',
  cultura_rua: 'Cultura de Rua',
  barzinho: 'Barzinho',
  cultura: 'Arte e Teatro',
  esporte: 'Esporte',
  infantil: 'Infantil',
  espiritualidade: 'Fé e Espiritualidade',
  palestras: 'Palestras',
  gastronomia: 'Gastronomia',
};

/** Rótulos antigos ainda possíveis no Mongo até a migração. */
const LEGACY_STORED_CATEGORY_LABELS: Partial<Record<AppEventCategory, readonly string[]>> = {
  shows: ['Shows & Festas'],
  cultura: ['Cultura', 'Arte & Teatro'],
  infantil: ['Infantil', 'Kids'],
  espiritualidade: ['Espiritualidade', 'Fé & Espiritualidade'],
  palestras: ['Palestra'],
};

const LEGACY_HUMAN_LABEL_TO_SLUG: Record<string, AppEventCategory> = {
  cultura: 'cultura',
  infantil: 'infantil',
  kids: 'infantil',
  espiritualidade: 'espiritualidade',
  palestra: 'palestras',
  palestras: 'palestras',
  bailes: 'bailes',
  cultura_de_rua: 'cultura_rua',
  gastronomia: 'gastronomia',
};

function foldCategoryLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s*&\s*/g, ' e ');
}

function categorySlugFromHumanLabel(raw: string): AppEventCategory | null {
  const folded = foldCategoryLabel(raw);
  for (const slug of APP_EVENT_CATEGORY_VALUES) {
    if (folded === foldCategoryLabel(APP_EVENT_CATEGORY_LABELS[slug])) {
      return slug;
    }
  }
  return LEGACY_HUMAN_LABEL_TO_SLUG[folded] ?? null;
}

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
  gastronomico: 'gastronomia',
  gastronomia: 'gastronomia',
  bailes: 'bailes',
  baile: 'bailes',
  cultura_rua: 'cultura_rua',
  cultura_de_rua: 'cultura_rua',
  infantil: 'infantil',
  kids: 'infantil',
  cultura: 'cultura',
  teatro_arte: 'cultura',
  teatro: 'cultura',
  teatro_standup: 'cultura',
  cultural: 'cultura',
  cultura_leitura: 'cultura',
  esporte: 'esporte',
  ar_livre: 'esporte',
  futebol: 'esporte',
  feiras: 'esporte',
  lazer_esporte: 'esporte',
  esportes: 'esporte',
  espiritualidade: 'espiritualidade',
  religiao: 'espiritualidade',
  religiao_espiritualidade: 'espiritualidade',
  palestras: 'palestras',
  congressos: 'palestras',
  cursos: 'palestras',
  workshops: 'palestras',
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

/** Sinais espirituais explícitos — valem em título, descrição e local. */
const ESPIRITUALIDADE_STRONG_PATTERN =
  /\b(candomble|umbanda|terreiro|axe religioso|axe\b|gira|xire|orixa|orixas|iemanja|lavagem de|toque de|missa|culto|louvor|gospel|vigilia|novena|procissao|padroeiro|encontro catolic|encontro evangelic|centro espirita|kardec|espirita|espiritismo|retiro espiritual|meditacao|holistico|budismo|oracao|terco|batismo|eucaristia|juventude catolic|congresso de jovens|congresso evangelic|festa de santos|umbandista|macumba|quimbanda|nacao|prece|sacramento)\b/i;

/** Só no nome do evento — no endereço/local, igreja/templo não define categoria (pátio de igreja, etc.). */
const ESPIRITUALIDADE_VENUE_NAME_PATTERN = /\b(igreja|templo)\b/i;

const ESPIRITUALIDADE_EVENT_PATTERN = new RegExp(
  `${ESPIRITUALIDADE_STRONG_PATTERN.source}|${ESPIRITUALIDADE_VENUE_NAME_PATTERN.source}`,
  'i'
);

const PALESTRAS_PATTERN =
  /\b(palestra|seminario|workshop|congresso|curso|mentoria|treinamento|capacitacao|talk\b|forum|simposio|oficina|masterclass|encontro de negocios|formacao)\b/i;

const KEYWORD_RULES: { category: AppEventCategory; pattern: RegExp }[] = [
  { category: 'espiritualidade', pattern: ESPIRITUALIDADE_EVENT_PATTERN },
  {
    category: 'infantil',
    pattern:
      /\b(infantil|infanto|crianca|criancas|kids|baby|bebe|circo|palhaco|contacao de hist|familia|pequenos|teen)\b/i,
  },
  { category: 'palestras', pattern: PALESTRAS_PATTERN },
  {
    category: 'gastronomia',
    pattern:
      /\b(festival gastronom|degustacao|feira culinaria|food truck|jantar tematico|almoco tematico|gastronomico)\b/i,
  },
  {
    category: 'barzinho',
    pattern:
      /\b(barzinho|bar\b|pub\b|boteco|acustico|voz e violao|happy hour|chopp|drinks?|cervejaria|roda de samba|samba de mesa|pagode de mesa|resenha)\b/i,
  },
  {
    category: 'bailes',
    pattern:
      /\b(baile funk|baile\b|pagod[aã]o|charme|flashback|funk\b|pagode dan[cç]ante|festa funk)\b/i,
  },
  {
    category: 'cultura_rua',
    pattern:
      /\b(batalha de rima|batalha de mc|hip[\s-]?hop|breakdance|graffiti|graffite|rod(a|as) de rima|rap battle|street dance|cultura de rua|skate jam|jam de skate)\b/i,
  },
  {
    category: 'cultura',
    pattern:
      /\b(teatro|espetaculo|stand[\s-]?up|comedia|cinema|cine|mostra|exposicao|museu|galeria|arte\b|pcd|cultural|leitura|musical\b|danca\b|ballet|literatura|poesia)\b/i,
  },
  {
    category: 'esporte',
    pattern:
      /\b(corrida|trilha|feira livre|parque|yoga|esporte|futebol|campeonato|maratona|outdoor|ar livre|ciclismo|bike|treino|crossfit|natacao|surf|basquete|volei|beach tennis)\b/i,
  },
  {
    category: 'shows',
    pattern:
      /\b(show\b|festa|festival|dj\b|eletronica|sertanejo|pagode|forro|rock\b|mpb|samba|batucada|bloco|trio eletrico|afro|reggae|trap\b)\b/i,
  },
];

function matchKeywordCategory(
  text: string,
  options: { venueOnly: boolean }
): AppEventCategory | null {
  if (!text.trim()) return null;
  for (const rule of KEYWORD_RULES) {
    if (rule.category === 'espiritualidade') {
      const spiritualPattern = options.venueOnly
        ? ESPIRITUALIDADE_STRONG_PATTERN
        : ESPIRITUALIDADE_EVENT_PATTERN;
      if (spiritualPattern.test(text)) return 'espiritualidade';
      continue;
    }
    if (rule.pattern.test(text)) return rule.category;
  }
  return null;
}

export function normalizeAppEventCategory(raw: string | null | undefined): AppEventCategory {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'shows';

  const fromLabel = categorySlugFromHumanLabel(trimmed);
  if (fromLabel) return fromLabel;

  const key = trimmed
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

/** Valores exatos de `category` no Mongo para filtro indexado (`$in`). */
export function appEventCategoryFilterValues(raw: string | null | undefined): string[] {
  const slug = normalizeAppEventCategory(raw);
  const values = new Set<string>([slug, APP_EVENT_CATEGORY_LABELS[slug]]);
  for (const legacy of LEGACY_STORED_CATEGORY_LABELS[slug] ?? []) {
    values.add(legacy);
  }
  return [...values];
}

/** Classificação automática por categoria de origem + palavras-chave no texto. */
export function classifyEventCategory(input: ClassifyInput): AppEventCategory {
  const symplaMapped = mapSymplaCategoryToApp(input.symplaCategory);
  const fromSymplaLabel = input.symplaCategory?.trim()
    ? normalizeAppEventCategory(input.symplaCategory)
    : null;

  const eventText = normalizeText([input.title, input.description, input.symplaCategory]);
  const fromEventKeywords = matchKeywordCategory(eventText, { venueOnly: false });
  if (fromEventKeywords) return fromEventKeywords;

  const venueText = normalizeText([input.venueName]);
  const fromVenueKeywords = matchKeywordCategory(venueText, { venueOnly: true });
  if (fromVenueKeywords) return fromVenueKeywords;

  if (symplaMapped) return symplaMapped;
  if (fromSymplaLabel && fromSymplaLabel !== 'shows') return fromSymplaLabel;

  return normalizeAppEventCategory(
    input.rawCategory || input.sourceCategory || input.symplaCategory || ''
  );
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