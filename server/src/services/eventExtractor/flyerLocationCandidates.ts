import type { FlyerLocationCandidate, FlyerGeoConfidence } from '../geo/eventGeoTypes';

function mapGeoConfidence(raw: unknown): FlyerGeoConfidence {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (s === 'ALTA' || s === 'HIGH') return 'high';
  if (s === 'BAIXA' || s === 'LOW') return 'low';
  return 'medium';
}

function confidenceRank(c: FlyerGeoConfidence): number {
  if (c === 'high') return 0;
  if (c === 'medium') return 1;
  return 2;
}

function readCandidateRow(row: Record<string, unknown>): FlyerLocationCandidate | null {
  const queryNormalizada = String(
    row.queryNormalizada ??
      row.consulta_normalizada ??
      row.normalizedQuery ??
      ''
  ).trim();
  if (queryNormalizada.length < 4) return null;

  const venue = String(row.venue ?? row.local_nome ?? '').trim() || undefined;
  const neighborhood = String(row.neighborhood ?? row.bairro ?? '').trim() || undefined;
  const reference = String(row.reference ?? row.referencia ?? '').trim() || undefined;
  const city = String(row.city ?? row.cidade ?? row.cidade_inferida ?? '').trim() || undefined;

  return {
    venue,
    neighborhood,
    reference,
    city,
    queryNormalizada,
    geoConfidence: mapGeoConfidence(row.geoConfidence ?? row.confianca_geo),
  };
}

export function parseFlyerLocationCandidatesFromGemini(
  data: Record<string, unknown>
): FlyerLocationCandidate[] {
  const raw =
    data.locationCandidates ??
    data.candidatos_local ??
    data.candidatosLocal;
  if (!Array.isArray(raw)) return [];

  const parsed = raw
    .map((item) => readCandidateRow(item as Record<string, unknown>))
    .filter((item): item is FlyerLocationCandidate => item != null);

  return [...parsed].sort(
    (a, b) => confidenceRank(a.geoConfidence) - confidenceRank(b.geoConfidence)
  );
}

export function buildFlyerAddressRaw(input: {
  venueName?: string;
  neighborhood?: string;
  suggestedAddress?: string;
  city?: string;
  state?: string;
}): string {
  return [
    input.venueName?.trim(),
    input.neighborhood?.trim(),
    input.suggestedAddress?.trim(),
    input.city?.trim(),
    input.state?.trim(),
  ]
    .filter((part) => part && part.length > 0)
    .join(' · ');
}