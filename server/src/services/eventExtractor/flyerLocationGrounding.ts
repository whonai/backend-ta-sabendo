import { geminiGenerateContent, extractGeminiResponseText } from '../vision/geminiGenerateContent';
import { parseFlyerGeminiJsonPayload } from './flyerGeminiJsonParse';

export type FlyerGroundedLocation = {
  city: string;
  state: string;
  neighborhood?: string;
};

function hasUsefulAddressHint(venueName: string, suggestedAddress: string, neighborhood: string): boolean {
  if (neighborhood.trim().length >= 2) return true;
  if (suggestedAddress.trim().length >= 6) return true;
  if (venueName.trim().length >= 4 && !/^local a confirmar$/i.test(venueName.trim())) return true;
  return false;
}

const GROUNDING_PROMPT = `Você ajuda a geolocalizar eventos culturais no Brasil.
Com base no nome do local e no endereço/rua fornecidos, identifique o município (cidade), a UF (2 letras) e o bairro quando possível.
Priorize Feira de Santana e região metropolitana da Bahia quando o endereço for compatível.
Use a ferramenta de busca Google quando precisar confirmar onde fica um logradouro ou estabelecimento.
Responda APENAS JSON válido: {"cidade":"","estado":"BA","bairro":null}
Campos ausentes ou incertos: null (não invente).`;

/**
 * Preenche cidade/UF/bairro quando o print não traz município explícito (Google Search grounding).
 */
export async function inferFlyerMunicipalityWithGrounding(input: {
  venueName: string;
  suggestedAddress: string;
  neighborhood: string;
  stateHint?: string;
  cityHint?: string;
}): Promise<FlyerGroundedLocation | null> {
  const venueName = input.venueName.trim();
  const suggestedAddress = input.suggestedAddress.trim();
  const neighborhood = input.neighborhood.trim();
  const cityHint = input.cityHint?.trim() || '';
  const stateHint = (input.stateHint || 'BA').trim().toUpperCase().slice(0, 2);

  if (cityHint.length >= 2) {
    return null;
  }
  if (!hasUsefulAddressHint(venueName, suggestedAddress, neighborhood)) {
    return null;
  }

  const lines = [
    GROUNDING_PROMPT,
    '',
    `local_nome: ${venueName || '(não informado)'}`,
    `logradouro: ${suggestedAddress || '(não informado)'}`,
    `bairro_no_print: ${neighborhood || '(não informado)'}`,
    `uf_pista: ${stateHint}`,
  ];

  const payload = await geminiGenerateContent([{ text: lines.join('\n') }], {
    throttleMode: 'interactive',
    tools: [{ google_search: {} }],
    generationConfig: {
      temperature: 0.08,
      maxOutputTokens: 512,
      responseMimeType: 'application/json',
    },
  });

  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    return null;
  }

  let data: Record<string, unknown>;
  try {
    data = parseFlyerGeminiJsonPayload(raw) as Record<string, unknown>;
  } catch {
    return null;
  }

  const city = String(data.cidade ?? data.city ?? data.municipio ?? '').trim();
  const state = String(data.estado ?? data.state ?? data.uf ?? stateHint).trim().toUpperCase().slice(0, 2);
  const groundedNeighborhood = String(data.bairro ?? data.neighborhood ?? '').trim();

  if (city.length < 2 || state.length !== 2) {
    return null;
  }

  return {
    city,
    state,
    ...(groundedNeighborhood.length >= 2 ? { neighborhood: groundedNeighborhood } : {}),
  };
}