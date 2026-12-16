import { ARENA_FONTENOVA_WP_AGENDA_REST } from './arenaFontenovaConstants';
import { arenaFontenovaFetchJson } from './arenaFontenovaHttp';

type WpAgendaPost = {
  id: number;
  'tipo-de-evento'?: number[];
};

type WpTerm = {
  id: number;
  slug: string;
};

export async function fetchArenaTipoEventoSlugByPostId(): Promise<Map<string, string>> {
  const byPost = new Map<string, string>();
  const termIdToSlug = new Map<number, string>();

  const terms = await arenaFontenovaFetchJson<WpTerm[]>(
    'https://www.arenafontenova.com.br/wp-json/wp/v2/tipo-de-evento?per_page=50'
  );
  for (const term of terms) {
    if (term?.id && term.slug) termIdToSlug.set(term.id, term.slug);
  }

  let page = 1;
  for (;;) {
    const url = `${ARENA_FONTENOVA_WP_AGENDA_REST}?per_page=100&page=${page}&status=publish&_fields=id,tipo-de-evento`;
    const rows = await arenaFontenovaFetchJson<WpAgendaPost[]>(url);
    if (!Array.isArray(rows) || rows.length === 0) break;

    for (const row of rows) {
      const termId = row['tipo-de-evento']?.[0];
      const slug = termId !== undefined ? termIdToSlug.get(termId) : undefined;
      if (slug) byPost.set(String(row.id), slug);
    }

    if (rows.length < 100) break;
    page += 1;
  }

  return byPost;
}