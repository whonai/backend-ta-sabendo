import { filterPlausibleEventArtistNames } from './eventArtistNameQuality';

const URL_DOMAIN_MARKERS_RE =
  /https?:|www\.|\.com\b|\.br\b|instagram|site:/i;
import { formatEventTitle } from './sanitizePublicEventText';

const SPACED_PLUS_SPLIT_RE = /\s+\+\s+/;
const AMPERSAND_SPLIT_RE = /\s*&\s*/;
const CONJUNCTION_E_SPLIT_RE = /\s+e\s+/i;
const LIST_PUNCT_SPLIT_RE = /[,;|/•]+/;
const FEAT_SPLIT_RE = /\s+(?:feat\.?|featuring)\s+/i;
const PART_SPLIT_RE = /\s+part\.?\s+/i;

const LINE_UP_PREFIX_RE =
  /^(?:line-?\s*up|atra[cç][õo]es?|artistas?|bandas?|shows\s*:|shows?\s+com|com|composi[cç][aã]o)\s*[:–\-]\s*/iu;

function normalizeArtistToken(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return formatEventTitle(trimmed);
}

function stripLineUpLabel(raw: string): string {
  return raw.replace(LINE_UP_PREFIX_RE, '').trim();
}

function splitArtistBlob(blob: string): string[] {
  const trimmed = stripLineUpLabel(blob.replace(/\s+/g, ' ').trim());
  if (trimmed.length < 2) return [];
  if (URL_DOMAIN_MARKERS_RE.test(trimmed)) return [];

  const queue: string[] = [trimmed];
  const splitters: RegExp[] = [
    SPACED_PLUS_SPLIT_RE,
    AMPERSAND_SPLIT_RE,
    FEAT_SPLIT_RE,
    PART_SPLIT_RE,
    CONJUNCTION_E_SPLIT_RE,
    LIST_PUNCT_SPLIT_RE,
  ];

  for (const re of splitters) {
    const next: string[] = [];
    for (const part of queue) {
      if (re.test(part)) {
        for (const piece of part.split(re)) {
          const name = stripLineUpLabel(piece.replace(/\s+/g, ' ').trim());
          if (name.length >= 2) next.push(name);
        }
      } else {
        next.push(part);
      }
    }
    queue.splice(0, queue.length, ...next);
  }

  return queue;
}

function flattenRawArtists(rawArtists: unknown): string[] {
  const out: string[] = [];
  if (rawArtists == null) return out;

  if (Array.isArray(rawArtists)) {
    for (const entry of rawArtists) {
      if (entry == null) continue;
      const text = String(entry).trim();
      if (text) out.push(text);
    }
    return out;
  }

  if (typeof rawArtists === 'string' && rawArtists.trim()) {
    out.push(rawArtists.trim());
  }
  return out;
}

function dedupeArtistNames(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const key = name.toLocaleLowerCase('pt-BR');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** Valida e normaliza `artists` antes de persistir — apenas nomes de atração, sem observações. */
export function sanitizeArtistsList(rawArtists: unknown): string[] {
  const tokens = flattenRawArtists(rawArtists).flatMap(splitArtistBlob);
  const normalized: string[] = [];
  for (const token of tokens) {
    try {
      const name = normalizeArtistToken(token);
      if (name.length < 2) continue;
      if (filterPlausibleEventArtistNames([name]).length === 0) continue;
      normalized.push(name);
    } catch {
      /* descarta token inválido sem quebrar o lote */
    }
  }
  return dedupeArtistNames(normalized);
}