export const EVENT_VIBE_TAG_FUTEBOL = 'futebol';
export const EVENT_VIBE_TAG_ESPORTE = 'esporte';

export type ClassifyEventVibeTagsInput = {
  title?: string;
  category?: string;
  leagueName?: string;
};

/** Tags de vibe para eventos esportivos ingestados (ex.: API-Football). */
export function classifyEventVibeTags(input: ClassifyEventVibeTagsInput = {}): string[] {
  const text = [input.title, input.category, input.leagueName]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const tags = new Set<string>([EVENT_VIBE_TAG_FUTEBOL, EVENT_VIBE_TAG_ESPORTE]);

  if (/\b(baiano|campeonato baiano)\b/.test(text)) {
    tags.add('campeonato-baiano');
  }
  if (/\b(copa do brasil|copinha)\b/.test(text)) {
    tags.add('copa');
  }
  if (/\b(serie [abcd]|brasileirao)\b/.test(text)) {
    tags.add('campeonato-nacional');
  }

  return [...tags];
}