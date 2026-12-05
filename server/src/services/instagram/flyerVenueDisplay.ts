/** Venue placeholder de fonte IG sem tag — não é nome de espaço físico. */
export function isFlyerPlaceholderVenueName(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (!n) return true;
  if (n.includes('@')) return true;
  if (n.includes('local no flyer')) return true;
  if (n.includes('divulgador')) return true;
  if (n.startsWith('agenda ')) return true;
  return false;
}

export function resolveEventVenueNameFromExtraction(
  extractedVenue: string | null | undefined,
  venueDocName: string | null | undefined
): string {
  const fromFlyer = (extractedVenue || '').trim();
  if (fromFlyer && !isFlyerPlaceholderVenueName(fromFlyer)) return fromFlyer;

  const docName = (venueDocName || '').trim();
  if (docName && !isFlyerPlaceholderVenueName(docName)) return docName;

  if (fromFlyer) {
    const stripped = fromFlyer.replace(/@[\w.]+/g, '').replace(/\s+/g, ' ').trim();
    if (stripped.length >= 3) return stripped;
  }
  return 'Local no flyer (revisar)';
}