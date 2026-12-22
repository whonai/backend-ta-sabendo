# Motor Sympla (Crawlee + Playwright)

Coleta eventos públicos da Sympla por cidade, sem API paga. Usa `PlaywrightCrawler` do [Crawlee](https://crawlee.dev/) com rotação de fingerprint e concorrência limitada.

## Requisito: Node recente

Use **Node 20.19+** ou **22 LTS** (com `nvm`). No **20.0.0** o `npx playwright install chromium` quebra com  
`getDefaultResultOrder is not a function`.

```bash
nvm install 22
nvm use 22
node -v   # deve ser v22.x ou ≥ v20.19.0
```

## Navegador

`PlaywrightCrawler` nativo com **fingerprint injection** do Crawlee, **`channel: 'chrome'`** e **`headless: false`** no Mac (teste local). Listagem: intercepta JSON do front (`search` / `events` / `v1`/`v2` / `algolia`) + DOM. Evento: **JSON-LD**.

| Variável | Efeito |
|----------|--------|
| `SYMPPLA_HEADLESS=true` | headless (CI) |
| `SYMPPLA_FORCE_CHROMIUM=1` | sem `channel: chrome` |

## Instalação

```bash
cd motor-sympla
npm install
npm run build
```

## Executar

Cidade padrão: `feira-de-santana-ba`.

```bash
# padrão
npm run collect

# outra cidade (argumento)
npm run collect -- salvador-ba

# variável de ambiente
SYMPPLA_CITY=salvador-ba npm run collect
```

Limite opcional de páginas de evento (útil em testes):

```bash
SYMPPLA_MAX_EVENTS=30 npm run collect -- feira-de-santana-ba
```

Rastreio de um `external_id` na listagem / fila / persistência (coleta manual):

```bash
cd motor-sympla && npm run build
SYMPLA_TRACE_EXTERNAL_IDS=3686980 SYMPLA_LISTING_WINDOW_DAYS=31 SYMPPLA_MAX_EVENTS=30 npm run collect -- salvador-ba
# ou com Mongo (server):
# cd ../server && SYMPLA_TRACE_EXTERNAL_IDS=3686980 SYMPLA_LISTING_WINDOW_DAYS=31 SYMPPLA_MAX_EVENTS=30 npm run collect:sympla
```

Linhas no stdout: `[sympla-trace:3686980] <etapa> — <detalhe>` (`listagem_resumo` no fim da listagem é o mais útil).

## Limite e filtros (padrão rápido)

- **`SYMPPLA_MAX_EVENTS`**: padrão **3** — só abre 3 páginas de evento e para.
- **Filtros desligados** por padrão (qualquer tipo). Ative se quiser:
  - `SYMPLA_FILTER_PARTY=1` — só festa/agito
  - `SYMPLA_FILTER_DATE=1` — hoje → 31/12 (`SYMPLA_FILTER_FROM` / `SYMPLA_FILTER_TO`)
  - `SYMPLA_LISTING_WINDOW_DAYS` — vitrine (padrão 14, teto 31; CI GitHub usa **31**)
  - Typo legado `SYMPPLA_*` (ex. `SYMPPLA_FILTER_FROM`) ainda funciona se o nome `SYMPLA_*` não estiver definido

O JSON é **atualizado a cada evento** salvo (não precisa esperar o fim da fila inteira).

## Saída

- Dataset temporário do Crawlee (memória, `persistStorage` desligado).
- Arquivo consolidado: `output/eventos-{cidade}.json`.

Cada evento inclui JSON-LD + `sympla_category` / `app_category`, ignora online sem endereço físico, e no Mongo grava em **`events`** com `location` GeoJSON (`2dsphere`) e `coordinates` para o app.

## Banco de dados

A função `saveEvents()` em `src/saveEvents.ts` grava o JSON. No backend Tá Rolando, `upsertMotorSymplaEvents()` persiste na collection Mongo **`motor`** (documentos com `source: "sympla"`), para ligar à fila de revisão depois.

## GitHub Actions (cron)

Workflow: `.github/workflows/scrape-sympla.yml` — 09:00 e 18:00 UTC + disparo manual.

Secret obrigatório no repositório: **`MONGODB_URI`**. Variáveis do job: `CI=true`, `CITY=feira-de-santana-ba`, `SYMPPLA_MAX_EVENTS` (padrão 200 no CI).

**Admin (botão no app):** `POST /api/admin/motor/sympla/collect` chama `workflow_dispatch` no GitHub. No **Render**, configure `GITHUB_DISPATCH_TOKEN` (PAT com *Actions: Read and write* no repo `backend-ta-sabendo`) e opcional `GITHUB_REPOSITORY=whonai/backend-ta-sabendo`. Coleta direta no servidor: `SYMPPLA_COLLECT_INLINE=true`.

Script: `server` → `npm run collect:sympla` (conecta Mongo, coleta, upsert na collection `motor`, `mongoose.disconnect()`, `process.exit`).

## Admin API (opcional)

`POST /api/admin/motor/sympla/collect` com body `{ "citySlug": "feira-de-santana-ba" }` — requer Chromium no servidor (em produção, prefira rodar o CLI em máquina/worker com Playwright).