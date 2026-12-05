/** Categorias pedidas ao Gemini → categorias do app (`AppEvent.category`). */
const FLYER_IA_LABELS = new Set([
  'shows',
  'cultura',
  'teatro',
  'gastronomia',
  'infantil',
  'esportes',
]);

export function normalizeFlyerIaGeminiCategory(raw: string | undefined): string {
  const key = (raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!key) return 'shows';
  if (key === 'cultura' || key === 'cultural') return 'cultural';
  if (key === 'gastronomia' || key === 'gastronomico') return 'gastronomico';
  if (key === 'infantil') return 'cultural';
  if (key === 'esportes' || key === 'esporte' || key === 'futebol') return 'futebol';
  if (key === 'teatro') return 'teatro';
  if (key === 'festas' || key === 'festa') return 'festas';
  if (FLYER_IA_LABELS.has(key)) return key === 'shows' ? 'shows' : key;
  return 'shows';
}