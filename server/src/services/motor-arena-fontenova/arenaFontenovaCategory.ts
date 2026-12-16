import { APP_EVENT_CATEGORY_LABELS, type AppEventCategory } from '@ta-rolando/motor-sympla';
import { classifySescEventCategory } from '../motor-sesc/sescCategory';

function labelFor(slug: AppEventCategory): string {
  return APP_EVENT_CATEGORY_LABELS[slug];
}

export function classifyArenaFontenovaCategory(
  tipoEventoSlug: string | undefined,
  title: string,
  description: string
): string {
  const slug = (tipoEventoSlug || '').trim().toLowerCase();
  if (slug === 'jogos') return labelFor('esporte');
  if (slug === 'shows') return labelFor('shows');

  return classifySescEventCategory(slug ? [slug] : [], `${title} ${description}`);
}