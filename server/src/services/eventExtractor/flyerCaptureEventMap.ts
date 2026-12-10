import { isValidYmd, normalizeHm } from '../../utils/eventSchedule';
import { normalizeFlyerIaGeminiCategory } from './flyerIaCategory';
import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';
import { resolveFlyerEventDate } from './flyerResolveEventDate';

export { resolveDayMonthToYmd } from './flyerResolveEventDate';

function nullIfBlank(value: unknown): string {
  const s = String(value ?? '').trim();
  return s.length > 0 ? s : '';
}

function buildSuggestedAddress(logradouro: string, localNome: string): string {
  if (logradouro && localNome) {
    return `${logradouro}, ${localNome}`;
  }
  return logradouro || localNome || '';
}

function buildTitle(tituloEvento: string, atracao: string): string {
  if (tituloEvento.length >= 2) {
    return tituloEvento;
  }
  if (atracao.length >= 2) {
    return atracao;
  }
  return '';
}

function buildArtists(atracao: string, palco: string): string[] {
  const attraction = atracao.trim();
  if (!attraction) {
    return [];
  }
  if (palco.length >= 2) {
    return [`${attraction} (${palco})`];
  }
  return [attraction];
}

function hasPhysicalVenueHint(localNome: string, bairro: string, logradouro: string): boolean {
  return localNome.length >= 2 || bairro.length >= 2 || logradouro.length >= 4;
}

export function mapCaptureEventToFlyerFields(
  data: Record<string, unknown>,
  referenceYmd: string
): GeminiFlyerExtractedFields {
  const tituloEvento = nullIfBlank(data.titulo_evento);
  const atracao = nullIfBlank(data.atracao);
  const palco = nullIfBlank(data.palco);
  const title = buildTitle(tituloEvento, atracao);
  if (title.length < 2) {
    throw new Error('Flyer IA: título ou atração não identificados na imagem');
  }

  const artists = buildArtists(atracao, palco);
  const dateResolved = resolveFlyerEventDate(
    {
      dataDiaMes: data.data_dia_mes as string | null | undefined,
      diaSemana: data.dia_semana as string | null | undefined,
      proximaSemana: data.proxima_semana as boolean | null | undefined,
    },
    referenceYmd
  );
  const date = dateResolved.ymd;

  const horarioRaw = data.horario_inicio;
  let startTime = '';
  if (horarioRaw != null && String(horarioRaw).trim() !== '') {
    startTime = normalizeHm(String(horarioRaw));
  }

  const gratuito = Boolean(data.gratuito);
  const localNome = nullIfBlank(data.local_nome);
  const logradouro = nullIfBlank(data.logradouro);
  const bairro = nullIfBlank(data.bairro);
  const city = nullIfBlank(data.cidade_inferida);
  const state = nullIfBlank(data.estado_inferido).toUpperCase().slice(0, 2);

  const venueLooksOnline = /^online$/i.test(localNome);
  const physical = !venueLooksOnline && hasPhysicalVenueHint(localNome, bairro, logradouro);
  const isOnline = venueLooksOnline || !physical;

  const suggestedAddress = buildSuggestedAddress(logradouro, '');

  return {
    title,
    artists,
    category: normalizeFlyerIaGeminiCategory('shows', { title }),
    date,
    startTime: startTime || '20:00',
    venueName: localNome || (isOnline ? 'Online' : 'Local a confirmar'),
    neighborhood: bairro,
    city,
    state,
    suggestedAddress,
    isOnline,
    price: gratuito ? 'Gratuito' : '',
    isFree: gratuito,
    ...(dateResolved.inferred ? { dateInferred: true } : {}),
    ...(dateResolved.inPast ? { dateInPast: true } : {}),
  };
}

export function coerceCaptureEventsPayload(
  data: Record<string, unknown>,
  referenceYmd: string
): GeminiFlyerExtractedFields[] {
  const eventsRaw = data.events;
  if (Array.isArray(eventsRaw) && eventsRaw.length > 0) {
    return eventsRaw.map((item) => {
      const row = item as Record<string, unknown>;
      if (row.atracao != null || row.titulo_evento != null) {
        return mapCaptureEventToFlyerFields(row, referenceYmd);
      }
      return mapLegacyEnglishFlyerItem(row);
    });
  }

  const eventosRaw = data.eventos;
  if (Array.isArray(eventosRaw) && eventosRaw.length > 0) {
    return eventosRaw.map((item) =>
      mapCaptureEventToFlyerFields(item as Record<string, unknown>, referenceYmd)
    );
  }
  throw new Error('Flyer IA: nenhum evento identificado na imagem');
}

function mapLegacyEnglishFlyerItem(data: Record<string, unknown>): GeminiFlyerExtractedFields {
  const titulo = nullIfBlank(data.title);
  const atracao = nullIfBlank(data.artist) || titulo;
  const title = buildTitle(titulo, atracao);
  if (title.length < 2) {
    throw new Error('Flyer IA: título não identificado na imagem');
  }
  const date = String(data.date || '').trim();
  const gratuito = Boolean(data.isFree);
  const localNome = nullIfBlank(data.venueName);
  const bairro = nullIfBlank(data.neighborhood);
  const logradouro = nullIfBlank(data.address) || nullIfBlank(data.suggestedAddress);
  const city = nullIfBlank(data.city);
  const state = nullIfBlank(data.state).toUpperCase().slice(0, 2);
  const physical = hasPhysicalVenueHint(localNome, bairro, logradouro);
  const isOnline = Boolean(data.isOnline) && !physical;
  return {
    title,
    artists: buildArtists(atracao, ''),
    category: normalizeFlyerIaGeminiCategory(String(data.category || 'shows'), { title }),
    date: isValidYmd(date) ? date : '',
    startTime: normalizeHm(String(data.startTime || '20:00')),
    venueName: localNome || (isOnline ? 'Online' : 'Local a confirmar'),
    neighborhood: bairro,
    city: city || 'Feira de Santana',
    state: state || 'BA',
    suggestedAddress: buildSuggestedAddress(logradouro, ''),
    isOnline,
    price: gratuito ? 'Gratuito' : String(data.price || ''),
    isFree: gratuito,
  };
}