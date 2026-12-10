/** Esquema e prompt alinhados a skill.capture.md (extração estruturada de prints). */

export const FLYER_CAPTURE_EVENT_SCHEMA = {
  type: 'object',
  properties: {
    titulo_evento: { type: 'string', nullable: true },
    atracao: { type: 'string' },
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
    confianca_extracao: {
      type: 'string',
      enum: ['ALTA', 'MEDIA', 'BAIXA'],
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
    'confianca_extracao',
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
    '2. DESMEMBRAMENTO DE PROGRAMAÇÃO: Se um evento principal possuir múltiplos palcos, dias ou atrações com horários distintos, gere um objeto separado para cada apresentação, replicando o nome do evento principal e o local.',
    '3. PREPARAÇÃO PARA GEOLOCALIZAÇÃO (OPENSTREETMAP):',
    '   - "local_nome": Apenas o nome do estabelecimento, praça, parque ou teatro. Não misture o bairro aqui.',
    '   - "logradouro": Rua, avenida ou estrada, se estiver explícita no cartaz. Caso contrário, null.',
    '   - "bairro": Nome do bairro explícito; null se o cartaz não citar — nunca assuma "Centro".',
    '   - Em Feira de Santana: não misture estádios (Galdino Leite Filho = Subaé; Joia da Princesa = Centro).',
    '   - "cidade_inferida": Se a cidade não estiver escrita, deduza pelo contexto dos bairros ou nomes de eventos. Se não houver pista segura, null.',
    '   - "estado_inferido": Sigla UF (2 letras). Se não houver pista segura, null.',
    '4. PADRONIZAÇÃO DE DATA E HORA:',
    '   - "data_dia_mes": Formato "DD/MM" quando o cartaz mostrar dia e mês numéricos; null se só houver dia da semana.',
    '   - "dia_semana": Nome do dia (ex: Sexta, Sábado) quando NÃO houver data numérica no bloco do evento.',
    '   - "proxima_semana": true se aparecer "próxima semana" ou "próximo [dia da semana]" (ocorrência na semana seguinte).',
    '   - Use a data de referência do prompt para eventos só com dia da semana na mesma semana do flyer.',
    '   - "horario_inicio": Formato "HH:MM" 24h. Se não houver, null.',
    '5. INTEGRIDADE: Nunca invente informações. Campos ausentes devem ser null. Mantenha a grafia original dos artistas.',
    '6. "titulo_evento": nome do festival ou evento-mãe quando existir; null se a arte listar só a atração.',
    '7. "atracao": artista, banda ou nome da apresentação na linha da programação.',
    '8. TEXTO PARA O APP (quando houver título composto): use Title Case em português, não CAIXA ALTA; preserve siglas (DJ, MPB, SESC). Não repita data/hora no título — use os campos estruturados.',
    '9. JSON VÁLIDO (OBRIGATÓRIO):',
    '   - Mantenha strings curtas: títulos, atrações e nomes de local com no máximo ~120 caracteres cada.',
    '   - Aspas duplas dentro de texto devem ser escapadas (\\"). Não use aspas “curvas” nem quebras de linha dentro de strings.',
    '   - Sem vírgula após o último item de array ou objeto.',
    '   - Em agendas longas, priorize JSON completo e válido; omita detalhes secundários em vez de truncar o JSON.',
    '',
    'Retorne estritamente JSON com a chave "events" (array). Se necessário por compatibilidade, pode repetir em "eventos".',
  ].join('\n');
}