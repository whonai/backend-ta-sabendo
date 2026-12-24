/** Locais frequentes em Salvador — melhora geocodificação (Barra, Ondina, etc.). */

type KnownVenueRule = {
  pattern: RegExp;
  venueName: string;
  neighborhood: string;
};

const SALVADOR_KNOWN_VENUES: KnownVenueRule[] = [
  {
    pattern: /arena\s+fonte\s+nova|itaipava\s+arena\s+fonte/i,
    venueName: 'Arena Fonte Nova',
    neighborhood: 'Nazaré',
  },
  {
    pattern: /convention\s+cent(er|re)|centro\s+de\s+conven[cç][oõ]es/i,
    venueName: 'Centro de Convenções de Salvador',
    neighborhood: 'Ondina',
  },
  {
    pattern: /teatro\s+castro\s+alves|tca\b/i,
    venueName: 'Teatro Castro Alves',
    neighborhood: 'Campo Grande',
  },
  {
    pattern: /pelourinho|pra[cç]a\s+da\s+se|largo\s+do\s+pelourinho/i,
    venueName: 'Pelourinho',
    neighborhood: 'Pelourinho',
  },
  {
    pattern: /farol\s+da\s+barra/i,
    venueName: 'Farol da Barra',
    neighborhood: 'Barra',
  },
  {
    pattern: /mercado\s+modelo/i,
    venueName: 'Mercado Modelo',
    neighborhood: 'Comércio',
  },
  {
    pattern: /ufba|universidade\s+federal\s+da\s+bahia/i,
    venueName: 'Universidade Federal da Bahia (UFBA)',
    neighborhood: 'Ondina',
  },
  {
    pattern: /bahia\s+caf[eé]|parque\s+bahia/i,
    venueName: 'Bahia Café Tomada',
    neighborhood: 'Rio Vermelho',
  },
];

function isSalvadorSlug(citySlug: string | undefined, municipalityName?: string | null): boolean {
  const slug = (citySlug || '').trim().toLowerCase();
  if (slug.includes('salvador')) return true;
  const name = (municipalityName || '').trim().toLowerCase();
  return name.includes('salvador');
}

export function applySalvadorKnownVenueHints(input: {
  venueName: string;
  neighborhood?: string;
  citySlug?: string;
  municipalityName?: string | null;
}): { venueName: string; neighborhood: string } {
  const venueName = (input.venueName || '').trim();
  let neighborhood = (input.neighborhood || '').trim();

  if (!isSalvadorSlug(input.citySlug, input.municipalityName)) {
    return { venueName, neighborhood };
  }

  const haystack = `${venueName} ${neighborhood}`;
  for (const rule of SALVADOR_KNOWN_VENUES) {
    if (!rule.pattern.test(haystack)) continue;
    return {
      venueName: rule.venueName,
      neighborhood: rule.neighborhood,
    };
  }

  const neighborhoodOnly: Array<{ pattern: RegExp; neighborhood: string }> = [
    { pattern: /\bbarra\b/i, neighborhood: 'Barra' },
    { pattern: /\bondina\b/i, neighborhood: 'Ondina' },
    { pattern: /\brio\s+vermelho\b/i, neighborhood: 'Rio Vermelho' },
    { pattern: /\bvit[oó]ria\b/i, neighborhood: 'Vitória' },
    { pattern: /\bpituba\b/i, neighborhood: 'Pituba' },
    { pattern: /\bitapu[aã]\b/i, neighborhood: 'Itapuã' },
  ];
  for (const rule of neighborhoodOnly) {
    if (rule.pattern.test(haystack) && !neighborhood) {
      return { venueName, neighborhood: rule.neighborhood };
    }
  }

  return { venueName, neighborhood };
}