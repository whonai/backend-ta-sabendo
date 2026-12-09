/** Locais frequentes em Feira de Santana — evita bairro “Centro” inventado na ingestão. */

type KnownVenueRule = {
  pattern: RegExp;
  venueName: string;
  neighborhood: string;
};

const FEIRA_KNOWN_VENUES: KnownVenueRule[] = [
  {
    pattern: /galdino\s+leite|vila\s+can[aá]ria/i,
    venueName: 'Estádio Municipal Galdino Leite Filho',
    neighborhood: 'Subaé',
  },
  {
    pattern: /joia\s+da\s+princesa|alberto\s+oliveira\s+da\s+silva/i,
    venueName: 'Estádio Municipal Joia da Princesa',
    neighborhood: 'Centro',
  },
  {
    pattern: /arena\s+cajueiro/i,
    venueName: 'Arena Cajueiro',
    neighborhood: 'Ponto Central',
  },
  {
    pattern: /coreto.*matriz|pra[cç]a\s+da\s+matriz/i,
    venueName: 'Coreto da Praça da Matriz',
    neighborhood: 'Centro',
  },
];

function isFeiraSlug(citySlug: string | undefined): boolean {
  const slug = (citySlug || '').trim().toLowerCase();
  if (!slug || slug === 'feira-de-santana-ba') return true;
  return slug.includes('feira-de-santana');
}

export function applyFeiraKnownVenueHints(input: {
  venueName: string;
  neighborhood?: string;
  citySlug?: string;
  municipalityName?: string | null;
}): { venueName: string; neighborhood: string } {
  const venueName = (input.venueName || '').trim();
  let neighborhood = (input.neighborhood || '').trim();

  const cityHint = [input.citySlug, input.municipalityName].filter(Boolean).join(' ');
  if (!isFeiraSlug(cityHint) && !isFeiraSlug(venueName)) {
    return { venueName, neighborhood };
  }

  const haystack = `${venueName} ${neighborhood}`;
  for (const rule of FEIRA_KNOWN_VENUES) {
    if (!rule.pattern.test(haystack)) continue;
    return {
      venueName: rule.venueName,
      neighborhood: rule.neighborhood,
    };
  }

  return { venueName, neighborhood };
}

export function normalizeIngestNeighborhood(
  neighborhood: string | null | undefined
): string {
  return (neighborhood || '').trim();
}