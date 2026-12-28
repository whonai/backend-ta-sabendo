# Comparar a imagem na checagem de duplicado

Item do backlog (dev). Alvo: `server/src/utils/eventContentDuplicate.ts`.

## Problema

A busca omitia `imageUrl` do banco e comparava com a imagem enviada: o reenvio com imagem passava como evento novo.

## Critérios de aceite

- Mesmo evento com a mesma imagem (URL ou base64) é duplicado.
- Só a imagem diferente (inclusive enviar sem imagem o que foi salvo com imagem) não é duplicado, como os demais campos de conteúdo.
- A busca continua sem `imageUrl`; a imagem é lida uma por vez, só dos eventos iguais em todo o resto.

## Roteiro

1. Enviar um evento com imagem.
2. Enviar de novo, igual: resposta 409, sem card novo.
