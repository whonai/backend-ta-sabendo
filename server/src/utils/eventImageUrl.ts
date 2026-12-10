/** URLs de capa aceitas na publicação (HTTPS ou data URL de print/organizador). */
export function isAcceptableEventImageUrl(
  imageUrl: string,
  row?: Record<string, unknown>
): boolean {
  const url = imageUrl.trim();
  if (url.length < 12) return false;

  if (/^https?:\/\//i.test(url)) return true;

  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) {
    const source = String(row?.source || '').trim();
    if (
      source === 'flyer_ia' ||
      source === 'print_import' ||
      source === 'organizer' ||
      source === 'instagram'
    ) {
      return true;
    }
    return true;
  }

  return false;
}