# Lote 3A — Nordeste (SE, AL, PB, RN, PI, MA)

WIP da inspeção real dos portais (dez/2026) antes dos adaptadores finais.

## Resumo por UF

| UF | Base | Programação / ingest | Observações |
|----|------|----------------------|-------------|
| **SE** | `https://sesc-se.com.br` | RSS `feed/`, WP `wp-json/wp/v2/posts` (200) | Padrão próximo PE: filtrar categorias, parse data no corpo/og:description |
| **AL** | `https://www.sescalagoas.com.br` | `/programacao`, `/agenda`, `/eventos`, `/cultura` (200); sem WP REST público | Site custom; analisar HTML em `captures/` (`page-eventos`, links `/imprensa/noticias/...`) |
| **PB** | `https://www.sescpb.com.br` | `/agenda` (200), `feed/`; REST posts/eventos → 401 | WordPress com agenda em HTML ou RSS; evitar REST autenticado |
| **RN** | `https://sescrn.com.br` | `/eventos/`, CPT `agenda_sesc` (`/agenda_sesc/...`), `wp-json/wp/v2/agenda_sesc` | Preferir REST `agenda_sesc` + detalhe HTML se necessário |
| **PI** | `https://sescpiaui.com.br` | Tudo → **403** com User-Agent do motor | Testar headers alternativos, `www` vs apex, ou fonte espelho; bloqueio WAF |
| **MA** | `https://www.sescma.com.br` | Home 200; paths comuns a mapear no HTML salvo | Inspecionar seletores de programação/cinema no capture |

## Padrão motor (referência)

- `fetch` + `cheerio`, `AbortSignal.timeout(15000)`, ~400–500 ms entre detalhes
- `externalId`: `UF:id`, `bulkWrite` `{ ordered: false }`, janela 45 dias
- Cadastrar unidades em `sescVenues.ts` com `[lng, lat]` e `citySlug` IBGE

## Captures

HTML brutos em `captures/` (home + páginas úteis por regional).