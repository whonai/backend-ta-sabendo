const MAX_SPORT_FIELD_LEN = 96;

function trimSportField(value: string | undefined | null): string | undefined {
  const t = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  return t.length > MAX_SPORT_FIELD_LEN ? `${t.slice(0, MAX_SPORT_FIELD_LEN - 1)}…` : t;
}

/** Rodada / fase em PT curto (API Ninjas e legado API-Football). */
export function normalizeFootballRoundLabel(round: string | null | undefined): string | undefined {
  const raw = (round ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return undefined;

  const regular = raw.match(/regular\s*season\s*[-–]?\s*(\d+)/i);
  if (regular) return `Rodada ${regular[1]}`;

  const rodada = raw.match(/rodada\s*(\d+)/i);
  if (rodada) return `Rodada ${rodada[1]}`;

  const roundNum = raw.match(/^round\s*(\d+)$/i);
  if (roundNum) return `Rodada ${roundNum[1]}`;

  const mapping: Record<string, string> = {
    'group stage': 'Fase de grupos',
    'quarter-finals': 'Quartas de final',
    'quarterfinals': 'Quartas de final',
    'semi-finals': 'Semifinal',
    semifinals: 'Semifinal',
    final: 'Final',
    '3rd place': 'Disputa de 3º lugar',
  };
  const folded = raw.toLowerCase();
  for (const [key, label] of Object.entries(mapping)) {
    if (folded === key || folded.startsWith(`${key} `)) return label;
  }

  if (/^\d+$/.test(raw)) return `Rodada ${raw}`;
  return trimSportField(raw);
}

const MODALITY_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bfeminino\b|\bfeminina\b/i, label: 'Feminino' },
  { re: /\bsub[\s-]?20\b|\bsub-20\b/i, label: 'Sub-20' },
  { re: /\bsub[\s-]?17\b/i, label: 'Sub-17' },
  { re: /\bsub[\s-]?15\b/i, label: 'Sub-15' },
  { re: /\bsub[\s-]?13\b/i, label: 'Sub-13' },
  { re: /\bjuvenil\b/i, label: 'Juvenil' },
  { re: /\binfantil\b/i, label: 'Infantil' },
];

export function extractSportModalityNote(...texts: Array<string | null | undefined>): string | undefined {
  const haystack = texts.filter(Boolean).join(' ');
  if (!haystack.trim()) return undefined;
  const labels: string[] = [];
  for (const { re, label } of MODALITY_PATTERNS) {
    if (re.test(haystack) && !labels.includes(label)) labels.push(label);
  }
  if (labels.length === 0) return undefined;
  return labels.join(' · ');
}

/** Rótulo de competição vindo do card da FBF (ex.: "Baianão Feminino 2026 - Sub-20"). */
export function parseFbfHomeCompetitionLabel(label: string | null | undefined): {
  competition?: string;
  modalityNote?: string;
} {
  const cleaned = (label ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return {};

  const dashSplit = cleaned.split(/\s+[-–]\s+/);
  const head = dashSplit[0]?.trim() ?? '';
  const tail = dashSplit.slice(1).join(' - ').trim();
  const competition = trimSportField(head);
  const modalityFromTail = extractSportModalityNote(tail);
  const modalityFromHead = extractSportModalityNote(head);
  const modalityNote =
    modalityFromTail ||
    (modalityFromHead && head !== modalityFromHead ? modalityFromHead : undefined);

  return { competition, modalityNote };
}

export type SportMatchContextFields = {
  sportCompetition?: string;
  sportMatchNote?: string;
};

export function buildSportMatchContextFields(input: {
  competitionName: string;
  round?: string | null;
  extraModalityTexts?: string[];
}): SportMatchContextFields {
  const competition = trimSportField(input.competitionName);
  const stage = normalizeFootballRoundLabel(input.round);
  const modality = extractSportModalityNote(competition, stage, ...(input.extraModalityTexts ?? []));

  let sportMatchNote: string | undefined;
  if (stage && modality) {
    const stageIsModalityOnly = !stage.toLowerCase().includes('rodada') && !stage.includes('final');
    sportMatchNote = stageIsModalityOnly ? [modality, stage].filter(Boolean).join(' · ') : stage;
    if (modality && !sportMatchNote.includes(modality)) {
      sportMatchNote = `${modality} · ${sportMatchNote}`;
    }
  } else {
    sportMatchNote = stage ?? modality;
  }

  if (sportMatchNote && competition && sportMatchNote.toLowerCase() === competition.toLowerCase()) {
    sportMatchNote = undefined;
  }

  return {
    ...(competition ? { sportCompetition: competition } : {}),
    ...(sportMatchNote ? { sportMatchNote } : {}),
  };
}

/** Lê campos novos ou legado `apiFootball*` (eventos já no banco). */
export function readSportMatchContextFromEventDoc(
  raw: Record<string, unknown>
): SportMatchContextFields {
  const sportCompetition = trimSportField(
    (raw.sportCompetition as string | undefined) ?? (raw.apiFootballLeagueName as string | undefined)
  );
  const sportMatchNote = trimSportField(
    (raw.sportMatchNote as string | undefined) ??
      normalizeFootballRoundLabel(raw.apiFootballRound as string | undefined)
  );

  if (!sportCompetition && !sportMatchNote) return {};
  return {
    ...(sportCompetition ? { sportCompetition } : {}),
    ...(sportMatchNote ? { sportMatchNote } : {}),
  };
}