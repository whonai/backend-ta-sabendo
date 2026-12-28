# Evento apagado não volta e importação por texto não duplica

| Campo | Valor |
| :--- | :--- |
| Status | Em aceite |
| Tamanho | M |
| Risco | alto |
| Bloco | BACKLOG.md, P2 "Evitar que eventos apagados voltem e que a importação por texto duplique" |

## User Story

Como sócio administrador, quero que o evento que apaguei não seja recriado sozinho e que reenviar o mesmo JSON atualize o evento existente, para não ter de limpar a mesma lista duas vezes.

## Origem das decisões

### 1. O que o sócio pediu (texto do item)

- Alvo: `server/`.
- Evento apagado não reaparece em `GET /api/events`.
- Reenviar o mesmo JSON não cria novo registro e faz upsert por título, data, horário e local.
- Testes cobrindo os dois casos.

### 2. Recomendação aceita

- Guardar um registro mínimo do evento apagado e bloquear **só a recriação automática**. O admin continua podendo publicar de novo manualmente.

### 3. O que o PM supôs (o sócio pode corrigir)

1. "Apagar" é `DELETE /api/admin/events/:id` e `PATCH /api/admin/events/:id/reject` (que também remove do banco). Expiração automática, "limpar pendentes" e reprocessamento do Instagram **não** bloqueiam nada.
2. "Manual" é toda ação em que uma pessoa envia o evento: publicar por texto, no mapa ou por flyer no painel, duplicar datas, `POST /api/events` e envio da comunidade ou de organizador (os envios continuam passando pela moderação que já têm).
3. "Automático" é coletor de bilheteria, Instagram (também quando o admin dispara a coleta), seed e sincronização do catálogo curado no boot.
4. O bloqueio reconhece o evento pelo mesmo `id`; ou pela mesma fonte + `externalId` na mesma data; ou por título + data + horário + local (vale entre fontes diferentes).
5. Se a fonte mudar a data do evento (e, vindo de outra fonte, o título, horário ou local), ele é tratado como evento novo.
6. O registro não expira e não há tela para desbloquear: publicar manualmente resolve.
7. "Local" na importação é o nome do local (ou `venueId`, sem nome) dentro do mesmo município.
8. A comparação ignora maiúsculas, acentos, pontuação e espaços repetidos.
9. O reenvio atualiza o evento com a mesma chave mesmo que ele tenha vindo de um coletor ou esteja pendente ou recusado (passa a publicado). Campo ausente no JSON não apaga o que já existe.
10. Eventos apagados antes desta entrega não têm registro: podem voltar uma vez e precisam ser apagados de novo.

## Diagnóstico (leitura do código, sem execução)

- **O apagado volta.** `purgeEventById` remove o documento e não guarda nada. No ciclo seguinte, o coletor não acha candidato em `upsertEventWithEnrichment` e insere de novo.
- **O catálogo curado também volta.** `syncCuratedCatalog` (com `SYNC_CURATED_ON_BOOT=true`) e `reseedAll` regravam os ids fixos do seed com `bindToId` e `authoritative`.
- **O reenvio duplica.** `publishOneTextEvent` gera `externalId` aleatório, usa `skipFuzzyDedup` e compara com `findExactContentDuplicate`, que não carrega o `imageUrl` do banco.
- `GET /api/events` não precisa mudar: o evento apagado some do banco e a rota de exclusão já limpa o cache.

## Escopo

**Incluído**

- Registro mínimo de exclusão e bloqueio da recriação automática em todos os coletores.
- Upsert por título, data, horário e local em `POST /api/admin/events/publish-text-json`.
- Testes dos dois casos.

**Fora de escopo**

- Limpar duplicados que já existem.
- Tela para listar ou remover bloqueios.
- A comparação de imagem em `findExactContentDuplicate` nas outras rotas (linha nova no backlog).
- Exigir `published` em `GET /api/events`.
- Dois envios simultâneos do mesmo JSON.

## Plano técnico

Sem dependência nova. Não há UI, C2S/S2C nem `packages/shared` neste repositório.

### Chave do evento (usada nos dois casos)

- Novo `server/src/services/events/eventContentKey.ts`, lógica pura: título normalizado, data `YYYY-MM-DD`, horário `HH:MM` e local, conforme suposições 7 e 8. Município comparado com `eventCityKey`/`isSameEventCity` quando os dois lados têm.
- Não usar `normalizeTitleForDedup` (descarta palavras e juntaria eventos diferentes).

### Exclusão

- Novo `server/src/models/deletedEvent.ts` (coleção `deleted_events`): `eventId`, pares `source`/`externalId` (incluindo `linkedSources`), título, data, horário, local, município e `deletedAt`. Sem descrição, imagem, contato ou dados de usuário. Índices em `eventId`, `date` e `source`+`externalId`.
- As duas rotas da suposição 1 (`routes/adminInstagram.ts` e `routes/admin.ts`) gravam o registro **antes** de apagar. Não colocar isso dentro de `purgeEventById`, que também serve à expiração e às limpezas.
- `services/events/eventIngestionService.ts`:
  - `EventIngestionStore` ganha a consulta aos registros de exclusão (obrigatória).
  - Só no ramo de inserção (`!match`): se o evento está registrado e não há `manualPublish: true`, retorna `action: 'skip'` e gera log. Atualizar um documento existente não muda.
  - `manualPublish` é opção nova e explícita. Não derivar de `authoritative` (a sincronização curada usa) nem de `source`.
- `createMongoCollectionEventStore` passa a receber também a coleção `deleted_events`: os coletores usam o driver nativo, sem Mongoose conectado. Ajustar as chamadas em `services/motor-*/upsert*.ts`, `services/motor/persistSymplaEventsWithEnrichment.ts` e o contrato espelhado em `motor-sympla/src/saveSymplaEventsMongo.ts`.
- Passar `manualPublish` nos caminhos da suposição 2: `adminTextEventPublishService`, `routes/adminPublishMapEvent.ts`, `routes/adminFlyerIa.ts` (via `FlyerPersistBody`/`persistFlyerAsPending`, que o Instagram também usa e onde o padrão deve ser bloquear), duplicar datas em `routes/adminInstagram.ts` e `routes/events.ts`. O campo vindo do corpo da requisição é ignorado: quem define é a rota.
- Quem chama precisa tratar `skip` (`eventId` vazio): não contar como criado nem atualizado nos coletores; não vincular story em `storyProcessingPipeline` e `instagramSourceEventsToday`; no flyer automático, contar como descartado.

### Importação por texto

- Em `adminTextEventPublishService.publishOneTextEvent`, trocar a checagem de `findExactContentDuplicate` por busca pela chave: eventos da mesma `date` (sem `imageUrl`), comparados em memória. Havendo mais de um, preferir o publicado e depois o mais antigo.
- Achou: upsert com `bindToId`, `authoritative`, `manualOverride`, `manuallyEdited`, preservando `id`, `source`, `externalId`, `createdAt` e contagens. Remover do payload os valores que são só padrão (ex.: `externalLink` `https://tarolando.app`), para não apagar link ou imagem reais.
- Não achou: inserir como hoje, com `manualPublish`.
- `notifyOnPublishTransition` recebe o status anterior, para o reenvio não repetir notificação.
- A resposta mantém o formato atual (201 com `events`), com o mesmo `id` no reenvio.

### Testes (`server/tests`)

- `eventIngestionService.test.ts`: coletor não recria (mesma fonte e outra fonte), sincronização curada não recria, `manualPublish` recria, outra data do mesmo `externalId` entra. Atualizar os stores falsos.
- Rotas ou serviço de exclusão: apagar grava o registro; expiração não grava.
- Novo `adminTextEventUpsert.test.ts`: mesmo JSON duas vezes (com `imageUrl`) resulta em um registro e o mesmo `id`; diferença só de acento e caixa atualiza; horário diferente cria outro; evento de coletor com a mesma chave é atualizado sem perder `externalLink`.
- `eventContentKey.test.ts`.

### Docs

- `server/PIPELINE.md`: bloqueio de recriação e upsert da importação por texto.

## Roteiro de aceite

Local, com Mongo e `npm run dev`, usando um token de admin.

- [ ] Enviar um JSON com um evento futuro a `POST /api/admin/events/publish-text-json`: responde 201 e o evento aparece em `GET /api/events`.
- [ ] Reenviar o mesmo JSON: responde 201 com o mesmo `id`, e a lista mostra o evento uma só vez.
- [ ] Trocar só o preço e reenviar: mesmo `id`, preço novo.
- [ ] Apagar o evento com `DELETE /api/admin/events/:id`: ele some de `GET /api/events`.
- [ ] Publicar o mesmo JSON de novo: o evento volta (publicação manual).
- [ ] Apagar um evento do catálogo curado, reiniciar com `SYNC_CURATED_ON_BOOT=true`: ele não volta.
- [ ] Apagar um evento vindo de um coletor e rodar o coletor de novo (`npm run collect:...`, precisa de rede e da chave da fonte): ele não volta.

## Critérios de Aceite

- [ ] Evento apagado não reaparece em `GET /api/events` após nova coleta automática ou sincronização no boot (teste).
- [ ] Publicação manual do mesmo evento continua funcionando (teste).
- [ ] Reenviar o mesmo JSON não cria novo registro e faz upsert por título, data, horário e local (teste).
- [ ] O registro de exclusão tem só os campos do plano.
- [ ] `npm run verify` passa **e** `cd server && npm test` passa: o `verify` hoje só roda os testes de geo do server e não cobre os testes novos.
- [ ] `cd server && npm run build` passa.
