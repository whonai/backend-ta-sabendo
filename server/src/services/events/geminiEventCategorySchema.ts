/**
 * Categorias oficiais do enum JSON Schema na chamada Gemini (rótulos humanos).
 * @see extractArtistsWithGemini
 */
export const GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS = [
  'Shows e Festas',
  'Bailes',
  'Cultura de Rua',
  'Barzinho',
  'Arte e Teatro',
  'Infantil',
  'Esporte',
  'Palestras',
  'Fé e Espiritualidade',
  'Gastronomia',
] as const;

export type GeminiOfficialEventCategoryLabel =
  (typeof GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS)[number];

export const GEMINI_EVENT_CATEGORY_CLASSIFICATION_RULES = `REGRAS DE CLASSIFICAÇÃO (campo category — use EXATAMENTE um rótulo da lista):
- Shows e Festas: grandes shows, festivais, trios elétricos, baladas convencionais e festas gerais com atrações de palco (não baile dançante de funk/pagodão).
- Bailes: baile funk, pagodão, charme, flashbacks, bailes dançantes e temáticos.
- Cultura de Rua: batalhas de rima/MC, hip-hop, breakdance, graffiti, skate, rodas culturais e eventos urbanos de rua.
- Barzinho: samba de raiz, voz e violão, pagode de mesa, resenhas em bares/restaurantes (música ao vivo intimista).
- Arte e Teatro: peças teatrais, exposições, cinema, shows de humor e stand-up comedy.
- Infantil: eventos infantis, circo, parques e recreação para crianças.
- Esporte: corridas, torneios, campeonatos, beach tennis, yoga, atividades físicas (skate como esporte competitivo pode ser Esporte; jam/roda de rua → Cultura de Rua).
- Palestras: cursos, workshops, treinamentos, congressos, feiras de negócios.
- Fé e Espiritualidade: missas, cultos, retiros, encontros religiosos, meditação.
- Gastronomia: festivais gastronômicos, almoços/jantares temáticos, feiras culinárias, degustações (sem foco principal em show/banda).`;

const LABEL_TO_SLUG: Record<GeminiOfficialEventCategoryLabel, string> = {
  'Shows e Festas': 'shows',
  Bailes: 'bailes',
  'Cultura de Rua': 'cultura_rua',
  Barzinho: 'barzinho',
  'Arte e Teatro': 'cultura',
  Infantil: 'infantil',
  Esporte: 'esporte',
  Palestras: 'palestras',
  'Fé e Espiritualidade': 'espiritualidade',
  Gastronomia: 'gastronomia',
};

function foldCategoryLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s*&\s*/g, ' e ');
}

const FOLDED_ALIASES: Record<string, string> = {
  kids: 'infantil',
  'shows e festas': 'shows e festas',
  'shows & festas': 'shows e festas',
  'arte e teatro': 'arte e teatro',
  'arte & teatro': 'arte e teatro',
  'fe e espiritualidade': 'fe e espiritualidade',
  'fe & espiritualidade': 'fe e espiritualidade',
  'cultura de rua': 'cultura de rua',
};

/** Gemini label → slug canônico do app/Mongo. */
export function appEventSlugFromGeminiCategoryLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'shows';
  const direct = LABEL_TO_SLUG[trimmed as GeminiOfficialEventCategoryLabel];
  if (direct) return direct;

  const folded = foldCategoryLabel(trimmed);
  const alias = FOLDED_ALIASES[folded];
  if (alias) {
    for (const label of GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS) {
      if (foldCategoryLabel(label) === alias) {
        return LABEL_TO_SLUG[label];
      }
    }
  }

  for (const label of GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS) {
    if (foldCategoryLabel(label) === folded) {
      return LABEL_TO_SLUG[label];
    }
  }

  return 'shows';
}