import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

export type SymplaAppCategory =
  | 'festas_shows'
  | 'cultura_leitura'
  | 'teatro_standup'
  | 'gastronomia'
  | 'infantil'
  | 'lazer_esporte';

const SYMPLA_CATEGORY_TO_APP: { pattern: RegExp; category: SymplaAppCategory }[] = [
  { pattern: /festas?\s*e\s*shows/i, category: 'festas_shows' },
  { pattern: /arte[,]?\s*cultura\s*e\s*lazer/i, category: 'cultura_leitura' },
  { pattern: /teatros?\s*e\s*espet[aá]culos|espet[aá]culo/i, category: 'teatro_standup' },
  { pattern: /stand\s*up|standup|comedy/i, category: 'teatro_standup' },
  { pattern: /gastronomia/i, category: 'gastronomia' },
  { pattern: /infantil/i, category: 'infantil' },
  { pattern: /passeios?\s*e\s*tours?|turismo/i, category: 'lazer_esporte' },
  { pattern: /esportes?/i, category: 'lazer_esporte' },
];

export function mapSymplaCategoryToApp(symplaCategory: string | null | undefined): SymplaAppCategory | null {
  const raw = (symplaCategory ?? '').trim();
  if (!raw) return null;
  const normalized = normalizeSymplaMatchText(raw);
  for (const { pattern, category } of SYMPLA_CATEGORY_TO_APP) {
    if (pattern.test(raw) || pattern.test(normalized)) return category;
  }
  return null;
}