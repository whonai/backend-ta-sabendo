export type SymplaAppCategory =
  | 'shows_festas'
  | 'cultura_teatro'
  | 'gastronomia'
  | 'esportes'
  | 'infantil'
  | 'negocios'
  | 'outros';

const RULES: { pattern: RegExp; category: SymplaAppCategory }[] = [
  { pattern: /festas?\s*e\s*shows|shows?|m[uú]sica|balada|r[eé]veillon/i, category: 'shows_festas' },
  { pattern: /teatro|espet[aá]culo|arte|cultura|exposi/i, category: 'cultura_teatro' },
  { pattern: /gastronomia|culin[aá]ria|food|drinks?/i, category: 'gastronomia' },
  { pattern: /esporte|corrida|futebol|fitness/i, category: 'esportes' },
  { pattern: /infantil|kids|fam[ií]lia/i, category: 'infantil' },
  { pattern: /neg[oó]cio|corporativ|workshop|curso|congresso/i, category: 'negocios' },
];

export function mapSymplaCategoryToApp(symplaCategory: string | null | undefined): SymplaAppCategory {
  const raw = (symplaCategory ?? '').trim();
  if (!raw) return 'outros';
  for (const { pattern, category } of RULES) {
    if (pattern.test(raw)) return category;
  }
  return 'outros';
}