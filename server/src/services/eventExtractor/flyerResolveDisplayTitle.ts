const MAX_DISPLAY_TITLE_LEN = 120;

function trimOrEmpty(value: unknown): string {
  const s = String(value ?? '').trim();
  return s.length > 0 ? s : '';
}

function capTitle(title: string): string {
  if (title.length <= MAX_DISPLAY_TITLE_LEN) {
    return title;
  }
  return `${title.slice(0, MAX_DISPLAY_TITLE_LEN - 1).trim()}…`;
}

function firstCaptionLine(captionHint?: string | null): string {
  const raw = trimOrEmpty(captionHint);
  if (!raw) {
    return '';
  }
  const line = raw.split(/\r?\n/)[0]?.trim() ?? '';
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

export type FlyerDisplayTitleInput = {
  tituloEvento?: string | null;
  atracao?: string | null;
  palco?: string | null;
  localNome?: string | null;
  dataDiaMes?: string | null;
  diaSemana?: string | null;
  horarioInicio?: string | null;
  captionHint?: string | null;
};

export type FlyerDisplayTitleResult = {
  title: string;
  titleInferred: boolean;
};

/** Título canônico a partir de titulo_evento e/ou atracao (comportamento legado). */
export function buildFlyerTitleFromEventAndAttraction(
  tituloEvento: string,
  atracao: string
): string {
  if (tituloEvento.length >= 2) {
    return tituloEvento;
  }
  if (atracao.length >= 2) {
    return atracao;
  }
  return '';
}

/**
 * Resolve o título para exibição: usa titulo/atração quando houver;
 * em grades densas, monta um rótulo provisório legível em vez de falhar.
 */
export function resolveFlyerDisplayTitle(input: FlyerDisplayTitleInput): FlyerDisplayTitleResult {
  const tituloEvento = trimOrEmpty(input.tituloEvento);
  const atracao = trimOrEmpty(input.atracao);
  const palco = trimOrEmpty(input.palco);
  const localNome = trimOrEmpty(input.localNome);
  const dataDiaMes = trimOrEmpty(input.dataDiaMes);
  const diaSemana = trimOrEmpty(input.diaSemana);
  const horarioInicio = trimOrEmpty(input.horarioInicio);
  const captionLine = firstCaptionLine(input.captionHint);

  const direct = buildFlyerTitleFromEventAndAttraction(tituloEvento, atracao);
  if (direct.length >= 2) {
    return { title: capTitle(direct), titleInferred: false };
  }

  const candidates: string[] = [];

  if (palco.length >= 2 && localNome.length >= 2) {
    candidates.push(`${palco} — ${localNome}`);
  }
  if (palco.length >= 2) {
    candidates.push(palco);
  }
  if (tituloEvento.length >= 2) {
    candidates.push(tituloEvento);
  }
  if (localNome.length >= 2 && (dataDiaMes || diaSemana)) {
    const when = dataDiaMes || diaSemana;
    candidates.push(`${localNome} (${when})`);
  }
  if (localNome.length >= 2) {
    candidates.push(`Programação em ${localNome}`);
  }
  if (diaSemana.length >= 2 && horarioInicio.length >= 4) {
    candidates.push(`${diaSemana} ${horarioInicio}`);
  }
  if (diaSemana.length >= 2) {
    candidates.push(diaSemana);
  }
  if (dataDiaMes.length >= 3 && horarioInicio.length >= 4) {
    candidates.push(`${dataDiaMes} ${horarioInicio}`);
  }
  if (dataDiaMes.length >= 3) {
    candidates.push(dataDiaMes);
  }
  if (captionLine.length >= 3) {
    candidates.push(`Programação — ${captionLine}`);
  }

  for (const candidate of candidates) {
    const title = capTitle(candidate.trim());
    if (title.length >= 2) {
      return { title, titleInferred: true };
    }
  }

  return { title: '', titleInferred: false };
}