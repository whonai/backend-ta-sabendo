# Pipeline: bares → Instagram → stories

## Parte 1 — Bares da cidade (OSM)

```http
POST /api/admin/venues/import-osm
Authorization: Bearer <admin>
Content-Type: application/json

{}
```

Opcional: `south`, `west`, `north`, `east`, `batchSize` (default 40).

Ou CLI: `npm run import:osm-venues`

Venues gravados em `venues` com `source: "osm"`. Se o OSM tiver tag Instagram, grava `instagramUsername`.

---

## Fila no admin (front)

```http
GET /api/admin/venues/instagram-queue
Authorization: Bearer <admin>
```

Query: `?page=1&limit=30` (default limit 30, máx 100). Resposta: cada fila (`pending`, `noMatch`, …) é `{ items, page, limit, total, totalPages }` + `counts` (totais globais).

---

## Parte 2 — @ do Instagram (um venue por request)

```http
POST /api/admin/venues/:venueId/discover-instagram
Authorization: Bearer <admin>
```

Resposta: `username`, `candidates[]`, `source` (`osm` | `instagram_search` | …).

Confirmar monitoramento:

```http
POST /api/admin/instagram-profiles
{ "username": "...", "venueId": "osm-node-..." }
```

Delay entre buscas: `INSTAGRAM_DISCOVER_DELAY_MS=2500` (padrão).

---

## Parte 3 — Stories 1× por dia

No `server/.env`:

```env
INSTAGRAM_ADAPTER=instagrapi
INSTAGRAM_SESSIONID=...
INSTAGRAM_SESSION_PATH=./data/instagram-session.json

ENABLE_INSTAGRAM_COLLECTOR=true
INSTAGRAM_COLLECTION_INTERVAL_MINUTES=1440
```

Ou cron manual: `POST /api/admin/instagram/collect-once` (1×/dia). Coleta **só um @**: `POST .../collect-once?username=varandinha_fsa` (ou body JSON `{ "username": "..." }`); exige perfil em `instagram-profiles` (pode estar `active: false`).

Resposta padrão **202** + job em background (`1` story por tick, salva no Mongo entre cada uma). Acompanhe: `GET /api/admin/instagram/collect-jobs/:jobId`. Síncrono curto (dev): `?sync=true&maxStories=1`.

Fluxo: stories → OCR → `events` com `status: pending` → admin aprova → `published` em `GET /api/events`.

---

## Status

```http
GET /api/admin/pipeline/status
Authorization: Bearer <admin>
```

---

## Responsabilidade de cada endpoint (admin / pipeline)

Todas as rotas abaixo exigem **`Authorization: Bearer <JWT>`** de usuário **admin** (`requireAdmin`), salvo onde indicado.

### Diagnóstico

| Método | Rota | Responsabilidade | Depende de |
|--------|------|------------------|------------|
| GET | `/api/health` | Mongo ok, flags do build admin | Mongo |
| GET | `/api/admin/pipeline/status` | Contagens: venues OSM, fila IG, perfis ativos, pendentes, coletor ligado | Mongo |

### Parte 1 — Estabelecimentos (OSM / cadastro)

| Método | Rota | Responsabilidade | Depende de |
|--------|------|------------------|------------|
| POST | `/api/admin/venues/import-osm` | Importa bares/locais do **OpenStreetMap** (bbox Feira padrão) → upsert em `venues` (`source: osm`) | **`OVERPASS_URL`** (rede externa), Mongo |
| POST | `/api/admin/venues` | Cadastro manual de estabelecimento (admin) | Mongo |
| GET | `/api/admin/venues/instagram-queue` | Fila para etapa 2: pending / com sugestão / monitorados (prioridade OSM) | Mongo |

### Parte 2 — Instagram (vincular @, não cria evento)

| Método | Rota | Responsabilidade | Depende de |
|--------|------|------------------|------------|
| POST | `/api/admin/venues/:id/discover-instagram` | Busca/sugere @ para **um** venue (OSM já com IG não chama busca) | **`INSTAGRAM_SESSIONID`** (ou user/senha), Instagrapi/Python no servidor, Mongo |
| GET | `/api/admin/instagram-profiles` | Lista perfis monitorados; `?page&limit` → `{ items, page, limit, total, totalPages }` (default limit 50, máx 200) | Mongo |
| POST | `/api/admin/instagram-profiles` | Vincula @ + `venueId` para **coleta** futura (não roda OCR) | Mongo |
| POST | `/api/admin/instagram-profiles/register-single` | `{ username, venueId }` — venue deve ser `POST /admin/venues` com **CEP**, município IBGE e coords reais | Mongo |
| POST | `/api/admin/instagram/register-and-collect` | **Mesmo fluxo do botão admin**: `register-single` + coleta sync (OCR → pending); body `{ username, provider?: instagrapi\|apify }` | Instagrapi ou Apify + Mongo |
| POST | `/api/admin/instagram/collect-once-apify` | Igual `collect-once` com `sync=true`, mas stories via **Apify** (`APIFY_TOKEN`, `APIFY_INSTAGRAM_STORIES_ACTOR_ID`) | Apify, Mongo |
| POST | `/api/admin/instagram/collect-apify-gemini-stories` | `?username=` obrigatório: Apify stories → download → **Gemini Vision** → pending (`APIFY_*`, `GEMINI_API_KEY`) | Apify, Gemini, Mongo |
| POST | `/api/admin/instagram/collect-apify-gemini-posts` | Idem para **posts** (carrossel expandido slide a slide) | Apify, Gemini, Mongo |
| PATCH | `/api/admin/instagram-profiles/:id` | Ativa/desativa, troca venue ou @ | Mongo |

### Parte 3 — Coleta → eventos pendentes

| Método | Rota | Responsabilidade | Depende de |
|--------|------|------------------|------------|
| POST | `/api/admin/instagram/collect-once` | **Alimentar hoje**: sem params = todos `active`; com `?username=` = um perfil monitorado → OCR → `events` `pending` (`code: collection_profile_not_found` → 404) | **`INSTAGRAM_SESSIONID`**, Instagrapi/Python, Mongo |
| GET | `/api/admin/events/pending` | Lista eventos aguardando revisão; `?page&limit` → `{ items, page, limit, total, totalPages }` (default limit 20, máx 100). OCR completo em `GET /events/:id` | Mongo |
| GET | `/api/admin/events/:id` | Detalhe do pendente + texto OCR (`extractedText`) | Mongo |
| PATCH | `/api/admin/events/:id` | Edita campos do pendente antes de publicar | Mongo |
| DELETE | `/api/admin/events/:id` | Remove evento (admin) e bloqueia a recriação automática | Mongo |
| POST | `/api/admin/events/publish-text-json` | Publica por JSON; reenvio atualiza o evento de mesma chave | Mongo |
| POST | `/api/admin/events/:id/approve` | `pending` → **`published`** (aparece no mapa / `GET /api/events`) | Mongo |
| POST | `/api/admin/events/:id/reject` | Marca `rejected` | Mongo |

### Evento apagado não volta sozinho

`DELETE /api/admin/events/:id` e `PATCH /api/admin/events/:id/reject` gravam antes um registro mínimo em `deleted_events` (id, fonte + `externalId`, título, data, horário, local, município). Expiração, "limpar pendentes" e reprocessamento não gravam.

Coleta automática (bilheterias, Instagram — inclusive quando o admin dispara a coleta ou cola a URL do post —, seed e catálogo curado no boot) não recria o evento reconhecido por: mesmo `id`; mesma fonte + `externalId` na mesma data; ou mesmo título, data, horário e local. Se a fonte mudar a data, é evento novo; se foi o admin que corrigiu a data (`previousDates`), a data original também fica bloqueada. Envio feito por uma pessoa (`manualPublish`: texto, mapa, flyer no painel, duplicar datas, `POST /api/events`, comunidade/organizador) continua criando. O registro não expira.

### Reenvio na importação por texto

`publish-text-json` procura um evento com o mesmo título, data, horário e local (nome, ou `venueId` sem nome) no mesmo município, ignorando caixa, acentos e pontuação. Se achar (prefere o publicado, depois o mais antigo), atualiza mantendo `id`, fonte, `createdAt` e contagens, e publica. Campo ausente no JSON não apaga o que já existe.

### Rotas públicas relacionadas (não admin)

| Método | Rota | Responsabilidade |
|--------|------|------------------|
| GET | `/api/events` | Eventos **publicados** para o app |
| GET | `/api/venues` | Lista venues para o mapa |

### Auth do painel (não é sessão Instagram)

| Método | Rota | Responsabilidade |
|--------|------|------------------|
| POST | `/api/auth/login` | JWT admin/user para chamar rotas `/api/admin/*` |
| GET | `/api/auth/me` | Usuário do token |

### Variáveis Render (resumo)

| Variável | Usada por |
|----------|-----------|
| `MONGODB_URI`, `MONGODB_DB` | Tudo que grava/lê |
| `OVERPASS_URL` | `import-osm` |
| `INSTAGRAM_SESSIONID` (ou user/senha) | `discover-instagram`, `collect-once` |
| `ENABLE_INSTAGRAM_COLLECTOR` | Coleta automática no boot (opcional; botão usa `collect-once`) |
