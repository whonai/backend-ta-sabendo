# Login moderno: criar conta + Google (Gmail)

O backend já expõe:

| Ação | Método | URL (base = `VITE_API_URL`) |
|------|--------|-------------------------------|
| Ver o que está ativo | GET | `/auth/config` |
| Criar conta (e-mail + senha) | POST | `/auth/register` body `{ email, password, name? }` |
| Login (e-mail + senha) | POST | `/auth/login` body `{ email, password }` |
| Login com Google | GET (browser) | `/auth/google` → Google → volta com token |
| Quem está logado | GET | `/auth/me` header `Authorization: Bearer <token>` |

Após Google: redirect para `https://tarolando.vercel.app/auth/callback?token=...` (usa `FRONTEND_URL`).

## 1. Google Cloud Console

1. [Google Cloud Console](https://console.cloud.google.com/) → projeto (crie um se não tiver).
2. **APIs & Services** → **OAuth consent screen** → External → preencher app name e e-mail de suporte → Save.
3. **Credentials** → **Create Credentials** → **OAuth client ID** → tipo **Web application**.
4. **Authorized JavaScript origins** (opcional para este fluxo server-side):
   - `https://tarolando.vercel.app`
5. **Authorized redirect URIs** (obrigatório — copiar exatamente):
   - `https://ta-rolando-api.onrender.com/api/auth/google/callback`
6. Copie **Client ID** e **Client secret**.

## 2. Render (ta-rolando-api → Environment)

| Key | Value |
|-----|--------|
| `GOOGLE_CLIENT_ID` | (do passo 6) |
| `GOOGLE_CLIENT_SECRET` | (do passo 6) |
| `FRONTEND_URL` | `https://tarolando.vercel.app` |
| `GOOGLE_REDIRECT_URI` | *opcional* se usar — mesma URL do item 5. Sem isso, o Render usa `RENDER_EXTERNAL_URL` + `/api/auth/google/callback`. |

Save → serviço reinicia.

## 3. Conferir

```bash
curl -s https://ta-rolando-api.onrender.com/api/auth/config | jq
```

Esperado: `"google": { "enabled": true, "startUrl": "https://ta-rolando-api.onrender.com/api/auth/google" }`.

No site: botão “Continuar com Google” deve abrir essa URL (não só o domínio do Vercel).

## 4. Frontend (Vercel)

O fluxo usual:

1. Tela com abas **Entrar** / **Criar conta** → `POST .../auth/login` ou `.../register`.
2. Botão **Continuar com Google** → `window.location.href = startUrl` de `/auth/config` ou `VITE_API_URL + '/auth/google'`.
3. Rota `/auth/callback` no React lê `?token=` e guarda no localStorage/session.

Se o botão Google não existir na UI, adicione no repositório do front e redeploy na Vercel.