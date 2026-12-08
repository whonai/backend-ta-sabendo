const PT_MONTHS: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  fev: 2,
  fevereiro: 2,
  mar: 3,
  marco: 3,
  março: 3,
  abr: 4,
  abril: 4,
  mai: 5,
  maio: 5,
  jun: 6,
  junho: 6,
  jul: 7,
  julho: 7,
  ago: 8,
  agosto: 8,
  set: 9,
  setembro: 9,
  out: 10,
  outubro: 10,
  nov: 11,
  novembro: 11,
  dez: 12,
  dezembro: 12,
};

function foldMonth(token: string): string {
  return token
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function parseBrazilianSlashDate(raw: string): Date | null {
  const match = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return null;
  const dd = Number.parseInt(match[1]!, 10);
  const mm = Number.parseInt(match[2]!, 10);
  const yyyy = Number.parseInt(match[3]!, 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return buildBrazilDate(yyyy, mm, dd, null);
}

export function parseDayMonthText(raw: string, referenceYear?: number): Date | null {
  const year = referenceYear ?? new Date().getFullYear();
  const match = raw.match(/(\d{1,2})\s+([A-Za-zÀ-ú]+)/);
  if (!match) return null;
  const day = Number.parseInt(match[1]!, 10);
  const month = PT_MONTHS[foldMonth(match[2]!)];
  if (!month) return null;
  return buildBrazilDate(year, month, day, null);
}

export function parseHmFromText(raw: string): { hour: number; minute: number } | null {
  const match = raw.match(/(\d{1,2})[:h](\d{2})/);
  if (!match) return null;
  return { hour: Number.parseInt(match[1]!, 10), minute: Number.parseInt(match[2]!, 10) };
}

export function buildBrazilDate(
  year: number,
  month: number,
  day: number,
  hm: { hour: number; minute: number } | null
): Date {
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = hm?.hour ?? 12;
  const m = hm?.minute ?? 0;
  const iso = `${year}-${pad(month)}-${pad(day)}T${pad(h)}:${pad(m)}:00-03:00`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? new Date(NaN) : dt;
}

/** ISO local SP (`2024-10-08T22:00`) → Date BRT. */
export function parseSescSpSessionIso(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withOffset = trimmed.includes('T') ? `${trimmed}:00-03:00` : trimmed;
  const dt = new Date(withOffset);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}