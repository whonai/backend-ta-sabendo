import { describe, expect, it } from '@jest/globals';
import {
  TITLE_SIMILARITY_MATCH_MIN,
  normalizeTitleForDedup,
  titleSimilarity,
} from '../src/services/events/eventIngestionMerge';
import {
  createMongoCollectionEventStore,
  upsertEventWithEnrichment,
  type EventIngestionStore,
} from '../src/services/events/eventIngestionService';
import { buildDeletedEventRecord } from '../src/services/events/deletedEvents';
import { eventIngestTitleNoiseReason } from '../src/services/events/eventIngestNoiseFilter';

function memoryStore(
  seed: Record<string, unknown>[] = [],
  deletedEvents: Record<string, unknown>[] = []
): EventIngestionStore & {
  rows: Record<string, unknown>[];
} {
  const rows = seed.map((row) => ({ ...row }));
  const deleted = deletedEvents.map((doc) => ({ ...buildDeletedEventRecord(doc) }));
  return {
    rows,
    async findDeletedRecords(filter) {
      return deleted.filter((row) => matchesFilter(row, filter));
    },
    async findCandidates(filter) {
      return rows.filter((row) => matchesFilter(row, filter));
    },
    async write(id, doc) {
      const index = rows.findIndex((row) => String(row.id) === id);
      if (index >= 0) rows[index] = { ...doc, id };
      else rows.push({ ...doc, id });
    },
  };
}

const INSTAGRAM_DESCRIPTION =
  'Line-up: Liniker e banda. Abertura com DJ local. Set completo da turnê Bye Bye Caju, com convidados e bis. Chegue cedo.';

function instagramPayload(): Record<string, unknown> {
  return {
    id: 'ig-liniker',
    source: 'instagram',
    externalId: 'ABC123',
    title: 'Liniker Bye Bye Caju',
    description: INSTAGRAM_DESCRIPTION,
    date: '2026-12-18',
    startTime: '20:00',
    startDate: new Date('2026-12-18T23:00:00.000Z'),
    citySlug: 'salvador-ba',
    venueName: 'Arena Fonte Nova',
    externalLink: 'https://instagram.com/p/ABC123',
    status: 'pending',
    price: 'Gratuito',
    isFree: true,
    coordinates: { lat: -12.98, lng: -38.5 },
    geoPrecision: 'approximate',
  };
}

function symplaPayload(): Record<string, unknown> {
  return {
    id: 'sympla-99',
    source: 'sympla',
    externalId: '99',
    title: 'Show da Liniker: Bye Bye Caju — Edição Especial',
    description: 'Ingressos à venda.',
    date: '2026-12-18',
    startTime: '21:00',
    startDate: new Date('2026-12-19T00:00:00.000Z'),
    citySlug: 'salvador-ba',
    venueName: 'Arena Fonte Nova',
    externalLink: 'https://www.sympla.com.br/evento/liniker',
    price: 'R$ 120',
    isFree: false,
    status: 'published',
    coordinates: { lat: -12.9789, lng: -38.5044 },
    geoPrecision: 'exact',
  };
}

describe('upsertEventWithEnrichment', () => {
  it('casa título do Instagram com o da bilheteria acima de 75%', () => {
    const left = normalizeTitleForDedup(String(instagramPayload().title));
    const right = normalizeTitleForDedup(String(symplaPayload().title));
    expect(titleSimilarity(left, right)).toBeGreaterThanOrEqual(TITLE_SIMILARITY_MATCH_MIN);
  });

  it('mescla Instagram e Sympla num único evento', async () => {
    const store = memoryStore();

    const first = await upsertEventWithEnrichment(instagramPayload(), { store });
    expect(first.action).toBe('insert');

    const second = await upsertEventWithEnrichment(symplaPayload(), { store });
    expect(second.action).toBe('merge');
    expect(second.matchedBy).toBe('title');
    expect(store.rows).toHaveLength(1);

    const saved = store.rows[0]!;
    expect(saved.id).toBe('ig-liniker');
    expect(saved.description).toBe(INSTAGRAM_DESCRIPTION);
    expect(saved.startTime).toBe('21:00');
    expect(saved.externalLink).toBe('https://www.sympla.com.br/evento/liniker');
    expect(saved.price).toBe('R$ 120');
    expect(saved.sources).toEqual(expect.arrayContaining(['instagram', 'sympla']));
    expect(saved.geoPrecision).toBe('exact');
    expect(second.eventId).toBe('ig-liniker');
    expect(second.sources).toEqual(expect.arrayContaining(['instagram', 'sympla']));
  });

  it('com manuallyEdited, coletor só atualiza lastSeenAt e sources', async () => {
    const store = memoryStore();
    await upsertEventWithEnrichment(
      {
        ...symplaPayload(),
        title: 'Liniker curada',
        description: 'Texto da curadoria.',
        category: 'shows',
        manuallyEdited: true,
      },
      { store, bindToId: true, authoritative: true, manuallyEdited: true }
    );

    const retry = await upsertEventWithEnrichment(
      {
        ...symplaPayload(),
        title: 'Título do robô',
        description: 'Descrição do robô.',
        imageUrl: 'https://cdn.example/new.jpg',
        category: 'festas',
        venueName: 'Outro local',
        address: 'Rua Nova, 1',
        coordinates: { lat: -13, lng: -39 },
        status: 'pending',
        lastSeenAt: '2026-01-01T12:00:00.000Z',
      },
      { store }
    );

    expect(retry.action).toBe('merge_protected');
    const saved = store.rows[0]!;
    expect(saved.title).toBe('Liniker curada');
    expect(saved.description).toBe('Texto da curadoria.');
    expect(saved.category).toBe('shows');
    expect(saved.venueName).toBe('Arena Fonte Nova');
    expect(saved.status).toBe('published');
    expect(saved.lastSeenAt).toBe('2026-01-01T12:00:00.000Z');
    expect(saved.sources).toEqual(expect.arrayContaining(['sympla']));
    expect(saved.manuallyEdited).toBe(true);
  });

  it('não apaga link oficial com URL vazia e respeita edição manual', async () => {
    const store = memoryStore();
    await upsertEventWithEnrichment(symplaPayload(), { store });
    await upsertEventWithEnrichment(
      {
        ...symplaPayload(),
        title: 'Liniker Bye Bye Caju',
        description: 'Texto revisado pelo admin com horário de abertura e setores.',
      },
      { store, bindToId: true, authoritative: true, manualOverride: true }
    );

    const instagramRetry = await upsertEventWithEnrichment(
      {
        ...instagramPayload(),
        id: 'ig-outro',
        externalId: 'OUTRO',
        title: 'Liniker Bye Bye Caju',
        externalLink: '',
        startTime: '18:00',
      },
      { store }
    );

    expect(instagramRetry.action).toBe('merge_protected');
    expect(store.rows).toHaveLength(1);
    const saved = store.rows[0]!;
    expect(saved.title).toBe('Liniker Bye Bye Caju');
    expect(saved.externalLink).toBe('https://www.sympla.com.br/evento/liniker');
    expect(saved.startTime).toBe('21:00');
    expect(saved.manualOverride).toBe(true);
    expect(String(saved.description)).toContain('Texto revisado pelo admin');
  });

  it('não mescla só por local+horário quando o título é claramente outro evento', async () => {
    const store = memoryStore([
      {
        id: 'ig-pelourinho',
        source: 'instagram',
        externalId: 'slot-a',
        title: '29º Movimento Você e a Paz',
        date: '2026-12-19',
        startTime: '17:00',
        citySlug: 'salvador-ba',
        venueName: 'Largo da Tieta',
        status: 'published',
      },
    ]);

    const curated = await upsertEventWithEnrichment(
      {
        id: 'curator-preciosa',
        source: 'curator_map',
        title: 'Festa PRECIOSA - edição Verão',
        date: '2026-12-19',
        startTime: '17:00',
        citySlug: 'salvador-ba',
        venueName: 'Largo da Tieta - Pelourinho',
        status: 'published',
      },
      { store, manualOverride: true, skipFuzzyDedup: true }
    );

    expect(curated.action).toBe('insert');
    expect(store.rows).toHaveLength(2);
    expect(store.rows.map((row) => row.id).sort()).toEqual(['curator-preciosa', 'ig-pelourinho']);
  });
});

describe('evento apagado não é recriado sozinho', () => {
  it('coletor não recria o mesmo externalId na mesma data, mesmo com outro título', async () => {
    const store = memoryStore([], [symplaPayload()]);
    const result = await upsertEventWithEnrichment(
      { ...symplaPayload(), title: 'Liniker ao vivo em Salvador', startTime: '22:00' },
      { store }
    );
    expect(result).toMatchObject({ action: 'skip', skipReason: 'deleted', eventId: '' });
    expect(store.rows).toHaveLength(0);
  });

  it('outra fonte não recria o mesmo título, data, horário e local', async () => {
    const store = memoryStore([], [symplaPayload()]);
    const result = await upsertEventWithEnrichment(
      {
        ...instagramPayload(),
        title: 'SHOW DA LINIKER - BYE BYE CAJU: EDICAO ESPECIAL',
        startTime: '21:00',
        startDate: new Date('2026-12-19T00:00:00.000Z'),
      },
      { store }
    );
    expect(result.action).toBe('skip');
    expect(store.rows).toHaveLength(0);
  });

  it('reconhece a fonte que estava em linkedSources', async () => {
    const store = memoryStore(
      [],
      [{ ...symplaPayload(), linkedSources: [{ source: 'instagram', externalId: 'ABC123' }] }]
    );
    const result = await upsertEventWithEnrichment(instagramPayload(), { store });
    expect(result.action).toBe('skip');
  });

  it('quarentena (filtered_out) também não recria', async () => {
    const store = memoryStore([], [symplaPayload()]);
    const result = await upsertEventWithEnrichment(
      { ...symplaPayload(), status: 'filtered_out' },
      { store }
    );
    expect(result.action).toBe('skip');
  });

  it('sincronização curada não recria, mesmo com a data do seed avançada', async () => {
    const curated = {
      id: 'evt_varandinha_show',
      source: 'curated',
      title: 'Sextou na Varandinha',
      date: '2026-12-18',
      startTime: '20:00',
      venueName: 'Varandinha',
      status: 'published',
    };
    const store = memoryStore([], [curated]);
    const result = await upsertEventWithEnrichment(
      { ...curated, date: '2026-12-25' },
      { store, bindToId: true, authoritative: true }
    );
    expect(result.action).toBe('skip');
    expect(store.rows).toHaveLength(0);
  });

  it('publicação manual recria o evento apagado', async () => {
    const store = memoryStore([], [symplaPayload()]);
    const result = await upsertEventWithEnrichment(symplaPayload(), { store, manualPublish: true });
    expect(result.action).toBe('insert');
    expect(store.rows).toHaveLength(1);
  });

  it('o mesmo externalId em outra data é evento novo', async () => {
    const store = memoryStore([], [symplaPayload()]);
    const result = await upsertEventWithEnrichment(
      {
        ...symplaPayload(),
        date: '2027-01-15',
        startDate: new Date('2027-01-16T00:00:00.000Z'),
      },
      { store }
    );
    expect(result.action).toBe('insert');
    expect(store.rows).toHaveLength(1);
  });

  it('não impede a atualização de um evento que existe', async () => {
    const store = memoryStore([symplaPayload()], [symplaPayload()]);
    const result = await upsertEventWithEnrichment(symplaPayload(), { store });
    expect(result.action).toBe('merge');
  });

  it('o registro guarda só os campos necessários para reconhecer o evento', () => {
    const record = buildDeletedEventRecord(
      {
        ...symplaPayload(),
        organizerContact: '75 99999-0000',
        submittedByUserId: 'usr_1',
        imageUrl: 'https://example.com/a.jpg',
      },
      new Date('2026-12-01T12:00:00.000Z')
    );
    expect(record).toEqual({
      eventId: 'sympla-99',
      sources: [{ source: 'sympla', externalId: '99' }],
      title: 'Show da Liniker: Bye Bye Caju — Edição Especial',
      date: '2026-12-18',
      startTime: '21:00',
      venueName: 'Arena Fonte Nova',
      venueId: '',
      city: 'salvador-ba',
      deletedAt: '2026-12-01T12:00:00.000Z',
    });
  });
});

describe('createMongoCollectionEventStore', () => {
  it('expõe a coleção Mongo no mesmo contrato do serviço', () => {
    const docs: Record<string, unknown>[] = [];
    const store = createMongoCollectionEventStore(
      {
        find() {
          return { limit: () => ({ toArray: async () => docs }) };
        },
        async updateOne(filter, update) {
          const id = String((filter as { id?: string }).id || '');
          const doc = (update as { $set: Record<string, unknown> }).$set;
          docs.push({ ...doc, id });
        },
      },
      { find: () => ({ toArray: async () => [{ eventId: 'apagado' }] }) }
    );
    expect(store.write).toEqual(expect.any(Function));
    expect(store.findCandidates).toEqual(expect.any(Function));
    return expect(store.findDeletedRecords({})).resolves.toEqual([{ eventId: 'apagado' }]);
  });
});

describe('event ingest noise filter', () => {
  it('bloqueia títulos de estacionamento e transfer sem gravar', async () => {
    expect(eventIngestTitleNoiseReason('Estacionamento Shopping Barra Carnaval 2027')).toBeTruthy();
    expect(eventIngestTitleNoiseReason('Transfer Oficial Festival 2026')).toBeTruthy();
    expect(
      eventIngestTitleNoiseReason('Liniker ao vivo — show de encerramento da turnê')
    ).toBeNull();

    const store = memoryStore();
    const skipped = await upsertEventWithEnrichment(
      {
        source: 'bilheteria_digital',
        title: 'Valet Premium — Réveillon',
        date: '2026-12-31',
        citySlug: 'salvador-ba',
        status: 'published',
      },
      { store }
    );
    expect(skipped.action).toBe('skip');
    expect(store.rows).toHaveLength(0);
  });

  it('não bloqueia publicação manual autoritativa', async () => {
    const store = memoryStore();
    const saved = await upsertEventWithEnrichment(
      {
        source: 'manual',
        title: 'Estacionamento conveniado (aviso no local)',
        date: '2026-12-31',
        citySlug: 'salvador-ba',
        status: 'published',
      },
      { store, authoritative: true }
    );
    expect(saved.action).toBe('insert');
    expect(store.rows).toHaveLength(1);
  });
});

function matchesFilter(row: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  if (filter.$or && Array.isArray(filter.$or)) {
    const { $or, ...rest } = filter;
    if (!matchesFlat(row, rest)) return false;
    return ($or as Record<string, unknown>[]).some((clause) => matchesFilter(row, clause));
  }
  return matchesFlat(row, filter);
}

function matchesFlat(row: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    if (key === '$or') continue;
    if (key === 'status' && expected && typeof expected === 'object' && '$nin' in (expected as object)) {
      const blocked = (expected as { $nin: string[] }).$nin;
      if (blocked.includes(String(row.status || ''))) return false;
      continue;
    }
    if (key === 'linkedSources' && expected && typeof expected === 'object' && '$elemMatch' in (expected as object)) {
      const match = (expected as { $elemMatch: { source: string; externalId: string } }).$elemMatch;
      const links = Array.isArray(row.linkedSources) ? row.linkedSources : [];
      const hit = links.some(
        (link) =>
          link &&
          typeof link === 'object' &&
          (link as { source?: string }).source === match.source &&
          (link as { externalId?: string }).externalId === match.externalId
      );
      if (!hit) return false;
      continue;
    }
    if (key === 'startDate' && expected && typeof expected === 'object') {
      const range = expected as { $gte?: Date; $lt?: Date };
      const value = row.startDate instanceof Date ? row.startDate : new Date(String(row.startDate || ''));
      if (Number.isNaN(value.getTime())) return false;
      if (range.$gte && value < range.$gte) return false;
      if (range.$lt && value >= range.$lt) return false;
      continue;
    }
    if (key === 'externalLink' && expected && typeof expected === 'object' && '$in' in (expected as object)) {
      const urls = (expected as { $in: string[] }).$in;
      if (!urls.includes(String(row.externalLink || ''))) return false;
      continue;
    }
    if (row[key] !== expected) return false;
  }
  return true;
}
