const NEXT_DATA_RE = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;
const JSON_LD_RE =
  /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

export function extractNextDataJson(html: string): unknown | null {
  const match = html.match(NEXT_DATA_RE);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as unknown;
  } catch {
    return null;
  }
}

export function extractJsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(JSON_LD_RE.source, JSON_LD_RE.flags);
  while ((match = re.exec(html)) !== null) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      blocks.push(JSON.parse(raw) as unknown);
    } catch {
      /* ignore malformed LD+JSON */
    }
  }
  return blocks;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function hasEventScheduleFields(obj: Record<string, unknown>): boolean {
  const slug = readString(obj.slug) ?? readString(obj.eventSlug);
  const id = readString(obj.id);
  const title = readString(obj.name) ?? readString(obj.title);
  const start =
    readString(obj.startTime) ??
    readString(obj.startDate) ??
    readString(obj.startsAt) ??
    readString(obj.start);
  if (!title || !start) return false;
  return Boolean(slug || id);
}

export function collectShotgunEventLikeObjects(root: unknown, max = 500): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const seen = new WeakSet<object>();

  function walk(node: unknown): void {
    if (out.length >= max) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!isRecord(node)) return;
    if (seen.has(node)) return;
    seen.add(node);

    if (hasEventScheduleFields(node)) {
      out.push(node);
    }
    for (const value of Object.values(node)) {
      walk(value);
      if (out.length >= max) break;
    }
  }

  walk(root);
  return out;
}

function ldGraphNodes(block: unknown): unknown[] {
  if (!isRecord(block)) return [block];
  const graph = block['@graph'];
  if (Array.isArray(graph)) return graph;
  return [block];
}

function isSchemaType(node: unknown, typeName: string): boolean {
  if (!isRecord(node)) return false;
  const atType = node['@type'];
  if (typeof atType === 'string') return atType.toLowerCase() === typeName.toLowerCase();
  if (Array.isArray(atType)) {
    return atType.some((t) => typeof t === 'string' && t.toLowerCase() === typeName.toLowerCase());
  }
  return false;
}

export function collectJsonLdEvents(blocks: unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const block of blocks) {
    for (const node of ldGraphNodes(block)) {
      if (isSchemaType(node, 'Event') && isRecord(node)) {
        out.push(node);
      }
    }
  }
  return out;
}

export function readArtistNamesFromUnknown(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) {
    if (isRecord(value)) {
      const name = readString(value.name);
      return name ? [name] : [];
    }
    return [];
  }
  const names: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim()) {
      names.push(entry.trim());
      continue;
    }
    if (isRecord(entry)) {
      const name = readString(entry.name);
      if (name) names.push(name);
    }
  }
  return names;
}

export function unwrapListingPayload(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];

  const direct =
    payload.events ??
    payload.data ??
    payload.items ??
    payload.results ??
    payload.upcomingEvents;
  if (Array.isArray(direct)) return direct;

  if (isRecord(payload.data) && Array.isArray(payload.data.events)) {
    return payload.data.events;
  }
  return [];
}