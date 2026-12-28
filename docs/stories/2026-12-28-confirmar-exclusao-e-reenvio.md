# Confirmar que evento excluído não volta e que o reenvio conclui o lote

| Campo | Valor |
| :--- | :--- |
| Status | Em aceite |
| Tamanho | P |
| Risco | baixo |
| Bloco | BACKLOG.md, P2 "Impedir retorno de eventos excluídos e tratar reenvio da importação por texto" |

## User Story

Como sócio administrador, quero a prova por teste de que o evento excluído não volta sozinho e de que reenviar um lote publicado pela metade o conclui, para confiar na exclusão e na importação por texto.

## Atenção do sócio

A pergunta sobre a exclusão partiu de uma leitura desatualizada: ela dizia não haver registro do que foi excluído. **O registro existe no `develop`** (coleção `deleted_events`) e a coleta automática já é bloqueada, conforme a história [evento apagado e importação sem duplicar](2026-12-28-evento-apagado-e-importacao-sem-duplicar.md). O upsert no reenvio também já está lá. Esta história só confirma; não muda o comportamento.

## Origem das decisões

### 1. O que o sócio respondeu

- Sobre bloquear a volta do evento excluído: "Manter como está e só confirmar com testes".
- Sobre o reenvio que hoje retorna erro e trava o lote: "Atualizar os eventos existentes".
- Aceite do item: evento excluído não volta a aparecer, reenviar o mesmo JSON não cria duplicata, com testes para os dois casos.
- Não restringir a listagem pública a `published`.

### 2. Recomendação aceita

- Neste item, nenhuma. A da história anterior (registro mínimo e bloqueio só da recriação automática) continua valendo.

### 3. O que o PM supôs (o sócio pode corrigir)

1. "Como está" é o código atual, **com** o bloqueio. Tirar o bloqueio deixaria um coletor recriar o evento, o que contraria o aceite. Se a intenção era removê-lo, é um item novo.
2. Publicar manualmente um evento excluído continua trazendo-o de volta, porque é ato de uma pessoa.
3. "Concluir o lote" é: reenviar o JSON inteiro atualiza os que já existem e cria os que faltam.

## Diagnóstico (código e testes, sem subir o servidor)

| Caso | Situação | Prova existente |
| :--- | :--- | :--- |
| Coletor ou seed não recria o excluído | Entregue | `eventIngestionService.test.ts`, "evento apagado não é recriado sozinho"; boot em `curatedCatalogSyncDeleted.test.ts` (criado nesta entrega) |
| Exclusão e recusa gravam o registro antes de apagar | Entregue | `adminEventDeletion.test.ts` |
| Mesmo JSON não duplica e atualiza | Entregue | `adminTextEventUpsert.test.ts` |
| Lote com um já existente e um novo | O código trata item a item | `adminTextEventUpsert.test.ts`, "lote publicado pela metade" (criado nesta entrega) |

- Os testes de exclusão, reenvio, ingestão e chave do evento passam: 4 arquivos, 40 testes.
- `npm run verify` passa, mas roda só os testes de geo do server.
- `cd server && npm test` falha em 9 arquivos (11 testes). Os mesmos 9 arquivos e 11 falhas aparecem no commit `5b30a63`, anterior à entrega do bloqueio.

## Escopo

**Incluído**

- Um teste do lote publicado pela metade.
- Um teste da sincronização no boot com evento excluído (o primeiro critério não tinha essa prova).
- Rodar os testes dos dois casos.

**Fora de escopo**

- Mudar o bloqueio, o upsert ou `GET /api/events`.
- Corrigir os 9 arquivos que já falhavam. O item do backlog sobre o `npm run verify` rodar toda a suíte cobre isso.
- Aceitar evento com data passada no reenvio: hoje a validação recusa o lote inteiro se um item tiver data anterior a hoje. Para concluir um lote antigo, é preciso tirar esses itens do JSON.

## Plano técnico

Sem dependência nova, sem mudança em código de produção, contratos, motor ou docs do server.

- `server/tests/adminTextEventUpsert.test.ts`: novo caso que publica o evento A, depois envia o array `[A, B]` a `publishTextEventsFromJson`. Esperado: sem erro, `count` 2, A com o mesmo `id`, B criado e dois registros ao todo. Reaproveitar os mocks do arquivo.
- Se o teste falhar, corrigir `server/src/services/events/adminTextEventPublishService.ts` e informar no resumo que o comportamento precisou de ajuste.
- Validar com `npm run verify` e `cd server && npx jest -c jest.config.cjs adminEventDeletion adminTextEventUpsert eventIngestionService eventContentKey curatedCatalogSyncDeleted`.

## Roteiro de aceite

Local, com Mongo e `npm run dev`, usando um token de admin e dois eventos futuros.

- [ ] Enviar só o primeiro evento a `POST /api/admin/events/publish-text-json`: responde 201.
- [ ] Enviar os dois em um array: responde 201 com `count` 2, o primeiro com o mesmo `id`, e `GET /api/events` mostra cada um uma só vez.
- [ ] Excluir o primeiro com `DELETE /api/admin/events/:id`: ele some de `GET /api/events`.
- [ ] Excluir um evento do catálogo curado e reiniciar com `SYNC_CURATED_ON_BOOT=true`: ele não volta.

## Critérios de Aceite

- [x] Teste: evento excluído não é recriado pela coleta automática nem pela sincronização no boot.
- [x] Teste: reenviar o mesmo JSON não cria duplicata.
- [x] Teste: lote com evento existente e evento novo conclui sem erro, atualizando um e criando o outro.
- [x] Os 5 arquivos de teste citados no plano passam.
- [x] `npm run verify` passa.
