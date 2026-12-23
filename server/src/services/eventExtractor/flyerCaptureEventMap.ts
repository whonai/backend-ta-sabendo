import { isValidYmd, normalizeHm } from '../../utils/eventSchedule';
import { normalizeFlyerIaGeminiCategory } from './flyerIaCategory';
import {
  mapGeminiConfiancaExtracao,
  normalizeFlyerReviewReason,
} from './flyerIaGeminiConfidence';
import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';
import { resolveFlyerEventDate } from './flyerResolveEventDate';
import { consolidateSameSessionFlyerEvents } from './flyerConsolidateSameSession';
import { propagateFlyerSessionDates } from './flyerSessionDatePropagation';
import { resolveFlyerDisplayTitle } from './flyerResolveDisplayTitle';
import { readFlyerFieldProvenanceFromCaptureRow } from './flyerFieldProvenance';
import {
  buildFlyerAddressRaw,
  parseFlyerLocationCandidatesFromGemini,
} from './flyerLocationCandidates';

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

function splitAttractionLine(atracao: string): string[] {
  const trimmed = atracao.trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.includes(' + ')) {
    const parts = trimmed.split(/\s+\+\s+/).map((part) => part.trim()).filter((part) => part.length >= 2);
    if (parts.length > 1) {
      return parts;
    }
  }
  return [trimmed];
}

function parseAttractionNames(data: Record<string, unknown>, atracao: string): string[] {
  const rawList = data.atracoes;
  if (Array.isArray(rawList) && rawList.length > 0) {
    const names = rawList.map((item) => String(item).trim()).filter((item) => item.length >= 2);
    if (names.length > 0) {
      return names;
    }
  }
  return splitAttractionLine(atracao);
}

function buildArtists(atracao: string, palco: string, attractionNames?: string[]): string[] {
  const names =
    attractionNames && attractionNames.length > 0 ? attractionNames : splitAttractionLine(atracao);
  if (names.length === 0) {
    return [];
  }
  if (palco.length >= 2) {
    return names.map((name) => `${name} (${palco})`);
  }
  return names;
}

function parseCaptureDescription(data: Record<string, unknown>, artists: string[]): string | undefined {
  const raw = data.descricao ?? data.description;
  const text = raw != null ? String(raw).trim() : '';
  if (text.length >= 2) {
    return text;
  }
  if (artists.length > 1) {
    const lineup = artists.map((name) => name.replace(/\s*\([^)]*\)\s*$/, '').trim()).filter((n) => n.length >= 2);
    if (lineup.length > 1) {
      return `Line-up: ${lineup.join(', ')}.`;
    }
  }
  return undefined;
}

function hasPhysicalVenueHint(localNome: string, bairro: string, logradouro: string): boolean {
  return localNome.length >= 2 || bairro.length >= 2 || logradouro.length >= 4;
}

function readGeminiAnalyticsFields(data: Record<string, unknown>): {
  confidence?: GeminiFlyerExtractedFields['confidence'];
  reviewReason?: string;
  rawCategory?: string;
} {
  const confidence = mapGeminiConfiancaExtracao(data.confianca_extracao);
  const reviewReason = normalizeFlyerReviewReason(data.motivo_revisao);
  const rawCategory = nullIfBlank(data.categoria_evento) || undefined;
  return {
    ...(confidence ? { confidence } : {}),
    ...(reviewReason ? { reviewReason } : {}),
    ...(rawCategory ? { rawCategory } : {}),
  };
}

export function mapCaptureEventToFlyerFields(
  data: Record<string, unknown>,
  referenceYmd: string,
  options?: { captionHint?: string }
): GeminiFlyerExtractedFields | null {
  const tituloEvento = nullIfBlank(data.titulo_evento);
  const atracao = nullIfBlank(data.atracao);
  const palco = nullIfBlank(data.palco);
  const dataDiaMes = nullIfBlank(data.data_dia_mes);
  const diaSemana = nullIfBlank(data.dia_semana);

  const attractionNames = parseAttractionNames(data, atracao);

  const titleResolved = resolveFlyerDisplayTitle({
    tituloEvento,
    atracao,
    atracoes: attractionNames,
    palco,
    localNome: nullIfBlank(data.local_nome),
    dataDiaMes,
    diaSemana,
    horarioInicio: data.horario_inicio != null ? String(data.horario_inicio) : null,
    captionHint: options?.captionHint,
  });
  if (titleResolved.title.length < 2) {
    return null;
  }
  const title = titleResolved.title;

  const artists = buildArtists(atracao, palco, attractionNames);
  const description = parseCaptureDescription(data, artists);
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
  let startTimeMissing = false;
  if (horarioRaw != null && String(horarioRaw).trim() !== '') {
    const normalized = normalizeHm(String(horarioRaw));
    if (/^\d{2}:\d{2}$/.test(normalized)) {
      startTime = normalized;
    } else {
      startTimeMissing = true;
    }
  } else {
    startTimeMissing = true;
  }

  const gratuito = Boolean(data.gratuito);
  const precoTexto = nullIfBlank(data.preco_texto);
  const localNome = nullIfBlank(data.local_nome);
  const logradouro = nullIfBlank(data.logradouro);
  const bairro = nullIfBlank(data.bairro);
  const city = nullIfBlank(data.cidade_inferida);
  const state = nullIfBlank(data.estado_inferido).toUpperCase().slice(0, 2);

  const venueLooksOnline = /^online$/i.test(localNome);
  const physical = !venueLooksOnline && hasPhysicalVenueHint(localNome, bairro, logradouro);
  const isOnline = venueLooksOnline || !physical;

  const suggestedAddress = buildSuggestedAddress(logradouro, '');
  const analytics = readGeminiAnalyticsFields(data);
  const fieldProvenance = readFlyerFieldProvenanceFromCaptureRow(data);
  if (dateResolved.inferred && fieldProvenance.date?.source !== 'literal') {
    fieldProvenance.date = {
      source: 'inferred',
      literalHint: fieldProvenance.date?.literalHint,
      note: fieldProvenance.date?.note || 'Resolvido por dia da semana ou expressão relativa',
    };
  }

  const priceLabel = gratuito ? 'Gratuito' : precoTexto;
  const locationCandidates = parseFlyerLocationCandidatesFromGemini(data);
  const addressRaw = buildFlyerAddressRaw({
    venueName: localNome,
    neighborhood: bairro,
    suggestedAddress,
    city,
    state,
  });

  return {
    title,
    ...(description ? { description } : {}),
    artists,
    category: normalizeFlyerIaGeminiCategory(analytics.rawCategory || 'shows', {
      title,
      description,
      venueName: localNome || undefined,
    }),
    date,
    startTime: startTime || (startTimeMissing ? '' : '20:00'),
    venueName: localNome || (isOnline ? 'Online' : 'Local a confirmar'),
    neighborhood: bairro,
    city,
    state,
    suggestedAddress,
    isOnline,
    price: priceLabel,
    isFree: gratuito,
    ...(startTimeMissing ? { startTimeMissing: true } : {}),
    ...(Object.keys(fieldProvenance).length > 0 ? { fieldProvenance } : {}),
    ...(dateResolved.inferred ? { dateInferred: true } : {}),
    ...(dateResolved.inPast ? { dateInPast: true } : {}),
    ...(titleResolved.titleInferred ? { titleInferred: true } : {}),
    ...(analytics.confidence ? { confidence: analytics.confidence } : {}),
    ...(analytics.reviewReason ? { reviewReason: analytics.reviewReason } : {}),
    ...(locationCandidates.length > 0 ? { locationCandidates } : {}),
    ...(addressRaw ? { addressRaw } : {}),
  };
}

function mapLegacyEnglishFlyerItem(
  data: Record<string, unknown>,
  captionHint?: string
): GeminiFlyerExtractedFields | null {
  const titulo = nullIfBlank(data.title);
  const artistsRaw = data.artists;
  const firstArtist = Array.isArray(artistsRaw)
    ? artistsRaw.map((a) => String(a).trim()).find((a) => a.length >= 2) ?? ''
    : nullIfBlank(data.artist);
  const atracao = firstArtist || titulo;

  const titleResolved = resolveFlyerDisplayTitle({
    tituloEvento: titulo,
    atracao,
    localNome: nullIfBlank(data.venueName),
    dataDiaMes: isValidYmd(String(data.date || '').trim()) ? String(data.date).trim() : null,
    horarioInicio: data.startTime != null ? String(data.startTime) : null,
    captionHint,
  });
  if (titleResolved.title.length < 2) {
    return null;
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
  const title = titleResolved.title;
  return {
    title,
    artists: buildArtists(atracao, ''),
    category: normalizeFlyerIaGeminiCategory(String(data.category || 'shows'), {
      title,
      venueName: localNome || undefined,
    }),
    date: isValidYmd(date) ? date : '',
    startTime: normalizeHm(String(data.startTime || '20:00')),
    venueName: localNome || (isOnline ? 'Online' : 'Local a confirmar'),
    neighborhood: bairro,
    city,
    state,
    suggestedAddress: buildSuggestedAddress(logradouro, ''),
    isOnline,
    price: gratuito ? 'Gratuito' : String(data.price || ''),
    isFree: gratuito,
    ...(titleResolved.titleInferred ? { titleInferred: true } : {}),
  };
}

function collectMappedCaptureEvents(
  mapped: Array<GeminiFlyerExtractedFields | null>
): GeminiFlyerExtractedFields[] {
  const rows = mapped.filter((row): row is GeminiFlyerExtractedFields => row != null);
  if (rows.length === 0) {
    throw new Error('Flyer IA: nenhum evento identificado na imagem');
  }
  return propagateFlyerSessionDates(consolidateSameSessionFlyerEvents(rows));
}

export function coerceCaptureEventsPayload(
  data: Record<string, unknown>,
  referenceYmd: string,
  options?: { captionHint?: string }
): GeminiFlyerExtractedFields[] {
  const captionHint = options?.captionHint;

  const eventsRaw = data.events;
  if (Array.isArray(eventsRaw) && eventsRaw.length > 0) {
    return collectMappedCaptureEvents(
      eventsRaw.map((item) => {
        const row = item as Record<string, unknown>;
        if (row.atracao != null || row.titulo_evento != null) {
          return mapCaptureEventToFlyerFields(row, referenceYmd, { captionHint });
        }
        return mapLegacyEnglishFlyerItem(row, captionHint);
      })
    );
  }

  const eventosRaw = data.eventos;
  if (Array.isArray(eventosRaw) && eventosRaw.length > 0) {
    return collectMappedCaptureEvents(
      eventosRaw.map((item) =>
        mapCaptureEventToFlyerFields(item as Record<string, unknown>, referenceYmd, { captionHint })
      )
    );
  }
  throw new Error('Flyer IA: nenhum evento identificado na imagem');
}