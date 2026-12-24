/**
 * Espelho de motor-sympla/src/eventAppCategory.ts (normalize only) — server CJS não importa pacote ESM.
 */
import type { EventCategory } from '../types';

const PUBLIC_CATEGORIES: readonly EventCategory[] = [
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
  'espontaneo',
] as const;

const LEGACY_CATEGORY_MAP: Record<string, EventCategory> = {
  shows: 'shows',
  festas: 'shows',
  festas_shows: 'shows',
  dj: 'shows',
  universitario: 'shows',
  gratuito: 'shows',
  espontaneo: 'espontaneo',
  bailes: 'bailes',
  baile: 'bailes',
  cultura_rua: 'cultura_rua',
  cultura_de_rua: 'cultura_rua',
  barzinho: 'barzinho',
  bares: 'barzinho',
  gastronomico: 'gastronomia',
  gastronomia: 'gastronomia',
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

export function normalizeAppEventCategory(raw: string | null | undefined): EventCategory {
  const key = (raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!key) return 'shows';
  if (PUBLIC_CATEGORIES.includes(key as EventCategory)) {
    return key as EventCategory;
  }
  return LEGACY_CATEGORY_MAP[key] ?? 'shows';
}