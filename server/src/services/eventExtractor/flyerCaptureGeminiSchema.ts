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
    fonte_data: {
      type: 'string',
      enum: ['LITERAL', 'INFERIDO', 'AUSENTE'],
      description: 'Se a data veio do texto/imagem, foi calculada (dia da semana/hoje) ou ficou sem base.',
    },
    texto_data_literal: {
      type: 'string',
      nullable: true,
      description: 'Trecho original da data (ex. "15/12", "essa sexta", "amanhã") quando legível.',
    },
    motivo_data_ausente: {
      type: 'string',
      nullable: true,
      description: 'Por que a data ficou vazia (ilegível, ambígua, ausente no cartaz e legenda).',
    },
    fonte_horario: {
      type: 'string',
      enum: ['LITERAL', 'INFERIDO', 'AUSENTE'],
    },
    texto_horario_literal: { type: 'string', nullable: true },
    motivo_horario_ausente: { type: 'string', nullable: true },
    fonte_local: { type: 'string', enum: ['LITERAL', 'INFERIDO', 'AUSENTE'] },
    motivo_local_ausente: { type: 'string', nullable: true },
    fonte_endereco: { type: 'string', enum: ['LITERAL', 'INFERIDO', 'AUSENTE'] },
    motivo_endereco_ausente: { type: 'string', nullable: true },
    fonte_cidade_uf: { type: 'string', enum: ['LITERAL', 'INFERIDO', 'AUSENTE'] },
    motivo_cidade_ausente: { type: 'string', nullable: true },
    fonte_preco: { type: 'string', enum: ['LITERAL', 'INFERIDO', 'AUSENTE'] },
    motivo_preco_ausente: { type: 'string', nullable: true },
    preco_texto: {
      type: 'string',
      nullable: true,
      description: 'Faixa de preço ou "Gratuito" como aparece no material; null se não houver.',
    },
    candidatos_local: {
      type: 'array',
      nullable: true,
      description:
        'Até 3 consultas prontas para geocodificação (OSM), da mais confiável à menos.',
      items: {
        type: 'object',
        properties: {
          local_nome: { type: 'string', nullable: true },
          bairro: { type: 'string', nullable: true },
          referencia: { type: 'string', nullable: true },
          cidade: { type: 'string', nullable: true },
          consulta_normalizada: {
            type: 'string',
            description:
              'Frase única: local + logradouro/bairro + Salvador ou Feira de Santana, BA, Brazil quando couber.',
          },
          confianca_geo: {
            type: 'string',
            enum: ['ALTA', 'MEDIA', 'BAIXA'],
          },
        },
        required: ['consulta_normalizada', 'confianca_geo'],
      },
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
    'fonte_data',
    'fonte_horario',
    'fonte_local',
    'fonte_endereco',
    'fonte_cidade_uf',
    'fonte_preco',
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

export type FlyerCapturePromptContext = {
  referenceYmd: string;
  /** Quando a coleta é de um post/Reel, preferir timestamp da publicação para "hoje/amanhã". */
  postPublishedYmd?: string;
};

export function buildFlyerCaptureVisionPrompt(ctx: FlyerCapturePromptContext | string): string {
  const referenceYmd = typeof ctx === 'string' ? ctx : ctx.referenceYmd;
  const postPublishedYmd = typeof ctx === 'string' ? undefined : ctx.postPublishedYmd?.trim();

  return [
    'Você é um sistema de extração de dados estruturados de eventos culturais a partir de capturas de tela (prints) de celulares.',
    `Data de referência para resolver dias relativos (America/Bahia): ${referenceYmd}.`,
    postPublishedYmd && postPublishedYmd !== referenceYmd
      ? `Data da publicação do post/Reel (use como âncora para "hoje"/"amanhã" na legenda): ${postPublishedYmd}.`
      : '',
    '',
    'Analise TODAS as imagens e, se houver bloco de legenda, cruze visual + legenda: data, horário, local, endereço e preço podem estar só na legenda ou só no cartaz.',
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
    '   - "cidade_inferida": Só preencha com inferência segura (cidade explícita na legenda, UF+município no endereço, contexto inequívoco). Para o restante do Brasil, não assuma Feira de Santana nem Salvador sem pista.',
    '   - "estado_inferido": Sigla UF (2 letras). Se não houver pista segura, null.',
    '4. AGENDAS EM VÁRIAS COLUNAS (ORDEM DE LEITURA):',
    '   - Cartazes tipo grade (ex.: duas colunas): leia na ordem natural — PRIMEIRO a coluna da ESQUERDA de cima para baixo, DEPOIS a coluna da DIREITA de cima para baixo.',
    '   - Cabeçalhos de dia/data no meio da coluna (ex.: "SÁBADO (12/12)", "DOMINGO (13/12)") definem a data vigente para todos os eventos ABAIXO até surgir outro cabeçalho de data.',
    '   - Eventos na coluna da direita SEM novo cabeçalho continuam na mesma data do último cabeçalho visto (mesmo que o cabeçalho estivesse só na coluna esquerda).',
    '   - Para cada evento afetado por cabeçalho de seção: preencha "data_dia_mes" com o DD/MM do cabeçalho; use fonte_data=LITERAL e texto_data_literal com o trecho do cabeçalho (ex. "DOMINGO (13/12)"). Essa data é explícita no flyer — confiável, não é chute.',
    '   - Emita os objetos no JSON na mesma ordem de leitura acima (importante para sequências e datas herdadas).',
    '5. PADRONIZAÇÃO DE DATA E HORA:',
    '   - "data_dia_mes": Formato "DD/MM" quando o cartaz mostrar dia e mês numéricos; null se só houver dia da semana.',
    '   - "dia_semana": Nome do dia (ex: Sexta, Sábado) quando NÃO houver data numérica no bloco do evento.',
    '   - "proxima_semana": true se aparecer "próxima semana" ou "próximo [dia da semana]" (ocorrência na semana seguinte).',
    '   - Use a data de referência do prompt para eventos só com dia da semana, "hoje", "amanhã", "essa sexta", "este sábado" etc.',
    '   - "horario_inicio": Formato "HH:MM" 24h. Se não houver, null.',
    '6. INTEGRIDADE (OBRIGATÓRIO):',
    '   - PROIBIDO inventar datas, horários, locais, logradouros, bairros, cidades ou preços sem base no visual ou na legenda.',
    '   - Se um campo não existir ou for ambíguo: use null no valor e preencha fonte_* = AUSENTE + motivo_*_ausente objetivo.',
    '   - Quando inferir (dia da semana solto, cidade pelo contexto): fonte_* = INFERIDO e confianca_extracao no máximo MEDIA salvo evidência forte.',
    '   - Exceção: data propagada de cabeçalho de seção/coluna no mesmo flyer (regra 4) conta como literal do material; pode manter confianca_extracao=ALTA.',
    '   - Preencha fonte_data/fonte_horario/fonte_local/fonte_endereco/fonte_cidade_uf/fonte_preco em cada evento.',
    '   - Mantenha a grafia original dos artistas.',
    '7. "titulo_evento": nome do festival ou evento-mãe quando existir; null se a arte listar só a atração.',
    '8. "atracao" / "atracoes": uma atração isolada em "atracao"; várias no mesmo slot em "atracoes" (e "atracao" como atalho da principal). Não duplique o mesmo show em vários objetos só porque há mais de um artista.',
    '9. TEXTO PARA O APP (quando houver título composto): use Title Case em português, não CAIXA ALTA; preserve siglas (DJ, MPB, SESC). Não repita data/hora no título — use os campos estruturados.',
    '10. JSON VÁLIDO (OBRIGATÓRIO):',
    '   - Mantenha strings curtas: títulos, atrações e nomes de local com no máximo ~120 caracteres cada.',
    '   - Aspas duplas dentro de texto devem ser escapadas (\\"). Não use aspas “curvas” nem quebras de linha dentro de strings.',
    '   - Sem vírgula após o último item de array ou objeto.',
    '   - Em agendas longas, priorize JSON completo e válido; omita detalhes secundários em vez de truncar o JSON.',
    '11. CATEGORIA E CONFIANÇA ANALÍTICA:',
    '    - "categoria_evento": tipo da atração (show, samba, pagode, DJ, festival, teatro, infantil…) — NUNCA deduza categoria só pelo logradouro ou porque local_nome cita igreja, praça ou santo.',
    '    - "confianca_extracao": ALTA só se for evento futuro/atual com data coerente, local identificável (nome ou endereço útil) e cartaz legível; BAIXA para aviso genérico, post retrospectivo, agenda ilegível ou data/local incertos.',
    '    - "motivo_revisao": uma frase objetiva em português (ex.: "Dados completos e claros", "Sem data explícita", "Agenda resumida com vários horários", "Local indica apenas bairro/região").',
    '',
    '12. PREÇO: gratuito=true só com evidência; preco_texto com o texto do cartaz/legenda; se desconhecido, null e fonte_preco=AUSENTE.',
    '',
    '13. GEOLOCALIZAÇÃO (candidatos_local): Para cada evento presencial em Salvador ou Feira de Santana, preencha "candidatos_local" (1 a 3 itens) com consultas curtas para mapa:',
    '   - "consulta_normalizada": frase completa para busca (ex.: "Teatro FECAPO, Tomba, Feira de Santana, BA, Brazil").',
    '   - Inclua local_nome, bairro, referencia (ponto de referência) e cidade quando houver no material.',
    '   - "confianca_geo": ALTA quando endereço ou local inequívoco; MEDIA com bairro+local; BAIXA só com pista fraca.',
    '',
    'Retorne estritamente JSON com a chave "events" (array). Se necessário por compatibilidade, pode repetir em "eventos".',
  ]
    .filter(Boolean)
    .join('\n');
}