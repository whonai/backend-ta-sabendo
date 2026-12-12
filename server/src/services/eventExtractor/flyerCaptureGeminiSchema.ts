/** Esquema e prompt alinhados a skill.capture.md (extração estruturada de prints). */

export const FLYER_CAPTURE_EVENT_SCHEMA = {
  type: 'object',
  properties: {
    titulo_evento: { type: 'string', nullable: true },
    atracao: {
      type: 'string',
      description:
        'Atração principal ou rótulo curto quando houver só uma; se várias no mesmo horário/local, use a mais representativa ou repita o nome do evento.',
    },
    atracoes: {
      type: 'array',
      nullable: true,
      items: { type: 'string' },
      description:
        'Todas as atrações do MESMO dia, turno e local em um único objeto. null ou omitido quando houver só uma.',
    },
    descricao: {
      type: 'string',
      nullable: true,
      description:
        'Line-up completo em prosa quando houver várias atrações na mesma sessão (nomes na ordem do cartaz).',
    },
    palco: { type: 'string', nullable: true },
    data_dia_mes: {
      type: 'string',
      nullable: true,
      description: 'DD/MM quando explícito; null se só houver dia da semana em dia_semana',
    },
    dia_semana: {
      type: 'string',
      nullable: true,
      description:
        'Segunda|Terça|Quarta|Quinta|Sexta|Sábado|Domingo quando o flyer não trouxer DD/MM',
    },
    proxima_semana: {
      type: 'boolean',
      description:
        'true se o flyer disser "próxima semana" ou "próximo [dia]" (semana seguinte, +7 dias)',
    },
    horario_inicio: { type: 'string', nullable: true, description: 'HH:MM 24h' },
    gratuito: { type: 'boolean' },
    local_nome: { type: 'string' },
    logradouro: { type: 'string', nullable: true },
    bairro: { type: 'string', nullable: true },
    cidade_inferida: { type: 'string', nullable: true },
    estado_inferido: { type: 'string', nullable: true, description: 'UF 2 letras' },
    categoria_evento: {
      type: 'string',
      nullable: true,
      description:
        'Tipo da atração/evento (shows, samba, DJ, festival, teatro…) — priorize a programação, não o nome do espaço ou palavras no endereço.',
    },
    confianca_extracao: {
      type: 'string',
      enum: ['ALTA', 'MEDIA', 'BAIXA'],
      description:
        'ALTA: data válida/atual, local identificável, evento real e texto legível. MEDIA: lacunas moderadas. BAIXA: ruído, retrospectiva, aviso genérico ou data/local incertos.',
    },
    motivo_revisao: {
      type: 'string',
      description:
        'Frase curta em português explicando a confiança (ex.: "Dados completos e claros", "Sem data explícita", "Local indica apenas bairro").',
    },
  },
  required: [
    'titulo_evento',
    'atracao',
    'palco',
    'data_dia_mes',
    'dia_semana',
    'proxima_semana',
    'horario_inicio',
    'gratuito',
    'local_nome',
    'logradouro',
    'bairro',
    'cidade_inferida',
    'estado_inferido',
    'categoria_evento',
    'confianca_extracao',
    'motivo_revisao',
  ],
} as const;

export const FLYER_CAPTURE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      items: FLYER_CAPTURE_EVENT_SCHEMA,
      minItems: 1,
    },
    eventos: {
      type: 'array',
      items: FLYER_CAPTURE_EVENT_SCHEMA,
      minItems: 1,
    },
  },
} as const;

export function buildFlyerCaptureVisionPrompt(todayYmd: string): string {
  return [
    'Você é um sistema de extração de dados estruturados de eventos culturais a partir de capturas de tela (prints) de celulares.',
    `Data de referência (hoje, America/Bahia): ${todayYmd}.`,
    '',
    'Analise a imagem fornecida e extraia todos os eventos encontrados.',
    '',
    'REGRAS ESTRITAS DE EXTRAÇÃO:',
    '1. LIMPEZA DE INTERFACE (ANTI-LIXO): Ignore completamente elementos da tela do smartphone (hora do celular, ícones de bateria/wi-fi, botões de curtir, comentar, compartilhar, barra de navegação ou arrobas de perfis que apenas repostaram o conteúdo).',
    '2. AGRUPAMENTO vs DESMEMBRAMENTO:',
    '   - UM ÚNICO objeto quando várias atrações compartilham o mesmo dia (ou dia da semana), o mesmo horário de início (ou “a partir das Xh” sem sessões separadas) e o mesmo local_nome — ex.: “Natal Encantado — Orquestra Sinfônica da UEFS + Família Lima”, mesmo dia e local.',
    '   - Nesse caso preencha "atracoes" com todos os nomes, "descricao" com o line-up completo na ordem do cartaz e use "titulo_evento" para o nome do evento-mãe.',
    '   - Objetos SEPARADOS apenas quando houver datas diferentes, horários/sessões distintas (ex.: 16h vs 20h) ou locais diferentes. Palcos diferentes no mesmo horário e local entram no mesmo objeto, citando o palco em "palco" ou na "descricao" quando couber.',
    '3. PREPARAÇÃO PARA GEOLOCALIZAÇÃO (OPENSTREETMAP):',
    '   - "local_nome": Apenas o nome do estabelecimento, praça, parque ou teatro. Não misture o bairro aqui.',
    '   - "logradouro": Rua, avenida ou estrada, se estiver explícita no cartaz. Caso contrário, null.',
    '   - "bairro": Nome do bairro explícito; null se o cartaz não citar — nunca assuma "Centro".',
    '   - Em Feira de Santana: não misture estádios (Galdino Leite Filho = Subaé; Joia da Princesa = Centro).',
    '   - "cidade_inferida": Se a cidade não estiver escrita, deduza pelo contexto (bairro conhecido, logradouro + estabelecimento, legenda). Endereço único de rua/bar costuma permitir inferir o município; se não houver pista segura, null.',
    '   - "estado_inferido": Sigla UF (2 letras). Se não houver pista segura, null.',
    '4. PADRONIZAÇÃO DE DATA E HORA:',
    '   - "data_dia_mes": Formato "DD/MM" quando o cartaz mostrar dia e mês numéricos; null se só houver dia da semana.',
    '   - "dia_semana": Nome do dia (ex: Sexta, Sábado) quando NÃO houver data numérica no bloco do evento.',
    '   - "proxima_semana": true se aparecer "próxima semana" ou "próximo [dia da semana]" (ocorrência na semana seguinte).',
    '   - Use a data de referência do prompt para eventos só com dia da semana na mesma semana do flyer.',
    '   - "horario_inicio": Formato "HH:MM" 24h. Se não houver, null.',
    '5. INTEGRIDADE: Nunca invente informações. Campos ausentes devem ser null. Mantenha a grafia original dos artistas.',
    '6. "titulo_evento": nome do festival ou evento-mãe quando existir; null se a arte listar só a atração.',
    '7. "atracao" / "atracoes": uma atração isolada em "atracao"; várias no mesmo slot em "atracoes" (e "atracao" como atalho da principal). Não duplique o mesmo show em vários objetos só porque há mais de um artista.',
    '8. TEXTO PARA O APP (quando houver título composto): use Title Case em português, não CAIXA ALTA; preserve siglas (DJ, MPB, SESC). Não repita data/hora no título — use os campos estruturados.',
    '9. JSON VÁLIDO (OBRIGATÓRIO):',
    '   - Mantenha strings curtas: títulos, atrações e nomes de local com no máximo ~120 caracteres cada.',
    '   - Aspas duplas dentro de texto devem ser escapadas (\\"). Não use aspas “curvas” nem quebras de linha dentro de strings.',
    '   - Sem vírgula após o último item de array ou objeto.',
    '   - Em agendas longas, priorize JSON completo e válido; omita detalhes secundários em vez de truncar o JSON.',
    '10. CATEGORIA E CONFIANÇA ANALÍTICA:',
    '    - "categoria_evento": tipo da atração (show, samba, pagode, DJ, festival, teatro, infantil…) — NUNCA deduza categoria só pelo logradouro ou porque local_nome cita igreja, praça ou santo.',
    '    - "confianca_extracao": ALTA só se for evento futuro/atual com data coerente, local identificável (nome ou endereço útil) e cartaz legível; BAIXA para aviso genérico, post retrospectivo, agenda ilegível ou data/local incertos.',
    '    - "motivo_revisao": uma frase objetiva em português (ex.: "Dados completos e claros", "Sem data explícita", "Agenda resumida com vários horários", "Local indica apenas bairro/região").',
    '',
    'Retorne estritamente JSON com a chave "events" (array). Se necessário por compatibilidade, pode repetir em "eventos".',
  ].join('\n');
}