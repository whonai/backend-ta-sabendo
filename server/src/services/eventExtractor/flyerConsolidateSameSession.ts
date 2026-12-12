import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';
import { buildFlyerTitleFromEventAndAttraction } from './flyerResolveDisplayTitle';

function sessionGroupKey(row: GeminiFlyerExtractedFields): string {
  const venue = row.venueName.trim().toLowerCase();
  const city = row.city.trim().toLowerCase();
  const date = row.date.trim();
  const time = row.startTime.trim();
  const dateKey =
    date.length > 0
      ? date
      : `_sem_data_${row.title.trim().toLowerCase().slice(0, 48)}_${row.artists.join('+').slice(0, 48)}`;
  return `${dateKey}|${time}|${venue}|${city}`;
}

function stripPalcoSuffix(artist: string): string {
  return artist.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

function uniqueArtists(rows: GeminiFlyerExtractedFields[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const name of row.artists) {
      const trimmed = name.trim();
      if (trimmed.length < 2) continue;
      const key = trimmed.toLocaleLowerCase('pt-BR');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function pickBaseRow(group: GeminiFlyerExtractedFields[]): GeminiFlyerExtractedFields {
  const withTitle = group.find((row) => !row.titleInferred);
  return withTitle ?? group[0]!;
}

function mergeDescriptions(rows: GeminiFlyerExtractedFields[], artists: string[]): string | undefined {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const text = (row.description || '').trim();
    if (text.length < 2) continue;
    const key = text.toLocaleLowerCase('pt-BR');
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(text);
  }
  if (parts.length > 0) {
    return parts.join('\n\n');
  }
  if (artists.length > 1) {
    const lineup = artists.map(stripPalcoSuffix).filter((n) => n.length >= 2);
    if (lineup.length > 1) {
      return `Line-up: ${lineup.join(', ')}.`;
    }
  }
  return undefined;
}

function mergeTitles(rows: GeminiFlyerExtractedFields[], artists: string[]): string {
  const base = pickBaseRow(rows);
  const titles = [...new Set(rows.map((r) => r.title.trim()).filter((t) => t.length >= 2))];
  if (titles.length === 1) {
    const lone = titles[0]!;
    if (artists.length <= 1) {
      return lone;
    }
    const primaryNames = artists.map(stripPalcoSuffix).filter((n) => n.length >= 2);
    const rebuilt = buildFlyerTitleFromEventAndAttraction(lone, primaryNames[0] ?? '', primaryNames);
    if (rebuilt.length >= 2) {
      return rebuilt;
    }
    return lone;
  }

  const longest = titles.reduce((a, b) => (a.length >= b.length ? a : b));
  const primaryNames = artists.map(stripPalcoSuffix).filter((n) => n.length >= 2);
  const rebuilt = buildFlyerTitleFromEventAndAttraction(longest, primaryNames[0] ?? '', primaryNames);
  if (rebuilt.length >= 2) {
    return rebuilt;
  }
  return longest;
}

/**
 * Unifica linhas duplicadas (mesma data, horário e local) que a IA ainda tiver separado.
 */
export function consolidateSameSessionFlyerEvents(
  rows: GeminiFlyerExtractedFields[]
): GeminiFlyerExtractedFields[] {
  if (rows.length <= 1) {
    return rows;
  }

  const groups = new Map<string, GeminiFlyerExtractedFields[]>();
  for (const row of rows) {
    const key = sessionGroupKey(row);
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  const merged: GeminiFlyerExtractedFields[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      merged.push(group[0]!);
      continue;
    }

    const artists = uniqueArtists(group);
    const base = pickBaseRow(group);
    const description = mergeDescriptions(group, artists);
    const title = mergeTitles(group, artists);

    merged.push({
      ...base,
      title,
      artists,
      ...(description ? { description } : {}),
      titleInferred: group.every((r) => r.titleInferred) ? base.titleInferred : false,
    });
  }

  return merged;
}