# Backlog de backend-ta-sabendo

## Pendentes
- [ ] (P3) [dev] Comparar a imagem na checagem de duplicado — Alvo: `server/src/utils/eventContentDuplicate.ts`. A busca omite `imageUrl` do banco e compara com a imagem enviada, então o reenvio com imagem passa como evento novo nas rotas que usam `findExactContentDuplicate`. Aceite: teste em que o mesmo evento com imagem é reconhecido como duplicado, sem carregar base64 de todos os eventos sem necessidade.
- [ ] (P3) [dev] Fazer o `npm run verify` rodar todos os testes do server — Alvo: script `verify` do `package.json` da raiz, que hoje filtra só os testes de geo. Aceite: `npm run verify` executa toda a suíte de `server/tests` e passa.

## Processados
- [x] (P2) [criar] [agente:pm] Evitar que eventos apagados voltem e que a importação por texto duplique — Alvo: server/ do backend-ta-sabendo. Achados por leitura do código (sem execução): (1) DELETE /api/admin/events/:id já apaga do MongoDB (purgeEventById) e limpa o cache da lista; GET /api/events exclui status por lista de bloqueio, não exige 'published'; o PM deve checar se coletores automáticos ou a sincronização do catálogo curado no boot recriam o evento apagado. (2) publish-text-json já usa upsertEventWithEnrichment, mas com skipFuzzyDedup e externalId aleatório; a checagem findExactContentDuplicate não carrega imageUrl do banco e compara com a imagem enviada, então o reenvio tende a duplicar. Aceite: evento apagado não reaparece em GET /api/events; reenviar o mesmo JSON não cria novo registro e faz upsert por título, data, horário e local; testes cobrindo os dois casos. — Perguntas e respostas: A exclusão já remove o evento do banco, mas um coletor automático (Instagram, bilheterias etc.) pode encontrá-lo na fonte e cadastrá-lo de novo. Devemos bloquear isso? — Recomendação aceita: Sim: guardar um registro mínimo do evento apagado e bloquear só a recriação automática. O admin continua podendo publicar de novo manualmente.

## Ações do PO
