export function nominatimStructuredCacheKey(params: {
  street?: string;
  suburb?: string;
  city: string;
  state: string;
  country?: string;
}): string {
  const norm = (s: string | undefined) =>
    (s ?? '')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  return [
    norm(params.street),
    norm(params.suburb),
    norm(params.city),
    norm(params.state),
    norm(params.country) || 'brasil',
  ].join('|');
}