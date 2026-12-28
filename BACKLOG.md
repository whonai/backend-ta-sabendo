# Backlog de backend-ta-sabendo

## Pendentes
- [ ] (P2) [criar] [agente:pm] Evitar que eventos apagados voltem e que a importação por texto duplique — Alvo: server/ do backend-ta-sabendo. Achados por leitura do código (sem execução): (1) DELETE /api/admin/events/:id já apaga do MongoDB (purgeEventById) e limpa o cache da lista; GET /api/events exclui status por lista de bloqueio, não exige 'published'; o PM deve checar se coletores automáticos ou a sincronização do catálogo curado no boot recriam o evento apagado. (2) publish-text-json já usa upsertEventWithEnrichment, mas com skipFuzzyDedup e externalId aleatório; a checagem findExactContentDuplicate não carrega imageUrl do banco e compara com a imagem enviada, então o reenvio tende a duplicar. Aceite: evento apagado não reaparece em GET /api/events; reenviar o mesmo JSON não cria novo registro e faz upsert por título, data, horário e local; testes cobrindo os dois casos. — Perguntas e respostas: A exclusão já remove o evento do banco, mas um coletor automático (Instagram, bilheterias etc.) pode encontrá-lo na fonte e cadastrá-lo de novo. Devemos bloquear isso? — Recomendação aceita: Sim: guardar um registro mínimo do evento apagado e bloquear só a recriação automática. O admin continua podendo publicar de novo manualmente.

## Processados

## Ações do PO
