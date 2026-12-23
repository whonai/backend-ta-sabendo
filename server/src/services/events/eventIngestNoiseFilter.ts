/**
 * Títulos de add-ons de bilheteria (estacionamento, transfer, etc.) — não são eventos culturais.
 * Só avalia o título; descrição não entra no filtro.
 */
const NOISE_TITLE_PATTERNS: readonly { re: RegExp; reason: string }[] = [
  {
    re: /^(estacionamento|vagas?\s+de\s+estacionamento|valet)(\b|\s*[-–—|:/])/,
    reason: 'parking_title',
  },
  {
    re: /\s[-–—|]\s*(estacionamento|valet)(\s*$|\s*[-–—|])/,
    reason: 'parking_addon_suffix',
  },
  {
    re: /^(transfer|translado|transporte\s+oficial|bate[\s-]?volta)(\b|\s)/,
    reason: 'transfer_title',
  },
  {
    re: /^(guarda[\s-]?volumes|locker)(\b|\s)/,
    reason: 'locker_title',
  },
  {
    re: /^aluguel\s+de\s+cadeiras?(\b|\s)/,
    reason: 'chair_rental_title',
  },
  {
    re: /^kit\s+avulso(\b|\s)/,
    reason: 'standalone_kit_title',
  },
];

const HUMAN_CURATED_INGEST_SOURCES = new Set([
  'manual',
  'curator_map',
  'user',
  'admin',
  'admin_text_gemini',
  'organizer',
]);

function normalizeTitleForNoiseCheck(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function eventIngestTitleNoiseReason(title: string): string | null {
  const normalized = normalizeTitleForNoiseCheck(String(title || ''));
  if (!normalized) return null;
  for (const { re, reason } of NOISE_TITLE_PATTERNS) {
    if (re.test(normalized)) return reason;
  }
  return null;
}

export function shouldBypassEventIngestNoiseFilter(
  source: string,
  options: {
    authoritative?: boolean;
    manualOverride?: boolean;
    manuallyEdited?: boolean;
  }
): boolean {
  if (options.authoritative === true || options.manualOverride === true || options.manuallyEdited === true) {
    return true;
  }
  const key = String(source || '').trim().toLowerCase();
  return HUMAN_CURATED_INGEST_SOURCES.has(key);
}