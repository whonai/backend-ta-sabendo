import type { AppEventCategory } from './eventAppCategory.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

/** @deprecated alias — use AppEventCategory */
export type SymplaAppCategory = AppEventCategory;

const SYMPLA_CATEGORY_TO_APP: { pattern: RegExp; category: AppEventCategory }[] = [
  { pattern: /infantil/i, category: 'infantil' },
  { pattern: /gastronomia/i, category: 'gastronomia' },
  { pattern: /festas?\s*e\s*shows/i, category: 'shows' },
  { pattern: /religiao|espiritual/i, category: 'espiritualidade' },
  { pattern: /congressos?\s*e\s*palestras|palestras?/i, category: 'palestras' },
  { pattern: /cursos?\s*e\s*workshops?|workshops?|cursos?/i, category: 'palestras' },
  { pattern: /arte[,]?\s*cultura\s*e\s*lazer/i, category: 'cultura' },
  { pattern: /teatros?\s*e\s*espet[aá]culos|espet[aá]culo/i, category: 'cultura' },
  { pattern: /stand\s*up|standup|comedy/i, category: 'cultura' },
  { pattern: /passeios?\s*e\s*tours?|turismo/i, category: 'esporte' },
  { pattern: /esportes?/i, category: 'esporte' },
];

export function mapSymplaCategoryToApp(
  symplaCategory: string | null | undefined
): AppEventCategory | null {
  const raw = (symplaCategory ?? '').trim();
  if (!raw) return null;
  const normalized = normalizeSymplaMatchText(raw);
  for (const { pattern, category } of SYMPLA_CATEGORY_TO_APP) {
    if (pattern.test(raw) || pattern.test(normalized)) return category;
  }
  return null;
}