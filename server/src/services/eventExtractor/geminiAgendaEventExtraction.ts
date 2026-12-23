import { geminiGenerateContent, extractGeminiResponseText } from '../vision/geminiGenerateContent';
import { isValidYmd, normalizeHm } from '../../utils/eventSchedule';
import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';

export type ParsedAgendaEvent = {
  title: string;
  date: string | null;
  startTime: string | null;
  venueName: string | null;
  address: string | null;
  neighborhood: string | null;
  price: number | null;
  description: string | null;
  artists?: string[];
};

const AGENDA_JSON_PROMPT = `Você estrutura programações de eventos no Brasil (Bahia — Feira de Santana, Salvador, Pelourinho, etc.) a partir de texto OCR de flyers do Instagram.

O texto pode listar VÁRIAS atividades no mesmo dia (procissão, missa, show, cinema, etc.). Cada linha/bloco com horário + local + nome da atividade é UM evento separado.

Responda APENAS com JSON válido (sem markdown, sem comentários), neste formato:
{"events":[{"title":"string","date":"YYYY-MM-DD ou null","startTime":"HH:MM ou null","venueName":"string ou null","address":"string ou null","neighborhood":"string ou null","price":number ou null,"description":"string ou null","artists":["string"] ou null}]}

Regras:
- Um objeto em "events" por atividade distinta (não agrupe o dia inteiro em um evento só).
- Se o texto descrever claramente UM único show/festa, devolva "events" com exatamente 1 item.
- Converta horários: "9h30" -> "09:30", "6h" -> "06:00", "12h" -> "12:00".
- Se o cabeçalho tiver data (ex. 04/12/2026, SEXTA 04/12), use YYYY-MM-DD para itens desse dia.
- venueName = nome do local (igreja, largo, cinema, bar, praça). Não troque nomes de estádios/locais (ex.: Galdino Leite Filho ≠ Joia da Princesa).
- Inclua trecho de endereço/bairro somente quando estiver no texto; neighborhood null se não houver bairro explícito — nunca use "Centro" como padrão.
- Em Feira de Santana-BA: Estádio Municipal Galdino Leite Filho fica no Subaé; Estádio Joia da Princesa (Alberto Oliveira) fica no Centro.
- price só se houver valor; senão null. "Gratuito" => price null.
- Ignore ruído de OCR; não invente eventos que não estão no texto.
- title: português claro em Title Case (não CAIXA ALTA), SEM emojis, hashtags, data ou horário no título — isso vai em date/startTime.
- artists: SOMENTE nomes reais de artista solo, DJ, dupla, banda ou grupo musical, com identificação clara no título ou em blocos explícitos («Atrações:», «Line-up:», «Bandas:», «Shows com:»). Nomes limpos (sem prefixos tipo "Show de", "Roda de Samba do"). Na dúvida use [] — nunca local, produtora, patrocinador, lote de ingresso ou trecho genérico.
- NÃO repita artists dentro de description nem use o título inteiro como único artist.
- description: 1–2 frases sobre proposta/contexto do evento (público, estilo, o que esperar); SEM nomes que já estão em artists; SEM datas, horários, “link na bio”, “chama no direct” ou emojis repetidos.
- Use APENAS o bloco "TEXTO OCR" (flyer/imagem). NÃO use @ do perfil, músicas citadas na legenda nem "ouça no Spotify" como artista, venue ou título.
- Máximo 25 eventos.`;

function stripJsonFence(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('```')) {
    return t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return t;
}

/** Testes e fallback — parse do JSON retornado pelo Gemini. */
export function parseAgendaEventsFromJson(raw: string): ParsedAgendaEvent[] {
  return parseAgendaPayload(raw);
}

function parseAgendaPayload(raw: string): ParsedAgendaEvent[] {
  const jsonText = stripJsonFence(raw);
  const data = JSON.parse(jsonText) as { events?: unknown };
  if (!Array.isArray(data.events)) return [];

  const out: ParsedAgendaEvent[] = [];
  for (const row of data.events) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const title = String(r.title ?? '').trim();
    if (title.length < 3) continue;

    let date = r.date != null ? String(r.date).trim() : null;
    if (date && !isValidYmd(date)) date = null;

    let startTime = r.startTime != null ? normalizeHm(String(r.startTime)) : null;
    if (startTime === '') startTime = null;

    const venueName = r.venueName != null ? String(r.venueName).trim() : null;
    const address = r.address != null ? String(r.address).trim() : null;
    const neighborhood = r.neighborhood != null ? String(r.neighborhood).trim() : null;
    const description = r.description != null ? String(r.description).trim() : null;
    const artists = normalizeEventArtistsFromValues(r.artists);

    let price: number | null = null;
    if (typeof r.price === 'number' && Number.isFinite(r.price)) price = r.price;

    const cleanTitle = sanitizeEventTitle(title.slice(0, 200));
    const cleanDescription = description
      ? sanitizeEventDescription(description, cleanTitle).slice(0, 400) || null
      : null;

    out.push({
      title: cleanTitle,
      date,
      startTime,
      venueName: venueName || null,
      address: address || null,
      neighborhood: neighborhood || null,
      price,
      description: cleanDescription,
      ...(artists ? { artists } : {}),
    });
  }
  return out;
}

export async function extractAgendaEventsWithGemini(
  ocrText: string,
  context?: { referenceIsoDate?: string; sourceUsername?: string }
): Promise<ParsedAgendaEvent[]> {
  const contextLines: string[] = [];
  if (context?.referenceIsoDate) {
    contextLines.push(`Data de referência do post: ${context.referenceIsoDate}`);
  }
  const userBlock = [
    contextLines.join('\n'),
    '---',
    'TEXTO OCR (flyer — única fonte para título, artistas, local e cidade):',
    ocrText.slice(0, 12_000),
  ]
    .filter(Boolean)
    .join('\n');

  const payload = await geminiGenerateContent([
    { text: AGENDA_JSON_PROMPT },
    { text: userBlock },
  ]);

  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('Gemini agenda: resposta vazia');
  }

  const events = parseAgendaPayload(raw);
  if (events.length === 0) {
    throw new Error('Gemini agenda: JSON sem eventos válidos');
  }

  return events;
}