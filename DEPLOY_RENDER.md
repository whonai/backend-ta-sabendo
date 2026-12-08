# Deploy no Render (API Express)

Serviço: pasta `server/` (Node 18+, build `tsc`, start `node dist/index.js`).

## O que cadastrar no Render

| Variável | Obrigatório | Valor |
|----------|-------------|--------|
| `NODE_ENV` | Sim | `production` (já no `render.yaml`) |
| `DEV_USE_LOCAL_MONGODB` | Sim | `false` (já no blueprint) |
| `MONGODB_URI` | Sim | Connection string **MongoDB Atlas** |
| `MONGODB_DB` | Recomendado | `ta_rolando` |
| `JWT_SECRET` | Sim | Gerado pelo Render ou string longa aleatória |
| `CORS_ORIGINS` | Sim | URL(s) do app na Vercel (vírgula se várias) |
| `FRONTEND_URL` | Se usar Google OAuth | Mesma URL base do front na Vercel |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Se usar Google | Console Google Cloud |
| `GOOGLE_REDIRECT_URI` | Se usar Google | `https://<host-render>/api/auth/google/callback` |
| `ENABLE_INSTAGRAM_COLLECTOR` | Não | Deixe `false` se não for cron; coleta manual usa `collect-once` |
| `INSTAGRAM_SESSIONID` | Para coleta/discover IG | Cookie `sessionid` (Secret). Sem isso, `GET /api/health` → `instagram.blockers` |
| `INSTAGRAM_ADAPTER` | Recomendado | `instagrapi` (padrão) |

## MongoDB Atlas

1. Cluster criado → **Database** → **Connect** → driver Node → copiar URI.
2. **Network Access** → adicionar `0.0.0.0/0` (ou IPs do Render, se tiver plano fixo).
3. Usuário com senha na URI (URL-encode em caracteres especiais).

## Vercel (frontend)

No projeto `ta-sabendo`, **Settings → Environment Variables** (Production):

`VITE_API_URL=https://<meu-back>.onrender.com/api`

O sufixo **`/api` é obrigatório**: o `apiClient` concatena paths como `/events` e `/auth/login` nessa base. Depois de salvar, faça **Redeploy** na Vercel.

Detalhes: `ta-sabendo/DEPLOY_VERCEL.md`.

## Publicar

### Opção A — Blueprint (`render.yaml` na raiz do repo)

1. [render.com](https://render.com) → **New** → **Blueprint**.
2. Conectar GitHub → repositório `backend-ta-sabendo` (branch principal).
3. Preencher variáveis com `sync: false` quando solicitado.
4. Deploy.

### Opção B — Web Service manual

| Campo | Valor |
|-------|--------|
| Root Directory | `server` |
| Build Command | `cd ../motor-sympla && npm ci && npm run build && cd ../server && npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

### Erro comum (`ts-node-dev: not found`)

Se o Render estiver na **raiz** do repo com **Build** `npm run build` (só Nest legado) e **Start** `npm run start` antigo, o deploy compila mas cai no `ts-node-dev` (devDependency, não roda em `NODE_ENV=production`).

Corrija no dashboard **ou** use o blueprint:

| Campo | Valor (raiz do repo) |
|-------|----------------------|
| Root Directory | *(vazio)* |
| Build Command | `npm run build` → agora roda `motor-sympla` + `server` (`tsc`) |
| Start Command | `npm start` → `node server/dist/index.js` |

Prefira **Root Directory `server`** (tabela acima) ou o `render.yaml`.

## Validar

```bash
curl -s "https://<host>.onrender.com/api/health"
# esperado: ok true, mongo connected
```

## Limitações do plano free Render

- Serviço “dorme” após inatividade (cold start).
- O `render.yaml` instala `python/.venv` + instagrapi no **build**. Valide: `curl …/api/health` → `instagram.readyForCollect: true`.