import { APP_EVENT_CATEGORY_LABELS, type AppEventCategory } from '@ta-rolando/motor-sympla';

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const CULTURA_HINTS = [
  'teatro',
  'danca',
  'dança',
  'circo',
  'exposic',
  'exposição',
  'cinema',
  'mostra',
  'espetac',
  'performance',
  'cultura',
  'arte',
];

const SHOWS_HINTS = ['show', 'musica', 'música', 'concerto', 'festival', 'dj', 'banda', 'mpb', 'rock', 'samba'];

const KIDS_HINTS = [
  'infantil',
  'crianca',
  'criança',
  'kids',
  'contacao',
  'contação',
  'familia',
  'família',
];

const PALESTRAS_HINTS = [
  'curso',
  'palestra',
  'oficina',
  'seminario',
  'seminário',
  'workshop',
  'encontro',
  'debate',
  'imersao',
  'imersão',
  'educacao',
  'educação',
];

const ESPORTE_HINTS = ['esporte', 'futebol', 'volei', 'vôlei', 'natacao', 'natação', 'torneio', 'corrida', 'karate', 'karatê'];

function labelFor(slug: AppEventCategory): string {
  return APP_EVENT_CATEGORY_LABELS[slug];
}

/** Mapeia tags Sesc para rótulos oficiais do app. */
export function classifySescEventCategory(hints: string[], title: string): string {
  const blob = fold([...hints, title].join(' '));

  if (ESPORTE_HINTS.some((h) => blob.includes(fold(h)))) {
    return labelFor('esporte');
  }
  if (KIDS_HINTS.some((h) => blob.includes(fold(h)))) {
    return labelFor('infantil');
  }
  if (PALESTRAS_HINTS.some((h) => blob.includes(fold(h)))) {
    return labelFor('palestras');
  }
  if (SHOWS_HINTS.some((h) => blob.includes(fold(h)))) {
    return labelFor('shows');
  }
  if (CULTURA_HINTS.some((h) => blob.includes(fold(h)))) {
    return labelFor('cultura');
  }

  return labelFor('cultura');
}