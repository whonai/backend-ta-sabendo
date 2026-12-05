/** Remove emojis e pictogramas — título escaneável no app. */
export function stripEmojis(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}+/gu, '')
    .replace(/\uFE0F|\u200D/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeEventTitle(raw: string): string {
  let title = stripEmojis(raw);
  title = title.replace(/#[\w\u00C0-\u024F]+/g, '');
  title = title.replace(/\s+/g, ' ').trim();
  title = title.replace(/^[\s·•\-–—|/]+/, '').replace(/[\s·•\-–—|/]+$/, '');
  if (title.length > 120) title = `${title.slice(0, 117).trim()}…`;
  return title.length >= 2 ? title : 'Evento (revisar)';
}